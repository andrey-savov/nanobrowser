// Settings → Memory → Skills folder: pick a local folder of Markdown skills (e.g. synced via OneDrive or Google Drive)
// and cache them so the agent can use them in every conversation.
import { useState } from 'react';
import {
  DEFAULT_SKILLS_STATE,
  clearSkills,
  saveSkillsFolderHandle,
  skillsStorage,
  syncSkillsFolder,
} from '@src/store/skills';
import { Button, Notice } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { SettingsCard } from './SettingsCard';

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

export function SkillsCard() {
  const state = useStorage(skillsStorage, DEFAULT_SKILLS_STATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picker = typeof window !== 'undefined' ? (window as DirectoryPickerWindow).showDirectoryPicker : undefined;

  async function pickFolder() {
    if (!picker) return;
    setError(null);
    setBusy(true);
    try {
      const handle = await picker({ mode: 'readwrite' });
      await saveSkillsFolderHandle(handle);
      await syncSkillsFolder(handle);
    } catch (err) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : t('skills.syncFailed'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setError(null);
    setBusy(true);
    try {
      await syncSkillsFolder();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('skills.syncFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function removeFolder() {
    setError(null);
    setBusy(true);
    try {
      await clearSkills();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('skills.syncFailed'));
    } finally {
      setBusy(false);
    }
  }

  const syncedLabel = formatSyncedAt(state.syncedAt);

  return (
    <SettingsCard title={t('skills.title')} description={t('skills.hint')} className="flex flex-col gap-4">
      {!picker ? (
        <Notice tone="warn">{t('skills.unsupported')}</Notice>
      ) : !state.folderName ? (
        <div className="flex flex-col gap-3">
          <div>
            <Button disabled={busy} onClick={() => void pickFolder()}>
              {busy ? t('skills.syncing') : t('skills.chooseFolder')}
            </Button>
          </div>
          {error ? <Notice tone="error">{error}</Notice> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-base font-medium">{state.folderName}</span>
              <span className="text-sm text-nb-muted">
                {t(state.skills.length === 1 ? 'skills.countOne' : 'skills.count', {
                  count: state.skills.length,
                })}
                {syncedLabel ? ` · ${t('skills.syncedAt', { time: syncedLabel })}` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => void syncNow()}>
                {busy ? t('skills.syncing') : t('skills.syncNow')}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => void pickFolder()}>
                {t('skills.changeFolder')}
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void removeFolder()}>
                {t('skills.removeFolder')}
              </Button>
            </div>
          </div>

          {error ? <Notice tone="error">{error}</Notice> : null}
          {state.truncated ? <Notice tone="warn">{t('skills.truncated')}</Notice> : null}

          {state.skills.length === 0 ? (
            <p className="text-sm text-nb-muted">{t('skills.empty')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-nb-border rounded-lg border border-nb-border">
              {state.skills.map(skill => (
                <li key={skill.id} className="flex flex-col gap-0.5 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{skill.name}</span>
                    <span className="font-mono text-xs text-nb-muted">{skill.relativePath}</span>
                  </div>
                  {skill.description ? <p className="text-sm text-nb-muted">{skill.description}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </SettingsCard>
  );
}
