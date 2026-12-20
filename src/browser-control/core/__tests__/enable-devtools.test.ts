import { describe, expect, it, vi } from 'vitest';
import { Controller } from '../controller';
import type { TabHost } from '../ports';

async function makeSession(options: Parameters<Controller['createSession']>[0]) {
  const controller = await Controller.create({
    attacher: { attach: vi.fn() },
    tabs: { onRemoved: () => () => undefined, onNavigationTarget: () => () => undefined } as unknown as TabHost,
    epochStore: { read: async () => null, write: async () => undefined },
  });
  return controller.createSession({ observeDefault: 'none', ...options });
}

describe('Session.enableDevtools', () => {
  it('keeps eval and devtools out of a hand-over session until the host enables them', async () => {
    const session = await makeSession({ capabilities: ['human', 'eval', 'devtools'], handover: true });
    expect(session.allowDevtools).toBe(false);
    expect(session.capabilities.has('eval')).toBe(false);
    expect(session.capabilities.has('devtools')).toBe(false);

    session.enableDevtools();
    expect(session.allowDevtools).toBe(true);
    expect(session.capabilities.has('eval')).toBe(true);
    expect(session.capabilities.has('devtools')).toBe(true);
    expect(session.handover).toBe(true);
  });

  it('refuses eval at dispatch while not enabled', async () => {
    const session = await makeSession({ capabilities: ['human'], handover: true });
    const result = await session.call('eval', { expression: '1' });
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('CAPABILITY_DISABLED');
  });
});
