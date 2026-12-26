// Two-way Markdown conversation sync: IndexedDB directory handle helpers, chrome.storage.local sync state,
// deterministic hashing, filename generation, frontmatter formatting, and Markdown turn parsing.
import { db } from './db';
import { getSkillsFolderHandle } from './skills';
import { createStorage } from './storage';
import type { Conversation, EntryBody, PermissionMode } from './types';

export const CONVERSATIONS_HANDLE_ID = 'conversations-folder';
export const CONVERSATIONS_SUBDIR = 'conversations';
export const CONVERSATION_SYNC_STORAGE_KEY = 'nb.conversationSync';

export interface ConversationSyncState {
  folderName: string | null;
  autoSyncAll: boolean;
  permissionState: 'granted' | 'prompt' | 'denied';
  lastSyncedAt: string | null;
  syncedCount: number;
  dirtyIds: string[];
  pendingRemovals: string[];
  lastError: string | null;
}

export const DEFAULT_CONVERSATION_SYNC_STATE: ConversationSyncState = {
  folderName: null,
  autoSyncAll: false,
  permissionState: 'prompt',
  lastSyncedAt: null,
  syncedCount: 0,
  dirtyIds: [],
  pendingRemovals: [],
  lastError: null,
};

function mergeConversationSyncState(stored: unknown): ConversationSyncState {
  if (!stored || typeof stored !== 'object') return DEFAULT_CONVERSATION_SYNC_STATE;
  const raw = stored as Partial<ConversationSyncState>;
  const permissionState =
    raw.permissionState === 'granted' || raw.permissionState === 'prompt' || raw.permissionState === 'denied'
      ? raw.permissionState
      : DEFAULT_CONVERSATION_SYNC_STATE.permissionState;
  return {
    folderName: typeof raw.folderName === 'string' ? raw.folderName : null,
    autoSyncAll: typeof raw.autoSyncAll === 'boolean' ? raw.autoSyncAll : false,
    permissionState,
    lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : null,
    syncedCount: typeof raw.syncedCount === 'number' && Number.isFinite(raw.syncedCount) ? raw.syncedCount : 0,
    dirtyIds: Array.isArray(raw.dirtyIds) ? raw.dirtyIds.filter((id): id is string => typeof id === 'string') : [],
    pendingRemovals: Array.isArray(raw.pendingRemovals)
      ? raw.pendingRemovals.filter((id): id is string => typeof id === 'string')
      : [],
    lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
  };
}

export const conversationSyncStorage = createStorage<ConversationSyncState>(
  CONVERSATION_SYNC_STORAGE_KEY,
  DEFAULT_CONVERSATION_SYNC_STATE,
  { liveUpdate: true, merge: mergeConversationSyncState },
);

interface DirectoryHandleWithPermissions extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

/** Saves the user-chosen conversations sync folder handle in IndexedDB. */
export async function saveConversationsFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  await (await db()).put('handles', { id: CONVERSATIONS_HANDLE_ID, handle });
}

/** Retrieves the stored conversations sync folder handle from IndexedDB, if any. */
export async function getConversationsFolderHandle(): Promise<FileSystemDirectoryHandle | undefined> {
  const record = await (await db()).get('handles', CONVERSATIONS_HANDLE_ID);
  return record?.handle;
}

/** Removes the stored conversations sync folder handle from IndexedDB. */
export async function removeConversationsFolderHandle(): Promise<void> {
  await (await db()).delete('handles', CONVERSATIONS_HANDLE_ID);
}

/** Checks whether the given handle points to the same directory as the configured skills folder. */
export async function isSameAsSkillsFolder(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const skillsHandle = await getSkillsFolderHandle();
  if (!skillsHandle) return false;
  const isSameEntry = (handle as { isSameEntry?: (other: FileSystemDirectoryHandle) => Promise<boolean> }).isSameEntry;
  if (typeof isSameEntry !== 'function') return false;
  try {
    return await isSameEntry.call(handle, skillsHandle);
  } catch {
    return false;
  }
}

/** Queries readwrite permission for the sync folder without prompting. */
export async function querySyncFolderPermission(
  handle?: FileSystemDirectoryHandle,
): Promise<'granted' | 'prompt' | 'denied' | 'no_folder'> {
  const target = handle ?? (await getConversationsFolderHandle());
  if (!target) return 'no_folder';
  const permHandle = target as DirectoryHandleWithPermissions;
  const state = permHandle.queryPermission ? await permHandle.queryPermission({ mode: 'readwrite' }) : 'granted';
  return state;
}

/** Queries and, if `'prompt'`, requests readwrite permission for the sync folder, updating `conversationSyncStorage`. */
export async function requestSyncFolderPermission(
  handle?: FileSystemDirectoryHandle,
): Promise<'granted' | 'prompt' | 'denied' | 'no_folder'> {
  const target = handle ?? (await getConversationsFolderHandle());
  if (!target) return 'no_folder';
  const permHandle = target as DirectoryHandleWithPermissions;
  let state: 'granted' | 'prompt' | 'denied' = permHandle.queryPermission
    ? await permHandle.queryPermission({ mode: 'readwrite' })
    : 'granted';
  if (state === 'prompt' && permHandle.requestPermission) {
    state = await permHandle.requestPermission({ mode: 'readwrite' });
  }
  await conversationSyncStorage.set(prev => ({ ...prev, permissionState: state }));
  return state;
}

/** Deterministic dual-32-bit FNV-1a hex hash over LF-normalized text. */
export function hashMarkdown(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n');
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    h1 ^= code & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h1 ^= (code >>> 8) & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;

    h2 ^= ((code >>> 8) & 0xff) ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
    h2 ^= code & 0xff;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function formatDatePrefix(createdAt: string): string {
  if (createdAt) {
    const isoPrefix = /^(\d{4}-\d{2}-\d{2})/.exec(createdAt.trim());
    if (isoPrefix) return isoPrefix[1];
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

/** Generates a cross-platform safe `.md` filename (`<YYYY-MM-DD>-<safe-slug>-<shortId>.md`). */
export function conversationSyncFilename(conversation: Pick<Conversation, 'id' | 'title' | 'createdAt'>): string {
  const date = formatDatePrefix(conversation.createdAt);
  let slug = (conversation.title || '')
    // eslint-disable-next-line no-control-regex -- intentionally strip ASCII control chars for filesystem safety
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, ' ')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/[. ]+$/g, '')
    .slice(0, 48)
    .replace(/[-. ]+$/g, '');

  if (!slug || WINDOWS_RESERVED_NAME.test(slug)) {
    slug = 'conversation';
  }

  const shortId = conversation.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'chat';
  return `${date}-${slug}-${shortId}.md`;
}

export interface SyncedTurn {
  role: 'user' | 'assistant' | 'notice';
  at?: string;
  text: string;
  steps?: string[];
}

export interface ParsedSyncedMarkdown {
  frontmatter: {
    id?: string;
    title?: string;
    createdAt?: string;
    updatedAt?: string;
    mode?: PermissionMode;
  };
  title: string;
  turns: SyncedTurn[];
  structured: boolean;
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

/** Prepends YAML sync frontmatter to a conversation's Markdown body. */
export function withSyncFrontmatter(
  conversation: Pick<Conversation, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'mode'>,
  markdownBody: string,
): string {
  const normalizedBody = markdownBody.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---(?:\n+|$)/, '');
  const lines = [
    '---',
    `id: ${JSON.stringify(conversation.id)}`,
    `title: ${JSON.stringify(conversation.title)}`,
    `createdAt: ${JSON.stringify(conversation.createdAt)}`,
    `updatedAt: ${JSON.stringify(conversation.updatedAt)}`,
    `mode: ${JSON.stringify(conversation.mode)}`,
    '---',
    '',
    normalizedBody.replace(/^\n+/, ''),
  ];
  return lines.join('\n');
}

function parseStamp(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed;
  const match = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)$/.exec(trimmed);
  if (match) {
    const time = match[2].length === 5 ? `${match[2]}:00` : match[2];
    return `${match[1]}T${time}.000Z`;
  }
  return undefined;
}

/**
 * Parses a synced conversation Markdown file (optional YAML frontmatter, `# Title`, `## You · ...`, `Steps:`,
 * `## Nanobrowser · ...`, and `> ...` notices). Sets `structured: false` when free-form text appears outside headings.
 */
export function parseSyncedMarkdown(raw: string): ParsedSyncedMarkdown {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const frontmatter: ParsedSyncedMarkdown['frontmatter'] = {};
  let body = normalized;

  const fmMatch = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (fmMatch) {
    body = normalized.slice(fmMatch[0].length);
    for (const line of fmMatch[1].split('\n')) {
      const pair = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
      if (!pair) continue;
      const key = pair[1];
      const value = unquoteYaml(pair[2]);
      if (!value) continue;
      if (key === 'id') frontmatter.id = value;
      else if (key === 'title') frontmatter.title = value;
      else if (key === 'createdAt') frontmatter.createdAt = value;
      else if (key === 'updatedAt') frontmatter.updatedAt = value;
      else if (key === 'mode' && (value === 'ask' || value === 'auto')) frontmatter.mode = value;
    }
  }

  const lines = body.split('\n');
  let h1Title = '';
  let structured = true;
  const turns: SyncedTurn[] = [];

  let activeTurn: SyncedTurn | null = null;
  let activeLines: string[] = [];
  let pendingSteps: string[] = [];
  let inSteps = false;
  let seenContentHeader = false;
  let seenExportNote = false;

  const flushActive = () => {
    if (!activeTurn) return;
    activeTurn.text = activeLines.join('\n').trim();
    turns.push(activeTurn);
    activeTurn = null;
    activeLines = [];
  };

  const flushPendingSteps = () => {
    if (!pendingSteps.length) return;
    turns.push({ role: 'assistant', text: '', steps: pendingSteps });
    pendingSteps = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!activeTurn && !seenContentHeader && /^#\s+(.+)$/.test(line)) {
      const match = /^#\s+(.+)$/.exec(line);
      if (match) {
        h1Title = match[1].trim();
        seenContentHeader = true;
        continue;
      }
    }

    if (!activeTurn && !inSteps && !seenExportNote && /^_Exported from Nanobrowser on .+_\s*$/.test(line.trim())) {
      seenExportNote = true;
      continue;
    }

    const youMatch = /^##\s+You(?:\s*·\s*(.+))?$/.exec(line.trim());
    if (youMatch) {
      inSteps = false;
      flushPendingSteps();
      flushActive();
      seenContentHeader = true;
      activeTurn = { role: 'user', at: parseStamp(youMatch[1]), text: '' };
      continue;
    }

    const assistantMatch = /^##\s+Nanobrowser(?:\s*·\s*(.+))?$/.exec(line.trim());
    if (assistantMatch) {
      inSteps = false;
      flushActive();
      seenContentHeader = true;
      activeTurn = {
        role: 'assistant',
        at: parseStamp(assistantMatch[1]),
        text: '',
        ...(pendingSteps.length ? { steps: pendingSteps } : {}),
      };
      pendingSteps = [];
      continue;
    }

    if (/^##\s+/.test(line.trim())) {
      structured = false;
      if (activeTurn) {
        activeLines.push(line);
      }
      continue;
    }

    if (!activeTurn && line.trim() === 'Steps:') {
      flushPendingSteps();
      inSteps = true;
      seenContentHeader = true;
      continue;
    }

    if (inSteps) {
      const stepMatch = /^[-*]\s+(.+)$/.exec(line.trim());
      if (stepMatch) {
        pendingSteps.push(stepMatch[1].trim());
        continue;
      }
      if (!line.trim()) {
        inSteps = false;
        continue;
      }
      inSteps = false;
      flushPendingSteps();
    }

    if (activeTurn) {
      activeLines.push(line);
      continue;
    }

    if (!line.trim()) continue;

    if (line.startsWith('>')) {
      const quoteLines = [line.replace(/^>\s?/, '')];
      while (i + 1 < lines.length && lines[i + 1].startsWith('>')) {
        i++;
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
      }
      flushPendingSteps();
      seenContentHeader = true;
      turns.push({ role: 'notice', text: quoteLines.join('\n').trim() });
      continue;
    }

    // Free-form text outside recognized headings/blocks.
    structured = false;
  }

  flushPendingSteps();
  flushActive();

  return {
    frontmatter,
    title: frontmatter.title || h1Title || '',
    turns,
    structured,
  };
}

/** Converts parsed `SyncedTurn` items into `EntryBody` records for `replaceConversationEntries`. */
export function turnsToEntryBodies(turns: SyncedTurn[]): Array<{ body: EntryBody; at?: string }> {
  return turns.map(turn => {
    if (turn.role === 'notice') {
      return {
        body: { type: 'ui', kind: 'notice', data: { text: turn.text, tone: 'info' } },
        ...(turn.at ? { at: turn.at } : {}),
      };
    }
    const text = turn.text || (turn.steps?.length ? turn.steps.join('\n') : '');
    return {
      body: {
        type: 'message',
        message: { role: turn.role, parts: [{ type: 'text', text }] },
      },
      ...(turn.at ? { at: turn.at } : {}),
    };
  });
}
