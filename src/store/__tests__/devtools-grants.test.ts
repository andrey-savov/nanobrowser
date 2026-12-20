import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVTOOLS_GRANTS_KEY, grantDevtools, hasDevtoolsGrant, revokeDevtools } from '../devtools-grants';

let data: Record<string, unknown>;

beforeEach(() => {
  data = {};
  vi.stubGlobal('chrome', {
    storage: {
      session: {
        get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
        set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
      },
    },
  });
});

describe('DevTools grants', () => {
  it('records a conversation once, in storage.session, and forgets it on revoke', async () => {
    expect(await hasDevtoolsGrant('c1')).toBe(false);
    await grantDevtools('c1');
    await grantDevtools('c1');
    expect(data[DEVTOOLS_GRANTS_KEY]).toEqual(['c1']);
    expect(await hasDevtoolsGrant('c1')).toBe(true);
    expect(await hasDevtoolsGrant('c2')).toBe(false);
    await revokeDevtools('c1');
    expect(await hasDevtoolsGrant('c1')).toBe(false);
  });

  it('ignores a stored value that is not a list of ids', async () => {
    data[DEVTOOLS_GRANTS_KEY] = 'c1';
    expect(await hasDevtoolsGrant('c1')).toBe(false);
  });
});
