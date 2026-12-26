// Settings → Data → Conversation sync: pick a local folder to sync conversations as Markdown files.
import { useState } from 'react';
import {
  DEFAULT_CONVERSATION_SYNC_STATE,
  conversationSyncStorage,
  requestSyncFolderPermission,
  saveConversationsFolderHandle,
} from '@src/store/conversation-sync';
import { Button, Notice, Switch } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { SYNC_REQUEST } from '@src/ui/protocol';
import type { SyncRequestOp } from '@src/ui/protocol';
import { SettingsCard, SettingsRow } from './SettingsCard';

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function formatSyncedAt(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

async function sendSyncRequest(op: SyncRequestOp): Promise<void> {
  await chrome.runtime.sendMessage(op);
}

export function ConversationSyncCard() {
  const state = useStorage(conversationSyncStorage, DEFAULT_CONVERSATION_SYNC_STATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picker = typeof window !== 'undefined' ? (window as DirectoryPickerWindow).showDirectoryPicker : undefined;

  async function pickFolder() {
    if (!picker) return;
    setError(null);
    setBusy(true);
    try {
      const handle = await picker({ mode: 'readwrite' });
      await saveConversationsFolderHandle(handle);
      await conversationSyncStorage.set(prev => ({
        ...prev,
        folderName: handle.name,
        permissionState: 'granted',
        lastError: null,
      }));
      await sendSyncRequest({ type: SYNC_REQUEST, op: 'sync-now' });
    } catch (err) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : t('convSync.syncFailed'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setError(null);
    setBusy(true);
    try {
      await sendSyncRequest({ type: SYNC_REQUEST, op: 'sync-now' });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('convSync.syncFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function reconnectFolder() {
    setError(null);
    setBusy(true);
    try {
      const perm = await requestSyncFolderPermission();
      if (perm === 'granted') {
        await sendSyncRequest({ type: SYNC_REQUEST, op: 'sync-now' });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('convSync.syncFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function disconnectFolder() {
    setError(null);
    setBusy(true);
    try {
      await sendSyncRequest({ type: SYNC_REQUEST, op: 'disconnect-folder' });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('convSync.syncFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleAutoSyncAll(enabled: boolean) {
    setError(null);
    try {
      await sendSyncRequest({ type: SYNC_REQUEST, op: 'set-auto-sync-all', enabled });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('convSync.syncFailed'));
    }
  }

  const syncedLabel = formatSyncedAt(state.lastSyncedAt);
  const shownError = error ?? state.lastError;

  return (
    <SettingsCard title={t('convSync.title')} description={t('convSync.hint')} className="flex flex-col gap-4">
      {!picker ? (
        <Notice tone="warn">{t('convSync.unsupported')}</Notice>
      ) : !state.folderName ? (
        <div className="flex flex-col gap-3">
          <div>
            <Button disabled={busy} onClick={() => void pickFolder()}>
              {busy ? t('convSync.syncing') : t('convSync.chooseFolder')}
            </Button>
          </div>
          {shownError ? <Notice tone="error">{shownError}</Notice> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-base font-medium">{state.folderName}</span>
              <span className="text-sm text-nb-muted">
                {t(state.syncedCount === 1 ? 'convSync.countOne' : 'convSync.count', {
                  count: state.syncedCount,
                })}
                {syncedLabel ? ` · ${t('convSync.syncedAt', { time: syncedLabel })}` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => void syncNow()}>
                {busy ? t('convSync.syncing') : t('convSync.syncNow')}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => void pickFolder()}>
                {t('convSync.changeFolder')}
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void disconnectFolder()}>
                {t('convSync.disconnect')}
              </Button>
            </div>
          </div>

          {state.permissionState !== 'granted' ? (
            <Notice tone="warn">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span>{t('convSync.permissionNeeded')}</span>
                <Button disabled={busy} onClick={() => void reconnectFolder()}>
                  {t('convSync.reconnect')}
                </Button>
              </div>
            </Notice>
          ) : null}

          {shownError ? <Notice tone="error">{shownError}</Notice> : null}

          <SettingsRow label={t('convSync.autoSyncAll')} description={t('convSync.autoSyncAllHint')}>
            <Switch
              checked={state.autoSyncAll}
              aria-label={t('convSync.autoSyncAll')}
              onChange={enabled => void toggleAutoSyncAll(enabled)}
            />
          </SettingsRow>
        </div>
      )}
    </SettingsCard>
  );
}
