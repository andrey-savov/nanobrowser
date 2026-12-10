import { describe, expect, it, vi } from 'vitest';
import { Controller } from '../controller';
import type { CdpPort, FrameRecord, TabAttachment, TabHost } from '../ports';
import type { ProbeState } from '../../probe';

const MAIN_FRAME: FrameRecord = {
  frameId: 'main-frame',
  parentFrameId: undefined,
  loaderId: 'loader-1',
  sessionId: undefined,
  url: 'https://example.com/',
  depth: 0,
  adFrame: false,
};

interface MockPageOptions {
  viewport?: { clientWidth: number; clientHeight: number };
  scrollOffset?: { pageX: number; pageY: number };
  hitNode?: { backendNodeId: number; frameId: string } | null;
  axRole?: string;
  axName?: string;
  probeState?: Partial<ProbeState>;
  isSecret?: boolean;
  classification?: 'pay' | 'grant' | 'delete' | 'submit' | 'none';
}

function createMockEnv(opts: MockPageOptions = {}) {
  const viewport = opts.viewport ?? { clientWidth: 1280, clientHeight: 800 };
  const scrollOffset = opts.scrollOffset ?? { pageX: 0, pageY: 0 };
  const hitNode = opts.hitNode === undefined ? { backendNodeId: 42, frameId: MAIN_FRAME.frameId } : opts.hitNode;
  const axRole = opts.axRole ?? 'button';
  const axName = opts.axName ?? 'Continue';
  const probeState = {
    connected: true,
    visible: true,
    enabled: true,
    editable: false,
    tag: 'button',
    type: '',
    role: axRole,
    checked: null,
    focused: false,
    ...opts.probeState,
  } as ProbeState;

  const mouseEvents: Array<Record<string, unknown>> = [];
  const keyEvents: Array<Record<string, unknown>> = [];

  const send = vi.fn(async (_sessionId: string | undefined, method: string, params?: Record<string, unknown>) => {
    switch (method) {
      case 'Page.getLayoutMetrics':
        return {
          cssLayoutViewport: { ...viewport, ...scrollOffset },
          cssVisualViewport: {
            ...scrollOffset,
            clientWidth: viewport.clientWidth,
            clientHeight: viewport.clientHeight,
            scale: 1,
          },
        };
      case 'DOM.getNodeForLocation':
        if (!hitNode) throw new Error('No node found at given location');
        return hitNode;
      case 'Page.createIsolatedWorld':
        return { executionContextId: 1 };
      case 'Runtime.evaluate': {
        const expr = String(params?.expression ?? '');
        if (expr.includes('pageFacts')) {
          return { result: { value: { alerts: [], invalid: [], layers: [] } } };
        }
        if (expr.toLowerCase().includes('guard')) {
          return { result: { value: { verdict: 'accepted', accepted: 1 } } };
        }
        return { result: { value: null } };
      }
      case 'DOM.resolveNode':
        return { object: { objectId: `obj-${params?.backendNodeId ?? 0}` } };
      case 'Runtime.releaseObject':
        return {};
      case 'Accessibility.getPartialAXTree':
        return {
          nodes: [
            {
              nodeId: 'ax-1',
              ignored: false,
              role: { type: 'role', value: axRole },
              name: { type: 'computedString', value: axName },
              backendDOMNodeId: hitNode?.backendNodeId ?? 42,
            },
          ],
        };
      case 'Runtime.callFunctionOn': {
        const fn = String(params?.functionDeclaration ?? '');
        if (fn.includes('["state"]') || fn.includes('.state(')) {
          return { result: { value: probeState } };
        }
        if (fn.includes('["hitAccepts"]') || fn.includes('.hitAccepts(')) {
          return { result: { value: { accepted: true, kind: 'same' } } };
        }
        if (fn.includes('["hitTest"]') || fn.includes('.hitTest(')) {
          return { result: { value: { hit: true, occludedBy: null } } };
        }
        if (fn.includes('["formFacts"]') || fn.includes('.formFacts(')) {
          return {
            result: {
              value: {
                tag: probeState.tag,
                type: probeState.type,
                submits: false,
                form: null,
                nearby: { money: null, heading: null, danger: false },
              },
            },
          };
        }
        if (fn.includes('["isSecret"]') || fn.includes('.isSecret(')) {
          return { result: { value: opts.isSecret ?? false } };
        }
        if (fn.includes('["navigation"]') || fn.includes('.navigation(')) {
          return { result: { value: null } };
        }
        if (fn.includes('["textDigest"]') || fn.includes('.textDigest(')) {
          return { result: { value: axName } };
        }
        if (fn.includes('["nameSources"]') || fn.includes('.nameSources(')) {
          return { result: { value: [axName] } };
        }
        if (fn.includes('["focus"]') || fn.includes('.focus(')) {
          return { result: { value: true } };
        }
        if (fn.toLowerCase().includes('guard')) {
          return { result: { value: { verdict: 'accepted', accepted: 1 } } };
        }
        return { result: { value: null } };
      }
      case 'Input.dispatchMouseEvent':
        mouseEvents.push(params ?? {});
        return {};
      case 'Input.dispatchKeyEvent':
      case 'Input.insertText':
        keyEvents.push({ method, ...(params ?? {}) });
        return {};
      default:
        return {};
    }
  });

  const attachment: TabAttachment = {
    tabId: 1,
    cdp: {
      tabId: 1,
      send: send as unknown as CdpPort['send'],
      on: vi.fn(() => () => undefined),
    },
    topology: {
      mainFrameId: () => MAIN_FRAME.frameId,
      frames: async () => [MAIN_FRAME],
      onFrameEvent: vi.fn(() => () => undefined),
    },
    page: {} as TabAttachment['page'],
    detached: null,
    onDetach: vi.fn(() => () => undefined),
    close: vi.fn(async () => undefined),
  };

  const tabs = {
    get: async () => ({ tabId: 1, url: MAIN_FRAME.url, title: 'Example' }),
    onCreated: () => () => undefined,
    onRemoved: () => () => undefined,
    onNavigationTarget: () => () => undefined,
  } as unknown as TabHost;

  return { attachment, tabs, send, mouseEvents, keyEvents };
}

async function createSession(
  env: ReturnType<typeof createMockEnv>,
  options: Parameters<Controller['createSession']>[0] = {},
) {
  const controller = await Controller.create({
    attacher: { attach: vi.fn(async () => env.attachment) },
    tabs: env.tabs,
    epochStore: { read: async () => null, write: async () => undefined },
  });
  const session = controller.createSession({ observeDefault: 'none', ...options });
  session.shareTab(1);
  return session;
}

describe('{x, y} coordinate clicking', () => {
  it('rejects {x, y} targets with CAPABILITY_DISABLED when vision capability is not enabled', async () => {
    const env = createMockEnv();
    const session = await createSession(env, { capabilities: [] });

    const res = await session.call('click', { target: { x: 100, y: 100 }, tabId: 1 });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('CAPABILITY_DISABLED');
    expect(env.mouseEvents).toHaveLength(0);
  });

  it('clicks at the exact {x, y} coordinates when vision capability is enabled', async () => {
    const env = createMockEnv();
    const session = await createSession(env, { capabilities: ['vision'] });

    const res = await session.call('click', { target: { x: 120, y: 80 }, tabId: 1 });
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({ point: { x: 120, y: 80 } });

    expect(env.send).toHaveBeenCalledWith(
      undefined,
      'DOM.getNodeForLocation',
      expect.objectContaining({ x: 120, y: 80 }),
    );
    const types = env.mouseEvents.map(e => e.type);
    expect(types).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased']);
    for (const evt of env.mouseEvents) {
      expect(evt.x).toBe(120);
      expect(evt.y).toBe(80);
    }
  });

  it('enforces pay/grant handover gate on {x, y} targets', async () => {
    const env = createMockEnv({ axRole: 'button', axName: 'Pay $50', classification: 'pay' });
    const session = await createSession(env, { capabilities: ['vision'], handover: true });

    const res = await session.call('click', { target: { x: 200, y: 150 }, tabId: 1 });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('USER_STEP');
    expect(env.mouseEvents).toHaveLength(0);
  });

  it('enforces confirm gate on sensitive {x, y} targets and preserves exact point when allowed', async () => {
    const envBlocked = createMockEnv({ axRole: 'button', axName: 'Delete account', classification: 'delete' });
    const sessionBlocked = await createSession(envBlocked, {
      capabilities: ['vision'],
      confirm: 'sensitive',
    });

    const blocked = await sessionBlocked.call('click', { target: { x: 310, y: 220 }, tabId: 1 });
    expect(blocked.ok).toBe(false);
    expect(blocked.error?.code).toBe('NEEDS_USER');
    expect(envBlocked.mouseEvents).toHaveLength(0);

    const envAllow = createMockEnv({ axRole: 'button', axName: 'Delete account', classification: 'delete' });
    const decideWrite = vi.fn(() => ({ decision: 'run' as const, canRemember: false }));
    const sessionAllow = await createSession(envAllow, {
      capabilities: ['vision'],
      confirm: 'sensitive',
      decideWrite,
    });

    const allowed = await sessionAllow.call('click', { target: { x: 310, y: 220 }, tabId: 1 });
    expect(allowed.ok).toBe(true);
    expect(decideWrite).toHaveBeenCalledTimes(1);
    expect(envAllow.mouseEvents.length).toBeGreaterThan(0);
    for (const evt of envAllow.mouseEvents) {
      expect(evt.x).toBe(310);
      expect(evt.y).toBe(220);
    }
  });

  it('enforces secret field handover gate on {x, y} targets', async () => {
    const env = createMockEnv({
      axRole: 'textbox',
      axName: 'Password',
      probeState: { tag: 'input', type: 'password', editable: true },
      isSecret: true,
    });
    const session = await createSession(env, { capabilities: ['vision'], handover: true });

    const res = await session.call('type', { target: { x: 150, y: 90 }, text: 's3cr3t', tabId: 1 });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('USER_STEP');
    expect(env.mouseEvents).toHaveLength(0);
    expect(env.keyEvents).toHaveLength(0);
  });

  it('throws NOT_VISIBLE for out-of-bounds coordinates', async () => {
    const env = createMockEnv({ viewport: { clientWidth: 1280, clientHeight: 800 } });
    const session = await createSession(env, { capabilities: ['vision'] });

    const neg = await session.call('click', { target: { x: -5, y: 50 }, tabId: 1 });
    expect(neg.ok).toBe(false);
    expect(neg.error?.code).toBe('NOT_VISIBLE');

    const beyond = await session.call('click', { target: { x: 1280, y: 400 }, tabId: 1 });
    expect(beyond.ok).toBe(false);
    expect(beyond.error?.code).toBe('NOT_VISIBLE');
    expect(env.mouseEvents).toHaveLength(0);
  });

  it('throws NOT_VISIBLE when no node exists at the coordinates', async () => {
    const env = createMockEnv({ hitNode: null });
    const session = await createSession(env, { capabilities: ['vision'] });

    const res = await session.call('click', { target: { x: 50, y: 50 }, tabId: 1 });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('NOT_VISIBLE');
    expect(env.mouseEvents).toHaveLength(0);
  });

  it('rejects non-finite coordinates with INVALID_ARGUMENT', async () => {
    const env = createMockEnv();
    const session = await createSession(env, { capabilities: ['vision'] });

    const res = await session.call('click', { target: { x: Number.NaN, y: 50 }, tabId: 1 });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('INVALID_ARGUMENT');
    expect(env.mouseEvents).toHaveLength(0);
  });
});
