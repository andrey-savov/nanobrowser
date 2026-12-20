// Built-in Chrome DevTools tools: `eval` (Runtime.evaluate) and `devtools` (raw CDP command).
//
// Two rules hold for both:
// - Secret values never come back. The values of the page's secret fields (passwords, card numbers, one-time codes,
//   by the layer's field rule; hidden inputs are left out, as their short values would mask unrelated text) are read
//   before and after the command, and every copy of them in
//   the result is replaced with the mask, whichever method produced it. When neither read works, the result is
//   withheld rather than returned unchecked.
// - `devtools` refuses the CDP methods that reach past the tab: the navigation guard's Fetch domain, other targets,
//   the browser, other origins' cookies and storage, and loading arbitrary resources with the user's cookies. These
//   would get around the sites the user blocked.
import { LayerError } from '../../protocol/errors';
import type { DevtoolsArgs, EvalArgs } from '../../protocol/schemas';
import type { ToolContext, ToolOutcome } from '../controller';
import type { TabAttachment } from '../ports';
import { looksLikeCardNumber, MASK, SENSITIVE_AUTOCOMPLETE, SENSITIVE_NAME } from '../perception/masking';

interface EvaluateResponse {
  result?: {
    type?: string;
    value?: unknown;
    description?: string;
    unserializableValue?: string;
  };
  exceptionDetails?: {
    text?: string;
    exception?: {
      description?: string;
      value?: unknown;
    };
  };
}

/** Whole CDP domains `devtools` refuses, compared without case. */
const DENIED_DOMAINS = [
  'fetch',
  'target',
  'browser',
  'storage',
  'indexeddb',
  'domstorage',
  'cachestorage',
  'serviceworker',
  'systeminfo',
];

/** Single CDP methods `devtools` refuses, compared without case. */
const DENIED_METHODS = new Set(
  [
    'Network.getCookies',
    'Network.getAllCookies',
    'Network.setCookie',
    'Network.setCookies',
    'Network.deleteCookies',
    'Network.clearBrowserCookies',
    'Network.loadNetworkResource',
    'Network.setRequestInterception',
    'Page.setDownloadBehavior',
    'Security.setIgnoreCertificateErrors',
  ].map(m => m.toLowerCase()),
);

/** Whether `devtools` refuses a CDP method. */
export function isDeniedCdpMethod(method: string): boolean {
  const m = method.trim().toLowerCase();
  const domain = m.split('.')[0];
  return DENIED_DOMAINS.includes(domain) || DENIED_METHODS.has(m);
}

/** Values shorter than this are not masked: a one- or two-character value would mask unrelated text. */
const MIN_SECRET_LENGTH = 3;

/**
 * The read-only page script that lists the values of secret fields in the document, its open shadow roots and its
 * same-process frames. It changes nothing on the page.
 */
const COLLECT_SECRETS = `(() => {
  const names = new RegExp(${JSON.stringify(SENSITIVE_NAME.source)}, 'i');
  const auto = new RegExp(${JSON.stringify(SENSITIVE_AUTOCOMPLETE.source)});
  const out = new Set();
  const seen = new Set();
  const visit = root => {
    if (!root || seen.has(root)) return;
    seen.add(root);
    for (const el of root.querySelectorAll('input, textarea')) {
      const value = el.value;
      if (!value) continue;
      const type = (el.type || '').toLowerCase();
      if (
        type === 'password' ||
        auto.test(el.autocomplete || '') ||
        names.test(el.name || '') ||
        names.test(el.id || '') ||
        names.test(el.getAttribute('aria-label') || '')
      ) out.add(value);
      else out.add('\\u0000' + value);
    }
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) visit(el.shadowRoot);
    for (const frame of root.querySelectorAll('iframe, frame')) {
      try { visit(frame.contentDocument); } catch {}
    }
  };
  visit(document);
  return [...out];
})()`;

/**
 * The page's secret values. Field values that are not secret by their field come back marked, and are kept only when
 * they look like a card number.
 */
async function readSecrets(attachment: TabAttachment): Promise<string[] | null> {
  try {
    const res = (await attachment.cdp.send(undefined, 'Runtime.evaluate', {
      expression: COLLECT_SECRETS,
      returnByValue: true,
      silent: true,
    })) as EvaluateResponse;
    if (res.exceptionDetails || !Array.isArray(res.result?.value)) return null;
    const secrets: string[] = [];
    for (const raw of res.result.value as unknown[]) {
      if (typeof raw !== 'string') continue;
      if (raw.startsWith('\u0000')) {
        const value = raw.slice(1);
        if (looksLikeCardNumber(value)) secrets.push(value);
      } else {
        secrets.push(raw);
      }
    }
    return secrets;
  } catch {
    return null;
  }
}

/** Replaces every copy of each secret in `text`, as it is and as it appears inside a JSON string. */
export function maskSecrets(text: string, secrets: readonly string[]): string {
  const forms = new Set<string>();
  for (const s of secrets) {
    if (s.length < MIN_SECRET_LENGTH) continue;
    forms.add(s);
    forms.add(JSON.stringify(s).slice(1, -1));
  }
  // Longest first, so a secret that contains another is masked whole.
  let out = text;
  for (const form of [...forms].sort((a, b) => b.length - a.length)) out = out.split(form).join(MASK);
  return out;
}

/** Masks a structured value by masking its JSON. */
function maskData(data: unknown, secrets: readonly string[]): unknown {
  if (data === undefined) return undefined;
  try {
    return JSON.parse(maskSecrets(JSON.stringify(data), secrets));
  } catch {
    return undefined;
  }
}

/**
 * Runs a command between two reads of the page's secret values and returns them together. The read after can fail
 * when the command navigated; the read before then still applies. With neither, the result is withheld.
 */
async function withSecrets<T>(
  attachment: TabAttachment,
  run: () => Promise<T>,
): Promise<{ value: T; secrets: string[] }> {
  const before = await readSecrets(attachment);
  let value: T;
  try {
    value = await run();
  } catch (error) {
    const after = await readSecrets(attachment);
    const secrets = [...(before ?? []), ...(after ?? [])];
    if (error instanceof LayerError && (before || after)) {
      throw new LayerError(error.code, maskSecrets(error.message, secrets));
    }
    if (error instanceof LayerError) throw new LayerError(error.code, 'The command failed; its message was withheld.');
    throw new LayerError('INTERNAL', maskSecrets(String((error as Error)?.message ?? error), secrets));
  }
  const after = await readSecrets(attachment);
  if (!before && !after) {
    throw new LayerError(
      'CAPTURE_FAILED',
      "The command ran, but the page's secret fields could not be checked, so its result was withheld.",
    );
  }
  return { value, secrets: [...(before ?? []), ...(after ?? [])] };
}

function formatEvalResult(result: EvaluateResponse['result']): string {
  if (!result) return 'undefined';
  if (result.value !== undefined) {
    return typeof result.value === 'string' ? result.value : JSON.stringify(result.value);
  }
  if (result.unserializableValue !== undefined) return result.unserializableValue;
  if (result.description !== undefined) return result.description;
  return result.type ?? 'undefined';
}

export async function evalTool(ctx: ToolContext, args: EvalArgs): Promise<ToolOutcome> {
  const attachment = await ctx.attach();
  const { value: res, secrets } = await withSecrets(
    attachment,
    async () =>
      (await attachment.cdp.send(undefined, 'Runtime.evaluate', {
        expression: args.expression,
        awaitPromise: args.awaitPromise ?? true,
        returnByValue: args.returnByValue ?? true,
      })) as EvaluateResponse,
  );

  if (res.exceptionDetails) {
    const detail =
      res.exceptionDetails.exception?.description ??
      (res.exceptionDetails.exception?.value !== undefined
        ? String(res.exceptionDetails.exception.value)
        : undefined) ??
      res.exceptionDetails.text ??
      'Evaluation failed';
    throw new LayerError('INTERNAL', `eval failed: ${maskSecrets(detail, secrets)}`);
  }

  return {
    lines: ['eval'],
    pageText: maskSecrets(formatEvalResult(res.result), secrets),
    data: maskData(res.result, secrets),
  };
}

export async function devtoolsTool(ctx: ToolContext, args: DevtoolsArgs): Promise<ToolOutcome> {
  if (isDeniedCdpMethod(args.method)) {
    throw new LayerError(
      'CAPABILITY_DISABLED',
      `${args.method} is not available: it reaches past this tab (the navigation guard, other targets, the browser, or other sites' cookies and storage).`,
    );
  }
  const attachment = await ctx.attach();
  const { value: res, secrets } = await withSecrets(attachment, () =>
    attachment.cdp.send(undefined, args.method, args.params ?? {}),
  );
  return {
    lines: [`devtools · ${args.method}`],
    pageText: maskSecrets(JSON.stringify(res ?? {}), secrets),
    data: maskData(res, secrets),
  };
}
