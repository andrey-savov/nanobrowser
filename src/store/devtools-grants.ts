// The conversations in which the user allowed page script and DevTools on the request card. Kept in
// chrome.storage.session, so a grant outlives a service worker restart but not a browser restart, and is never synced
// or exported.
export const DEVTOOLS_GRANTS_KEY = 'nb.devtoolsChats';

async function read(): Promise<string[]> {
  const stored = (await chrome.storage.session.get(DEVTOOLS_GRANTS_KEY))[DEVTOOLS_GRANTS_KEY];
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
}

/** Whether the user allowed page script and DevTools in this conversation. */
export async function hasDevtoolsGrant(conversationId: string): Promise<boolean> {
  return (await read()).includes(conversationId);
}

/** Records the user's Allow for this conversation. */
export async function grantDevtools(conversationId: string): Promise<void> {
  const ids = await read();
  if (ids.includes(conversationId)) return;
  await chrome.storage.session.set({ [DEVTOOLS_GRANTS_KEY]: [...ids, conversationId] });
}

/** Forgets a conversation's grant, when the conversation is deleted. */
export async function revokeDevtools(conversationId: string): Promise<void> {
  const ids = await read();
  if (!ids.includes(conversationId)) return;
  await chrome.storage.session.set({ [DEVTOOLS_GRANTS_KEY]: ids.filter(id => id !== conversationId) });
}
