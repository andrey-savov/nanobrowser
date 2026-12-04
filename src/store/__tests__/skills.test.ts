import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { closeDb } from '../db';
import {
  clearSkills,
  DEFAULT_SKILLS_STATE,
  getSkillsFolderHandle,
  parseSkillMarkdown,
  saveSkillsFolderHandle,
  scanSkillsDirectory,
  SKILL_CONTENT_MAX,
  SKILLS_MAX_COUNT,
  SKILLS_STORAGE_KEY,
  SKILLS_TOTAL_MAX,
  skillsStorage,
  syncSkillsFolder,
} from '../skills';

type MockEntry = MockFile | MockDir;

interface MockFile {
  kind: 'file';
  name: string;
  content: string;
  lastModified?: number;
}

interface MockDir {
  kind: 'directory';
  name: string;
  entries: MockEntry[];
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

function makeDirHandle(dir: MockDir): FileSystemDirectoryHandle {
  const handles: FileSystemHandle[] = dir.entries.map(entry => {
    if (entry.kind === 'directory') {
      return makeDirHandle(entry);
    }
    return {
      kind: 'file',
      name: entry.name,
      getFile: async () =>
        ({
          text: async () => entry.content,
          lastModified: entry.lastModified ?? 1_700_000_000_000,
        }) as unknown as File,
    } as unknown as FileSystemFileHandle;
  });

  const handle = {
    kind: 'directory' as const,
    name: dir.name,
    values: async function* () {
      for (const h of handles) {
        yield h;
      }
    },
    ...(dir.queryPermission ? { queryPermission: dir.queryPermission } : {}),
    ...(dir.requestPermission ? { requestPermission: dir.requestPermission } : {}),
  };

  return handle as unknown as FileSystemDirectoryHandle;
}

function fakeChromeStorage() {
  const data: Record<string, unknown> = {};
  const listeners: Array<(changes: Record<string, { newValue?: unknown }>) => void> = [];
  const area = {
    get: vi.fn(async (keys: string[]) => Object.fromEntries(keys.filter(k => k in data).map(k => [k, data[k]]))),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(data, items);
      const changes = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { newValue: v }]));
      listeners.forEach(l => l(changes));
    }),
    onChanged: { addListener: (l: (typeof listeners)[number]) => listeners.push(l) },
  };
  return { data, area };
}

beforeEach(() => {
  const { area } = fakeChromeStorage();
  vi.stubGlobal('chrome', { storage: { local: area } });
});

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  vi.unstubAllGlobals();
});

describe('parseSkillMarkdown', () => {
  it('parses YAML frontmatter with name, description, and quoted values', () => {
    const raw = [
      '---',
      'name: "GitHub Triage"',
      "description: 'Triage incoming issues'",
      '---',
      '',
      '1. Check labels',
      '2. Assign owner',
    ].join('\n');

    const skill = parseSkillMarkdown(raw, 'github/SKILL.md', 1_700_000_000_000);
    expect(skill).toEqual({
      id: 'github/SKILL.md',
      name: 'GitHub Triage',
      description: 'Triage incoming issues',
      content: '1. Check labels\n2. Assign owner',
      relativePath: 'github/SKILL.md',
      updatedAt: new Date(1_700_000_000_000).toISOString(),
    });
  });

  it('handles CRLF line endings in frontmatter', () => {
    const raw = '---\r\nname: Release\r\ndescription: Cut a release\r\n---\r\nRun tests first.';
    const skill = parseSkillMarkdown(raw, 'release.md', 1_700_000_000_000);
    expect(skill.name).toBe('Release');
    expect(skill.description).toBe('Cut a release');
    expect(skill.content).toBe('Run tests first.');
  });

  it('falls back to filename or parent folder name when frontmatter is missing', () => {
    const rootSkill = parseSkillMarkdown('Do root stuff', 'deploy.md', 1_700_000_000_000);
    expect(rootSkill.name).toBe('deploy');
    expect(rootSkill.description).toBe('');
    expect(rootSkill.content).toBe('Do root stuff');

    const nestedSkill = parseSkillMarkdown('Do nested stuff', 'code-review/SKILL.md', 1_700_000_000_000);
    expect(nestedSkill.name).toBe('code-review');

    const deepSkill = parseSkillMarkdown('Deep skill', 'team/qa/skill.md', 1_700_000_000_000);
    expect(deepSkill.name).toBe('qa');
  });

  it('truncates skill content to SKILL_CONTENT_MAX', () => {
    const raw = 'x'.repeat(SKILL_CONTENT_MAX + 500);
    const skill = parseSkillMarkdown(raw, 'big.md', 1_700_000_000_000);
    expect(skill.content.length).toBe(SKILL_CONTENT_MAX);
  });
});

describe('scanSkillsDirectory', () => {
  it('scans root *.md and nested SKILL.md up to depth 2, ignoring hidden and non-matching files', async () => {
    const root = makeDirHandle({
      kind: 'directory',
      name: 'my-skills',
      entries: [
        { kind: 'file', name: 'zeta.md', content: 'Zeta body' },
        { kind: 'file', name: 'alpha.MD', content: 'Alpha body' },
        { kind: 'file', name: 'notes.txt', content: 'ignored' },
        { kind: 'file', name: '.hidden.md', content: 'ignored hidden file' },
        {
          kind: 'directory',
          name: '.git',
          entries: [{ kind: 'file', name: 'SKILL.md', content: 'ignored hidden dir' }],
        },
        {
          kind: 'directory',
          name: 'browser',
          entries: [
            { kind: 'file', name: 'SKILL.md', content: 'Browser skill' },
            { kind: 'file', name: 'extra.md', content: 'ignored non-SKILL.md in subdir' },
            {
              kind: 'directory',
              name: 'forms',
              entries: [
                { kind: 'file', name: 'skill.md', content: 'Depth 2 skill' },
                {
                  kind: 'directory',
                  name: 'too-deep',
                  entries: [{ kind: 'file', name: 'SKILL.md', content: 'ignored depth 3' }],
                },
              ],
            },
          ],
        },
      ],
    });

    const result = await scanSkillsDirectory(root);
    expect(result.truncated).toBe(false);
    expect(result.skills.map(s => s.relativePath)).toEqual([
      'alpha.MD',
      'browser/forms/skill.md',
      'browser/SKILL.md',
      'zeta.md',
    ]);
    expect(result.skills.map(s => s.name)).toEqual(['alpha', 'forms', 'browser', 'zeta']);
  });

  it('enforces SKILLS_MAX_COUNT and sets truncated=true', async () => {
    const entries: MockFile[] = Array.from({ length: SKILLS_MAX_COUNT + 5 }, (_, i) => ({
      kind: 'file',
      name: `skill-${String(i).padStart(2, '0')}.md`,
      content: `Body ${i}`,
    }));
    const root = makeDirHandle({ kind: 'directory', name: 'many', entries });

    const result = await scanSkillsDirectory(root);
    expect(result.skills).toHaveLength(SKILLS_MAX_COUNT);
    expect(result.truncated).toBe(true);
  });

  it('enforces SKILLS_TOTAL_MAX and sets truncated=true', async () => {
    const bodySize = SKILL_CONTENT_MAX;
    const count = Math.ceil(SKILLS_TOTAL_MAX / bodySize) + 2;
    const entries: MockFile[] = Array.from({ length: count }, (_, i) => ({
      kind: 'file',
      name: `large-${String(i).padStart(2, '0')}.md`,
      content: 'a'.repeat(bodySize),
    }));
    const root = makeDirHandle({ kind: 'directory', name: 'large', entries });

    const result = await scanSkillsDirectory(root);
    expect(result.truncated).toBe(true);
    const totalChars = result.skills.reduce((sum, s) => sum + s.name.length + s.description.length + s.content.length, 0);
    expect(totalChars).toBeLessThanOrEqual(SKILLS_TOTAL_MAX);
    expect(result.skills.length).toBeLessThan(count);
  });
});

describe('skills store persistence, permissions, and clearing', () => {
  it('persists and clears the directory handle in IndexedDB and skills state in chrome.storage.local', async () => {
    const { area, data } = fakeChromeStorage();
    vi.stubGlobal('chrome', { storage: { local: area } });

    // Note: fake-indexeddb uses structuredClone, so store a plain cloneable handle-like object for IDB round-trip.
    const plainHandle = { kind: 'directory', name: 'my-skills' } as unknown as FileSystemDirectoryHandle;
    expect(await getSkillsFolderHandle()).toBeNull();
    await saveSkillsFolderHandle(plainHandle);
    expect(await getSkillsFolderHandle()).toEqual(plainHandle);

    const handle = makeDirHandle({
      kind: 'directory',
      name: 'my-skills',
      entries: [{ kind: 'file', name: 'hello.md', content: 'Say hi' }],
      queryPermission: vi.fn(async () => 'granted' as PermissionState),
    });

    const synced = await syncSkillsFolder(handle);
    expect(synced.folderName).toBe('my-skills');
    expect(synced.syncedAt).toBeTruthy();
    expect(synced.skills).toHaveLength(1);
    expect(data[SKILLS_STORAGE_KEY]).toEqual(synced);

    await clearSkills();
    expect(await getSkillsFolderHandle()).toBeNull();
    expect(await skillsStorage.get()).toEqual(DEFAULT_SKILLS_STATE);
  });

  it('requests permission when queryPermission returns prompt and succeeds if granted', async () => {
    const queryPermission = vi.fn(async () => 'prompt' as PermissionState);
    const requestPermission = vi.fn(async () => 'granted' as PermissionState);
    const handle = makeDirHandle({
      kind: 'directory',
      name: 'prompt-skills',
      entries: [{ kind: 'file', name: 'a.md', content: 'A' }],
      queryPermission,
      requestPermission,
    });

    const state = await syncSkillsFolder(handle);
    expect(queryPermission).toHaveBeenCalledWith({ mode: 'read' });
    expect(requestPermission).toHaveBeenCalledWith({ mode: 'read' });
    expect(state.skills).toHaveLength(1);
  });

  it('throws when permission is denied or prompt is declined', async () => {
    const deniedHandle = makeDirHandle({
      kind: 'directory',
      name: 'denied',
      entries: [],
      queryPermission: vi.fn(async () => 'denied' as PermissionState),
      requestPermission: vi.fn(async () => 'granted' as PermissionState),
    });
    await expect(syncSkillsFolder(deniedHandle)).rejects.toThrow(/denied/i);

    const declinedHandle = makeDirHandle({
      kind: 'directory',
      name: 'declined',
      entries: [],
      queryPermission: vi.fn(async () => 'prompt' as PermissionState),
      requestPermission: vi.fn(async () => 'denied' as PermissionState),
    });
    await expect(syncSkillsFolder(declinedHandle)).rejects.toThrow(/denied/i);
  });

  it('throws when no handle is passed and none is stored', async () => {
    await expect(syncSkillsFolder()).rejects.toThrow(/no skills folder/i);
  });
});
