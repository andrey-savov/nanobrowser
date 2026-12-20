// Settings → Permissions: Built-in Chrome DevTools (eval / CDP) toggle and External MCP Servers (Streamable HTTP).
import { useState } from 'react';
import { DEFAULT_SETTINGS, settingsStorage } from '@src/store/settings';
import { discoverMcpTools, mcpServersStorage } from '@src/store/mcp';
import type { McpServerConfig } from '@src/store/mcp';
import { Button, Input, Notice, Switch } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { TrashIcon } from '@src/ui/icons';
import { SettingsCard, SettingsRow } from './SettingsCard';

const EMPTY_SERVERS: McpServerConfig[] = [];

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function DevToolsCard() {
  const settings = useStorage(settingsStorage, DEFAULT_SETTINGS);
  const servers = useStorage(mcpServersStorage, EMPTY_SERVERS);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedUrl = url.trim();
    if (!trimmedName || !isValidHttpUrl(trimmedUrl)) {
      setFormError(t('devtools.mcpInvalid'));
      return;
    }
    setFormError(null);
    const id = `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const next: McpServerConfig = {
      id,
      name: trimmedName,
      url: trimmedUrl,
      enabled: true,
    };
    await mcpServersStorage.set(list => [...list, next]);
    setName('');
    setUrl('');
  };

  const handleToggle = (id: string, enabled: boolean) => {
    void mcpServersStorage.set(list => list.map(s => (s.id === id ? { ...s, enabled } : s)));
  };

  const handleRemove = (id: string) => {
    void mcpServersStorage.set(list => list.filter(s => s.id !== id));
    setServerErrors(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleTest = async (server: McpServerConfig) => {
    setTestingId(server.id);
    setServerErrors(prev => {
      const next = { ...prev };
      delete next[server.id];
      return next;
    });
    try {
      const tools = await discoverMcpTools(server);
      await mcpServersStorage.set(list => list.map(s => (s.id === server.id ? { ...s, tools } : s)));
    } catch (err) {
      setServerErrors(prev => ({
        ...prev,
        [server.id]: String((err as Error)?.message ?? err),
      }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <SettingsCard title={t('devtools.title')} description={t('devtools.hint')} className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <SettingsRow label={t('devtools.builtin')} description={t('devtools.builtinHint')}>
          <Switch
            aria-label={t('devtools.builtin')}
            checked={settings.devtoolsTools}
            onChange={on => void settingsStorage.set(s => ({ ...s, devtoolsTools: on }))}
          />
        </SettingsRow>
        {settings.devtoolsTools ? <Notice tone="warn">{t('devtools.builtinWarning')}</Notice> : null}
      </div>

      <div className="flex flex-col gap-4 border-t border-nb-border pt-5">
        <div>
          <h3 className="text-sm font-medium">{t('devtools.mcpTitle')}</h3>
          <p className="mt-0.5 text-xs text-nb-muted">{t('devtools.mcpHint')}</p>
        </div>

        {servers.length > 0 ? (
          <div className="flex flex-col gap-3">
            {servers.map(server => {
              const err = serverErrors[server.id];
              const count = server.tools?.length ?? 0;
              return (
                <div key={server.id} className="flex flex-col gap-2 rounded-lg border border-nb-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{server.name}</div>
                      <div className="truncate font-mono text-xs text-nb-muted">{server.url}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        disabled={testingId === server.id}
                        onClick={() => void handleTest(server)}>
                        {testingId === server.id ? t('devtools.mcpTesting') : t('devtools.mcpTest')}
                      </Button>
                      <Switch
                        aria-label={t('devtools.mcpToggle', { name: server.name })}
                        checked={server.enabled}
                        onChange={on => handleToggle(server.id, on)}
                      />
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-nb-muted hover:bg-nb-surface hover:text-nb-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-nb-accent"
                        aria-label={t('devtools.mcpRemove', { name: server.name })}
                        title={t('devtools.mcpRemove', { name: server.name })}
                        onClick={() => handleRemove(server.id)}>
                        <TrashIcon size={16} />
                      </button>
                    </div>
                  </div>
                  {server.tools ? (
                    <div className="text-xs text-nb-muted">
                      {count === 1 ? t('devtools.mcpToolsOne', { count }) : t('devtools.mcpTools', { count })}
                      {count > 0 ? `: ${server.tools.map(tool => tool.name).join(', ')}` : ''}
                    </div>
                  ) : null}
                  {err ? <Notice tone="error">{err}</Notice> : null}
                </div>
              );
            })}
          </div>
        ) : null}

        <form className="flex flex-wrap items-center gap-2" onSubmit={e => void handleAdd(e)}>
          <Input
            aria-label={t('devtools.mcpName')}
            placeholder="devtools"
            value={name}
            onChange={e => setName(e.target.value)}
            className="w-40"
          />
          <Input
            aria-label={t('devtools.mcpUrl')}
            placeholder="http://localhost:3000/mcp"
            value={url}
            onChange={e => setUrl(e.target.value)}
            className="min-w-56 flex-1 font-mono"
          />
          <Button type="submit">{t('devtools.mcpAdd')}</Button>
        </form>
        {formError ? <Notice tone="error">{formError}</Notice> : null}
      </div>
    </SettingsCard>
  );
}
