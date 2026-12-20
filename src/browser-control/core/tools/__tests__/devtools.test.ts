import { describe, expect, it, vi } from 'vitest';
import { LayerError } from '../../../protocol/errors';
import type { ToolContext } from '../../controller';
import { MASK } from '../../perception/masking';
import { devtoolsTool, evalTool, isDeniedCdpMethod, maskSecrets } from '../devtools';

/**
 * A tab whose CDP answers the secret-field read with `secrets` (or fails it with `null`) and every other command with
 * `result`.
 */
function makeContext(result: unknown, secrets: string[] | null = []) {
  const send = vi.fn(async (_session: unknown, method: string, params?: { expression?: string }) => {
    if (method === 'Runtime.evaluate' && params?.expression?.includes('querySelectorAll')) {
      if (secrets === null) throw new Error('no document');
      return { result: { type: 'object', value: secrets } };
    }
    return result;
  });
  const ctx = {
    attach: vi.fn().mockResolvedValue({ cdp: { send } }),
  } as unknown as ToolContext;
  return { ctx, send };
}

describe('evalTool', () => {
  it('evaluates expressions via Runtime.evaluate and returns lines, pageText, and data', async () => {
    const { ctx, send } = makeContext({ result: { type: 'object', value: { title: 'Demo' } } });

    const out = await evalTool(ctx, { expression: '({ title: document.title })' });
    expect(send).toHaveBeenCalledWith(undefined, 'Runtime.evaluate', {
      expression: '({ title: document.title })',
      awaitPromise: true,
      returnByValue: true,
    });
    expect(out.lines).toEqual(['eval']);
    expect(out.pageText).toBe('{"title":"Demo"}');
    expect(out.data).toEqual({ type: 'object', value: { title: 'Demo' } });
  });

  it('returns string values directly and handles description fallbacks', async () => {
    const strCtx = makeContext({ result: { type: 'string', value: 'hello' } });
    expect((await evalTool(strCtx.ctx, { expression: '"hello"' })).pageText).toBe('hello');

    const descCtx = makeContext({ result: { type: 'object', description: 'HTMLDivElement' } });
    expect((await evalTool(descCtx.ctx, { expression: 'document.body', returnByValue: false })).pageText).toBe(
      'HTMLDivElement',
    );
  });

  it('throws LayerError(INTERNAL) when Runtime.evaluate returns exceptionDetails', async () => {
    const { ctx } = makeContext({
      exceptionDetails: {
        text: 'Uncaught',
        exception: { description: 'ReferenceError: foo is not defined' },
      },
    });

    await expect(evalTool(ctx, { expression: 'foo' })).rejects.toThrow(LayerError);
    await expect(evalTool(ctx, { expression: 'foo' })).rejects.toThrow(
      'eval failed: ReferenceError: foo is not defined',
    );
  });

  it('masks the values of secret fields in the result, its data and its errors', async () => {
    const read = makeContext({ result: { type: 'object', value: { pw: 'hunter2!', user: 'ann' } } }, ['hunter2!']);
    const out = await evalTool(read.ctx, { expression: '...' });
    expect(out.pageText).toBe(`{"pw":"${MASK}","user":"ann"}`);
    expect(JSON.stringify(out.data)).not.toContain('hunter2!');

    const thrown = makeContext({ exceptionDetails: { exception: { description: 'Error: hunter2!' } } }, ['hunter2!']);
    await expect(evalTool(thrown.ctx, { expression: '...' })).rejects.toThrow(`eval failed: Error: ${MASK}`);
  });

  it('withholds the result when the secret fields cannot be checked', async () => {
    const { ctx } = makeContext({ result: { type: 'string', value: 'anything' } }, null);
    await expect(evalTool(ctx, { expression: '...' })).rejects.toThrow('withheld');
  });
});

describe('devtoolsTool', () => {
  it('sends raw CDP commands and returns JSON-serialized pageText', async () => {
    const { ctx, send } = makeContext({ root: { nodeId: 1 } });

    const out = await devtoolsTool(ctx, { method: 'DOM.getDocument', params: { depth: 1 } });
    expect(send).toHaveBeenCalledWith(undefined, 'DOM.getDocument', { depth: 1 });
    expect(out.lines).toEqual(['devtools · DOM.getDocument']);
    expect(out.pageText).toBe('{"root":{"nodeId":1}}');
    expect(out.data).toEqual({ root: { nodeId: 1 } });
  });

  it('defaults params to an empty object when omitted', async () => {
    const { ctx, send } = makeContext(undefined);

    const out = await devtoolsTool(ctx, { method: 'Page.reload' });
    expect(send).toHaveBeenCalledWith(undefined, 'Page.reload', {});
    expect(out.lines).toEqual(['devtools · Page.reload']);
    expect(out.pageText).toBe('{}');
  });

  it('masks secret values in what a CDP method returns', async () => {
    const { ctx } = makeContext({ documents: [{ inputValue: 's3cr3t-pass' }] }, ['s3cr3t-pass']);
    const out = await devtoolsTool(ctx, { method: 'DOMSnapshot.captureSnapshot', params: {} });
    expect(out.pageText).not.toContain('s3cr3t-pass');
    expect(out.pageText).toContain(MASK);
  });

  it('refuses methods that reach past the tab, before anything is sent', async () => {
    const { ctx, send } = makeContext({});
    for (const method of [
      'Fetch.disable',
      'Network.getCookies',
      'target.createTarget',
      'DOMStorage.getDOMStorageItems',
    ]) {
      await expect(devtoolsTool(ctx, { method })).rejects.toThrow('is not available');
    }
    expect(send).not.toHaveBeenCalled();
  });
});

describe('CDP method rules and masking', () => {
  it('denies the guard, targets, browser, cookies and storage, and allows page methods', () => {
    expect(isDeniedCdpMethod('Fetch.continueRequest')).toBe(true);
    expect(isDeniedCdpMethod('Browser.setDownloadBehavior')).toBe(true);
    expect(isDeniedCdpMethod('Network.loadNetworkResource')).toBe(true);
    expect(isDeniedCdpMethod('Storage.getCookies')).toBe(true);
    expect(isDeniedCdpMethod('DOM.getDocument')).toBe(false);
    expect(isDeniedCdpMethod('Runtime.evaluate')).toBe(false);
    expect(isDeniedCdpMethod('Network.getResponseBody')).toBe(false);
  });

  it('masks a secret as written and inside JSON strings, and leaves very short values alone', () => {
    expect(maskSecrets('a "q\\"x" b', ['q"x'])).toBe(`a "${MASK}" b`);
    expect(maskSecrets('pin 12 and 12', ['12'])).toBe('pin 12 and 12');
  });
});
