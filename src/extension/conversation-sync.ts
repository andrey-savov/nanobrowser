// Background two-way Markdown conversation sync manager: serializes per-conversation file writes, detects disk
// conflicts before overwriting, discovers remote files, and reconciles dirty/pending queues on startup.
import { conversationMarkdown } from '@src/agent/export';
import type { ResolvedModel } from '@src/agent/run';
import { mergeConversationWithDisk } from '@src/agent/sync-merge';
import {
  CONVERSATIONS_SUBDIR,
  DEFAULT_CONVERSATION_SYNC_STATE,
  conversationSyncFilename,
  conversationSyncStorage,
  getConversationsFolderHandle,
  hashMarkdown,
  parseSyncedMarkdown,
  querySyncFolderPermission,
  removeConversationsFolderHandle,
  turnsToEntryBodies,
  withSyncFrontmatter,
} from '@src/store/conversation-sync';
import {
  activeBranch,
  createConversation,
  getConversation,
  listConversations,
  replaceConversationEntries,
  updateConversation,
} from '@src/store/conversations';
import { DEFAULT_SETTINGS, settingsStorage } from '@src/store/settings';
import type { Conversation } from '@src/store/types';

function isNotFoundError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'NotFoundError';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function localTimestampMs(conversation: Conversation): number {
  const updatedMs = Date.parse(conversation.updatedAt);
  const syncedMs = conversation.syncedAt ? Date.parse(conversation.syncedAt) : 0;
  return Math.max(
    Number.isFinite(updatedMs) ? updatedMs : 0,
    Number.isFinite(syncedMs) ? syncedMs : 0,
    conversation.syncedFileMtime ?? 0,
  );
}

function isDiskNewer(conversation: Conversation, diskMtime: number, diskText: string): boolean {
  if (conversation.syncedHash && hashMarkdown(diskText) === conversation.syncedHash) return false;
  return diskMtime > localTimestampMs(conversation);
}

function addUnique(items: string[], value: string): string[] {
  return items.includes(value) ? items : [...items, value];
}

function removeItem(items: string[], value: string): string[] {
  return items.filter(item => item !== value);
}

export class ConversationSyncManager {
  #locks = new Map<string, Promise<void>>();

  /** Serializes operations for a single conversation so concurrent writes never collide on cloud sync locks. */
  async #withLock<T>(conversationId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.#locks.get(conversationId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>(resolve => {
      release = resolve;
    });
    const tail = prev.then(() => next);
    this.#locks.set(conversationId, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.#locks.get(conversationId) === tail) {
        this.#locks.delete(conversationId);
      }
    }
  }

  async #getSubdir(
    create: boolean,
  ): Promise<
    | { ok: true; handle: FileSystemDirectoryHandle; subdir: FileSystemDirectoryHandle }
    | { ok: false; state: 'no_folder' | 'prompt' | 'denied' }
  > {
    const handle = await getConversationsFolderHandle();
    if (!handle) return { ok: false, state: 'no_folder' };
    const state = await querySyncFolderPermission(handle);
    if (state !== 'granted') {
      await conversationSyncStorage.set(prev => ({
        ...prev,
        permissionState: state === 'no_folder' ? 'prompt' : state,
      }));
      return { ok: false, state };
    }
    const current = await conversationSyncStorage.get();
    if (current.permissionState !== 'granted') {
      await conversationSyncStorage.set(prev => ({ ...prev, permissionState: 'granted', lastError: null }));
    }
    const subdir = await handle.getDirectoryHandle(CONVERSATIONS_SUBDIR, { create });
    return { ok: true, handle, subdir };
  }

  async #markDirty(conversationId: string, error?: string): Promise<void> {
    await conversationSyncStorage.set(prev => ({
      ...prev,
      dirtyIds: addUnique(prev.dirtyIds, conversationId),
      ...(error !== undefined ? { lastError: error } : {}),
    }));
  }

  async #queueRemoval(filename: string): Promise<void> {
    await conversationSyncStorage.set(prev => ({
      ...prev,
      pendingRemovals: addUnique(prev.pendingRemovals, filename),
    }));
  }

  async #removeFileIfPresent(subdir: FileSystemDirectoryHandle, filename: string): Promise<void> {
    try {
      await subdir.removeEntry(filename);
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
  }

  async #readFile(
    subdir: FileSystemDirectoryHandle,
    filename: string,
  ): Promise<{ text: string; mtime: number } | null> {
    try {
      const fileHandle = await subdir.getFileHandle(filename);
      const file = await fileHandle.getFile();
      return { text: await file.text(), mtime: file.lastModified };
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
  }

  async #refreshCount(): Promise<number> {
    const count = (await listConversations()).filter(c => c.synced).length;
    await conversationSyncStorage.set(prev => ({ ...prev, syncedCount: count }));
    return count;
  }

  async #syncConversationUnlocked(conversationId: string): Promise<void> {
    const conversation = await getConversation(conversationId);
    if (!conversation?.synced || conversation.syncRequired) return;

    const dir = await this.#getSubdir(true);
    if (!dir.ok) {
      await this.#markDirty(conversationId);
      return;
    }

    try {
      if (conversation.syncedFilename) {
        const disk = await this.#readFile(dir.subdir, conversation.syncedFilename);
        if (disk && isDiskNewer(conversation, disk.mtime, disk.text)) {
          await updateConversation(conversationId, { syncRequired: true, updatedAt: conversation.updatedAt });
          await conversationSyncStorage.set(prev => ({
            ...prev,
            dirtyIds: removeItem(prev.dirtyIds, conversationId),
          }));
          return;
        }
      }

      const branch = await activeBranch(conversationId);
      const targetFilename = conversationSyncFilename(conversation);
      const syncedAt = new Date().toISOString();
      const markdown = withSyncFrontmatter(
        conversation,
        conversationMarkdown(conversation, branch, new Date(syncedAt)),
      );
      const syncedHash = hashMarkdown(markdown);

      const fileHandle = await dir.subdir.getFileHandle(targetFilename, { create: true });
      const writable = await fileHandle.createWritable();
      try {
        await writable.write(markdown);
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      }

      const writtenFile = await fileHandle.getFile();
      const syncedFileMtime = writtenFile.lastModified;

      if (conversation.syncedFilename && conversation.syncedFilename !== targetFilename) {
        await this.#removeFileIfPresent(dir.subdir, conversation.syncedFilename);
      }

      await updateConversation(conversationId, {
        syncedFilename: targetFilename,
        syncedAt,
        syncedFileMtime,
        syncedHash,
        syncRequired: false,
        updatedAt: conversation.updatedAt,
      });

      const count = (await listConversations()).filter(c => c.synced).length;
      await conversationSyncStorage.set(prev => ({
        ...prev,
        permissionState: 'granted',
        lastSyncedAt: syncedAt,
        syncedCount: count,
        dirtyIds: removeItem(prev.dirtyIds, conversationId),
        lastError: null,
      }));
    } catch (error) {
      await this.#markDirty(conversationId, errorMessage(error));
    }
  }

  /** Writes the conversation's Markdown file to disk unless a newer divergent disk edit exists. */
  async syncConversation(conversationId: string): Promise<void> {
    return this.#withLock(conversationId, () => this.#syncConversationUnlocked(conversationId));
  }

  /** Checks whether the synced file on disk has newer external edits and marks `syncRequired` if so. */
  async checkConversation(conversationId: string): Promise<Conversation | undefined> {
    return this.#withLock(conversationId, async () => {
      const conversation = await getConversation(conversationId);
      if (!conversation?.synced || !conversation.syncedFilename) return conversation;

      const dir = await this.#getSubdir(false).catch(() => ({ ok: false as const, state: 'no_folder' as const }));
      if (!dir.ok) return conversation;

      const disk = await this.#readFile(dir.subdir, conversation.syncedFilename).catch(() => null);
      if (!disk) return conversation;

      if (isDiskNewer(conversation, disk.mtime, disk.text)) {
        if (!conversation.syncRequired) {
          return updateConversation(conversationId, { syncRequired: true, updatedAt: conversation.updatedAt });
        }
        return conversation;
      }
      if (conversation.syncRequired) {
        return updateConversation(conversationId, { syncRequired: false, updatedAt: conversation.updatedAt });
      }
      return conversation;
    });
  }

  /** Removes the synced Markdown file from disk (or queues removal) and clears sync metadata on the conversation. */
  async desyncConversation(conversationId: string): Promise<void> {
    return this.#withLock(conversationId, async () => {
      const conversation = await getConversation(conversationId);
      if (!conversation) return;

      if (conversation.syncedFilename) {
        const dir = await this.#getSubdir(false).catch(() => ({ ok: false as const, state: 'no_folder' as const }));
        if (dir.ok) {
          await this.#removeFileIfPresent(dir.subdir, conversation.syncedFilename).catch(() =>
            this.#queueRemoval(conversation.syncedFilename!),
          );
        } else if (dir.state !== 'no_folder') {
          await this.#queueRemoval(conversation.syncedFilename);
        }
      }

      await updateConversation(conversationId, {
        synced: false,
        syncedFilename: undefined,
        syncedFileMtime: undefined,
        syncedHash: undefined,
        syncRequired: false,
        updatedAt: conversation.updatedAt,
      });

      const count = (await listConversations()).filter(c => c.synced).length;
      await conversationSyncStorage.set(prev => ({
        ...prev,
        syncedCount: count,
        dirtyIds: removeItem(prev.dirtyIds, conversationId),
      }));
    });
  }

  /** Removes the synced Markdown file when a synced conversation is deleted. */
  async onConversationDeleted(conversation: Conversation): Promise<void> {
    if (!conversation.synced || !conversation.syncedFilename) {
      await conversationSyncStorage.set(prev => ({
        ...prev,
        dirtyIds: removeItem(prev.dirtyIds, conversation.id),
      }));
      await this.#refreshCount();
      return;
    }

    const dir = await this.#getSubdir(false).catch(() => ({ ok: false as const, state: 'no_folder' as const }));
    if (dir.ok) {
      await this.#removeFileIfPresent(dir.subdir, conversation.syncedFilename).catch(() =>
        this.#queueRemoval(conversation.syncedFilename!),
      );
    } else if (dir.state !== 'no_folder') {
      await this.#queueRemoval(conversation.syncedFilename);
    }

    const count = (await listConversations()).filter(c => c.synced).length;
    await conversationSyncStorage.set(prev => ({
      ...prev,
      syncedCount: count,
      dirtyIds: removeItem(prev.dirtyIds, conversation.id),
    }));
  }

  /** Pulls disk changes into IndexedDB (using LLM merge on conflict) and writes back the merged state. */
  async pullConversation(conversationId: string, model?: ResolvedModel): Promise<Conversation | undefined> {
    return this.#withLock(conversationId, async () => {
      const conversation = await getConversation(conversationId);
      if (!conversation) return undefined;

      const dir = await this.#getSubdir(true);
      if (!dir.ok) {
        throw new Error(
          dir.state === 'no_folder'
            ? 'No conversations sync folder is connected.'
            : 'Folder permission is required to sync.',
        );
      }

      const filename = conversation.syncedFilename ?? conversationSyncFilename(conversation);
      const disk = await this.#readFile(dir.subdir, filename);
      if (!disk) {
        throw new Error(`Synced file ${filename} was not found on disk.`);
      }

      const branch = await activeBranch(conversationId);
      const merged = await mergeConversationWithDisk({
        conversation,
        branch,
        diskMarkdown: disk.text,
        model,
      });

      await replaceConversationEntries(conversationId, turnsToEntryBodies(merged.turns), {
        title: merged.title,
        synced: true,
        syncRequired: false,
      });

      await this.#syncConversationUnlocked(conversationId);
      return getConversation(conversationId);
    });
  }

  /** Reconciles pending removals, dirty conversations, and disk files at startup or on manual sync. */
  async syncNow(): Promise<void> {
    const dir = await this.#getSubdir(true).catch(error => {
      void conversationSyncStorage.set(prev => ({ ...prev, lastError: errorMessage(error) }));
      return { ok: false as const, state: 'no_folder' as const };
    });
    if (!dir.ok) {
      await this.#refreshCount();
      return;
    }

    const state = await conversationSyncStorage.get();

    // 1. Flush pending removals.
    const remainingRemovals: string[] = [];
    for (const filename of state.pendingRemovals) {
      try {
        await this.#removeFileIfPresent(dir.subdir, filename);
      } catch {
        remainingRemovals.push(filename);
      }
    }
    await conversationSyncStorage.set(prev => ({ ...prev, pendingRemovals: remainingRemovals }));

    // 2. Flush dirty conversations.
    for (const id of state.dirtyIds) {
      await this.syncConversation(id);
    }

    // 3. Scan disk files to discover new conversations and detect external edits.
    const all = await listConversations();
    const byFilename = new Map<string, Conversation>();
    const byId = new Map<string, Conversation>();
    for (const c of all) {
      byId.set(c.id, c);
      if (c.syncedFilename) byFilename.set(c.syncedFilename, c);
    }

    const settings = (await settingsStorage.get()) ?? DEFAULT_SETTINGS;
    for await (const [name, entry] of dir.subdir.entries()) {
      if (entry.kind !== 'file' || !name.endsWith('.md')) continue;
      const file = await (entry as FileSystemFileHandle).getFile().catch(() => null);
      if (!file) continue;
      const text = await file.text().catch(() => null);
      if (text === null) continue;

      const parsed = parseSyncedMarkdown(text);
      const existing = byFilename.get(name) ?? (parsed.frontmatter.id ? byId.get(parsed.frontmatter.id) : undefined);

      if (existing) {
        if (existing.synced) {
          if (isDiskNewer(existing, file.lastModified, text)) {
            if (!existing.syncRequired || !existing.syncedFilename) {
              await updateConversation(existing.id, {
                syncRequired: true,
                ...(existing.syncedFilename ? {} : { syncedFilename: name }),
                updatedAt: existing.updatedAt,
              });
            }
          } else if (existing.syncRequired) {
            await updateConversation(existing.id, {
              syncRequired: false,
              ...(existing.syncedFilename ? {} : { syncedFilename: name }),
              updatedAt: existing.updatedAt,
            });
          }
        }
      } else {
        const created = await createConversation({
          ...(parsed.frontmatter.id ? { id: parsed.frontmatter.id } : {}),
          mode: parsed.frontmatter.mode ?? settings.defaultMode ?? 'ask',
          title: parsed.title || name.replace(/\.md$/, ''),
          ...(parsed.frontmatter.createdAt ? { createdAt: parsed.frontmatter.createdAt } : {}),
          ...(parsed.frontmatter.updatedAt ? { updatedAt: parsed.frontmatter.updatedAt } : {}),
          synced: true,
          syncRequired: true,
          syncedFilename: name,
        });
        byId.set(created.id, created);
        byFilename.set(name, created);
      }
    }

    const syncedCount = (await listConversations()).filter(c => c.synced).length;
    await conversationSyncStorage.set(prev => ({
      ...prev,
      permissionState: 'granted',
      syncedCount,
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    }));
  }

  /** Runs startup reconciliation without throwing if the folder is disconnected or awaiting permission. */
  async restore(): Promise<void> {
    await this.syncNow();
  }

  /** Updates `autoSyncAll` and, when enabled, marks and syncs all existing non-synced conversations. */
  async setAutoSyncAll(enabled: boolean): Promise<void> {
    await conversationSyncStorage.set(prev => ({ ...prev, autoSyncAll: enabled }));
    if (enabled) {
      const all = await listConversations();
      for (const c of all) {
        if (!c.synced) {
          await updateConversation(c.id, { synced: true, updatedAt: c.updatedAt });
          await this.syncConversation(c.id);
        }
      }
    }
    await this.#refreshCount();
  }

  /** Clears sync queues, resets sync storage state, and removes the folder handle while keeping disk files intact. */
  async disconnectFolder(): Promise<void> {
    await conversationSyncStorage.set(() => DEFAULT_CONVERSATION_SYNC_STATE);
    await removeConversationsFolderHandle();
  }
}
