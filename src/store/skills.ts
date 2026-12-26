// Local Skills folder: persists a FileSystemDirectoryHandle in IndexedDB and caches parsed Markdown skills in
// chrome.storage.local so the background service worker can read them without an open options page.
import { db } from './db';
import { createStorage } from './storage';

export const SKILLS_STORAGE_KEY = 'nb.skills';
export const SKILLS_SUBDIR = 'skills';
export const SKILLS_HANDLE_ID = 'skills-folder';

/** Maximum number of skills loaded from a folder. */
export const SKILLS_MAX_COUNT = 20;
/** Maximum character length of a single skill's body. */
export const SKILL_CONTENT_MAX = 4_000;
/** Maximum total character length across all loaded skills. */
export const SKILLS_TOTAL_MAX = 24_000;

export interface SkillEntry {
  id: string;
  name: string;
  description: string;
  content: string;
  relativePath: string;
  updatedAt: string;
}

export interface SkillsState {
  folderName: string | null;
  syncedAt: string | null;
  skills: SkillEntry[];
  truncated?: boolean;
}

export const DEFAULT_SKILLS_STATE: SkillsState = {
  folderName: null,
  syncedAt: null,
  skills: [],
};

export const skillsStorage = createStorage<SkillsState>(SKILLS_STORAGE_KEY, DEFAULT_SKILLS_STATE, {
  liveUpdate: true,
});

export interface SaveSkillInput {
  name: string;
  description?: string;
  content: string;
  filename?: string;
}

export type SaveSkillResult =
  | { ok: true; skill: SkillEntry; path: string; folderName: string }
  | { ok: false; code: 'no_folder' | 'permission_denied' | 'invalid_input' | 'write_failed'; message: string };

interface DirectoryHandleWithPermissions extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

function unquoteYaml(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed.trim();
    } catch {
      // Fall back to stripping outer quotes for non-JSON double-quoted YAML values.
    }
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function fallbackSkillName(relativePath: string): string {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  const file = parts.at(-1) ?? relativePath;
  if (file.toLowerCase() === 'skill.md' && parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return file.replace(/\.md$/i, '');
}

/** Parses a Markdown skill file with optional YAML frontmatter (`name`, `description`). */
export function parseSkillMarkdown(raw: string, relativePath: string, lastModified?: number): SkillEntry {
  const normalizedPath = relativePath.replace(/\\/g, '/');
  let name = '';
  let description = '';
  let body = raw;

  const frontmatterMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (frontmatterMatch) {
    const header = frontmatterMatch[1];
    body = raw.slice(frontmatterMatch[0].length);
    for (const line of header.split(/\r?\n/)) {
      const pair = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
      if (!pair) continue;
      const key = pair[1].toLowerCase();
      const value = unquoteYaml(pair[2]);
      if (key === 'name' && value) name = value;
      else if (key === 'description' && value) description = value;
    }
  }

  const content = body.trim().slice(0, SKILL_CONTENT_MAX);
  const updatedAt =
    typeof lastModified === 'number' && Number.isFinite(lastModified)
      ? new Date(lastModified).toISOString()
      : new Date().toISOString();

  return {
    id: normalizedPath,
    name: name || fallbackSkillName(normalizedPath),
    description,
    content,
    relativePath: normalizedPath,
    updatedAt,
  };
}

/**
 * Scans a directory handle for Markdown skills:
 * - Depth 0 (root): `*.md` files and subdirectories
 * - Depth 1 & 2: `SKILL.md` files (and subdirectories at depth 1)
 * Hidden files/directories starting with `.` are ignored.
 */
export async function scanSkillsDirectory(
  handle: FileSystemDirectoryHandle,
): Promise<{ skills: SkillEntry[]; truncated: boolean }> {
  const discovered: SkillEntry[] = [];

  async function walk(dir: FileSystemDirectoryHandle, prefix: string, depth: number): Promise<void> {
    const iterable = typeof dir.values === 'function' ? dir.values() : undefined;
    if (!iterable) return;

    for await (const entry of iterable) {
      if (entry.name.startsWith('.')) continue;
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

      if (entry.kind === 'file') {
        const lower = entry.name.toLowerCase();
        const match = depth === 0 ? lower.endsWith('.md') : lower === 'skill.md';
        if (!match) continue;
        const file = await (entry as FileSystemFileHandle).getFile();
        const text = await file.text();
        discovered.push(parseSkillMarkdown(text, relPath, file.lastModified));
      } else if (entry.kind === 'directory' && depth < 2) {
        await walk(entry as FileSystemDirectoryHandle, relPath, depth + 1);
      }
    }
  }

  await walk(handle, '', 0);

  discovered.sort((a, b) => a.relativePath.toLowerCase().localeCompare(b.relativePath.toLowerCase()));

  const skills: SkillEntry[] = [];
  let totalChars = 0;
  let truncated = false;

  for (const skill of discovered) {
    if (skills.length >= SKILLS_MAX_COUNT) {
      truncated = true;
      break;
    }
    const cost = skill.name.length + skill.description.length + skill.content.length;
    if (totalChars + cost > SKILLS_TOTAL_MAX) {
      truncated = true;
      continue;
    }
    totalChars += cost;
    skills.push(skill);
  }

  return { skills, truncated };
}

export async function getSkillsFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  const record = await (await db()).get('handles', SKILLS_HANDLE_ID);
  return record?.handle ?? null;
}

export async function saveSkillsFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  await (await db()).put('handles', { id: SKILLS_HANDLE_ID, handle });
}

export async function clearSkills(): Promise<void> {
  await (await db()).delete('handles', SKILLS_HANDLE_ID);
  await skillsStorage.set(DEFAULT_SKILLS_STATE);
}

async function ensureFolderPermission(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite' = 'readwrite',
): Promise<void> {
  const permHandle = handle as DirectoryHandleWithPermissions;
  const query = permHandle.queryPermission ? await permHandle.queryPermission({ mode }) : 'granted';
  if (query === 'granted') return;
  if (query === 'prompt' && permHandle.requestPermission) {
    const requested = await permHandle.requestPermission({ mode });
    if (requested === 'granted') return;
  }
  throw new Error(
    mode === 'readwrite'
      ? 'Write permission for the skills folder was denied. Re-select or re-sync the folder to grant write access.'
      : 'Permission to read the skills folder was denied.',
  );
}

/** Resolves `<root>/skills/` for skill storage so the same parent folder can be shared with conversations. */
async function getSkillsSubdir(root: FileSystemDirectoryHandle, create: boolean): Promise<FileSystemDirectoryHandle> {
  if (typeof root.getDirectoryHandle !== 'function') return root;
  return root.getDirectoryHandle(SKILLS_SUBDIR, { create });
}

/**
 * Syncs skills from the given directory handle (or the stored handle in IndexedDB) into `skillsStorage`.
 */
export async function syncSkillsFolder(handle?: FileSystemDirectoryHandle): Promise<SkillsState> {
  const target = handle ?? (await getSkillsFolderHandle());
  if (!target) {
    throw new Error('No skills folder is connected.');
  }
  await ensureFolderPermission(target, 'readwrite');
  const skillsDir = await getSkillsSubdir(target, true);
  const { skills, truncated } = await scanSkillsDirectory(skillsDir);
  const next: SkillsState = {
    folderName: target.name,
    syncedAt: new Date().toISOString(),
    skills,
    ...(truncated ? { truncated: true } : {}),
  };
  await skillsStorage.set(next);
  return next;
}

/** Derives a safe single-segment `.md` filename from a user-supplied filename or skill name. */
export function sanitizeSkillFilename(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.md$/i, '');
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (!slug) return null;
  return `${slug}.md`;
}

function formatSkillMarkdown(name: string, description: string, content: string): string {
  const lines = ['---', `name: ${JSON.stringify(name)}`];
  if (description) {
    lines.push(`description: ${JSON.stringify(description)}`);
  }
  lines.push('---', '', content, '');
  return lines.join('\n');
}

/**
 * Saves a Markdown skill file to the configured local skills folder and refreshes `skillsStorage`.
 */
export async function saveSkillToFolder(
  input: SaveSkillInput,
  handle?: FileSystemDirectoryHandle,
): Promise<SaveSkillResult> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const content = typeof input.content === 'string' ? input.content.trim() : '';

  if (!name) {
    return { ok: false, code: 'invalid_input', message: 'Skill name must be a non-empty string.' };
  }
  if (!content) {
    return { ok: false, code: 'invalid_input', message: 'Skill content must be a non-empty string.' };
  }
  if (content.length > SKILL_CONTENT_MAX) {
    return {
      ok: false,
      code: 'invalid_input',
      message: `Skill content exceeds the maximum length of ${SKILL_CONTENT_MAX} characters.`,
    };
  }

  const rawFilename = typeof input.filename === 'string' && input.filename.trim() ? input.filename : name;
  const fileName = sanitizeSkillFilename(rawFilename);
  if (!fileName) {
    return {
      ok: false,
      code: 'invalid_input',
      message: 'Could not derive a valid filename from the provided filename or skill name.',
    };
  }

  const target = handle ?? (await getSkillsFolderHandle());
  if (!target) {
    return {
      ok: false,
      code: 'no_folder',
      message: 'No skills folder is configured. Choose a skills folder in Settings → Memory.',
    };
  }

  const permHandle = target as DirectoryHandleWithPermissions;
  const permission = permHandle.queryPermission ? await permHandle.queryPermission({ mode: 'readwrite' }) : 'granted';
  if (permission !== 'granted') {
    return {
      ok: false,
      code: 'permission_denied',
      message:
        'Write permission for the skills folder is not granted. Re-sync or re-select the skills folder in Settings → Memory to grant write permission.',
    };
  }

  const markdown = formatSkillMarkdown(name, description, content);
  const now = Date.now();

  let skillsDir: FileSystemDirectoryHandle;
  try {
    skillsDir = await getSkillsSubdir(target, true);
    const fileHandle = await skillsDir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(markdown);
    await writable.close();
  } catch (err) {
    return {
      ok: false,
      code: 'write_failed',
      message: err instanceof Error ? err.message : 'Failed to write skill file.',
    };
  }

  const savedSkill = parseSkillMarkdown(markdown, fileName, now);
  const syncedAt = new Date(now).toISOString();

  if (typeof skillsDir.values === 'function') {
    const { skills, truncated } = await scanSkillsDirectory(skillsDir);
    await skillsStorage.set({
      folderName: target.name,
      syncedAt,
      skills,
      ...(truncated ? { truncated: true } : {}),
    });
  } else {
    const current = (await skillsStorage.get()) ?? DEFAULT_SKILLS_STATE;
    const filtered = current.skills.filter(s => s.relativePath.toLowerCase() !== fileName.toLowerCase());
    const nextSkills = [...filtered, savedSkill]
      .sort((a, b) => a.relativePath.toLowerCase().localeCompare(b.relativePath.toLowerCase()))
      .slice(0, SKILLS_MAX_COUNT);
    await skillsStorage.set({
      folderName: target.name,
      syncedAt,
      skills: nextSkills,
      ...(filtered.length + 1 > SKILLS_MAX_COUNT ? { truncated: true } : {}),
    });
  }

  return { ok: true, skill: savedSkill, path: fileName, folderName: target.name };
}
