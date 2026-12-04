// Local Skills folder: persists a FileSystemDirectoryHandle in IndexedDB and caches parsed Markdown skills in
// chrome.storage.local so the background service worker can read them without an open options page.
import { db } from './db';
import { createStorage } from './storage';

export const SKILLS_STORAGE_KEY = 'nb.skills';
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

interface DirectoryHandleWithPermissions extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

function unquoteYaml(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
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

async function ensureReadPermission(handle: FileSystemDirectoryHandle): Promise<void> {
  const permHandle = handle as DirectoryHandleWithPermissions;
  const query = permHandle.queryPermission ? await permHandle.queryPermission({ mode: 'read' }) : 'granted';
  if (query === 'granted') return;
  if (query === 'prompt' && permHandle.requestPermission) {
    const requested = await permHandle.requestPermission({ mode: 'read' });
    if (requested === 'granted') return;
  }
  throw new Error('Permission to read the skills folder was denied.');
}

/**
 * Syncs skills from the given directory handle (or the stored handle in IndexedDB) into `skillsStorage`.
 */
export async function syncSkillsFolder(handle?: FileSystemDirectoryHandle): Promise<SkillsState> {
  const target = handle ?? (await getSkillsFolderHandle());
  if (!target) {
    throw new Error('No skills folder is connected.');
  }
  await ensureReadPermission(target);
  const { skills, truncated } = await scanSkillsDirectory(target);
  const next: SkillsState = {
    folderName: target.name,
    syncedAt: new Date().toISOString(),
    skills,
    ...(truncated ? { truncated: true } : {}),
  };
  await skillsStorage.set(next);
  return next;
}
