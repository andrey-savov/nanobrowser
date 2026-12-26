// The product's wiring in the service worker. Listener registration stays synchronous at worker start.
import './panel';
import { addFirstShortcuts } from './first-run';
import { listenForPanels } from './panel-port';
import { RunManager } from './run-manager';
import { listenForSelections } from './selection';
import { upgradeFromOldVersion } from './upgrade';
import { openWhatsNew } from '@src/store/whats-new';
import { WHATS_NEW, releaseOf } from '@src/ui/whats-new';
import { DATA_REQUEST, SYNC_REQUEST } from '@src/ui/protocol';

export const runManager = new RunManager();
listenForPanels(runManager);
listenForSelections(runManager);
// The watchdog alarm only wakes the worker; starting it is what restores an unfinished run.
// The welcome page and the first shortcut on install. Unattended check builds are installed on every run, so they
// skip both.
chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'update') {
    console.info(`[install] updated from ${details.previousVersion}`);
    // A release with highlights shows its card once in the side panel.
    const release = releaseOf(chrome.runtime.getManifest().version);
    if (WHATS_NEW[release] && releaseOf(details.previousVersion ?? '') !== release) {
      void openWhatsNew(release).catch(error => console.error('[install] what is new failed', error));
    }
  }
  if (details.reason !== 'install' || import.meta.env.WXT_AUTORUN_URL) return;
  void addFirstShortcuts().catch(error => console.error('[install] first shortcut failed', error));
  void chrome.tabs.create({ url: chrome.runtime.getURL('/welcome.html') });
});
// Settings → Data → Delete everything goes through the RunManager, which stops running tasks first.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const m = message as { type?: string; op?: string; enabled?: boolean; conversationId?: string };
  if (m?.type === DATA_REQUEST) {
    const done = m.op === 'delete-all' ? runManager.deleteAll() : Promise.reject(new Error('unknown request'));
    done.then(
      () => reply({ ok: true }),
      error => reply({ ok: false, error: String(error) }),
    );
    return true;
  }
  if (m?.type === SYNC_REQUEST) {
    const sync = runManager.syncManager;
    const done =
      m.op === 'sync-now'
        ? sync.syncNow()
        : m.op === 'set-auto-sync-all'
          ? sync.setAutoSyncAll(Boolean(m.enabled))
          : m.op === 'disconnect-folder'
            ? sync.disconnectFolder()
            : m.op === 'check-conversation' && typeof m.conversationId === 'string'
              ? sync.checkConversation(m.conversationId)
              : Promise.reject(new Error('unknown sync request'));
    done.then(
      result => reply({ ok: true, result }),
      error => reply({ ok: false, error: String(error) }),
    );
    return true;
  }
  return undefined;
});
chrome.alarms?.onAlarm.addListener(() => undefined);
void runManager.restore().catch(error => console.error('[runs] restore failed', error));
void runManager.syncManager.restore().catch(error => console.error('[sync] restore failed', error));
// An update from the old Nanobrowser: its data is moved on the first start that finds it, whenever that comes.
void upgradeFromOldVersion().catch(error => console.error('[upgrade] move failed', error));
