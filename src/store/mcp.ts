// Lightweight zero-dependency Streamable HTTP MCP (JSON-RPC 2.0) client and server storage.
import { createStorage } from './storage';

export const MCP_SERVERS_STORAGE_KEY = 'nb.mcpServers';

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  headers?: Record<string, string>;
  tools?: McpToolInfo[];
}

export const mcpServersStorage = createStorage<McpServerConfig[]>(MCP_SERVERS_STORAGE_KEY, [], {
  liveUpdate: true,
});

const MCP_PROTOCOL_VERSION = '2025-03-26';
let nextRequestId = 1;
const sessionCache = new Map<string, string>();

/** Replaces characters outside `[a-zA-Z0-9_-]` with `_` so names are valid LLM tool identifiers. */
export function sanitizeMcpSegment(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'server';
}

/** Namespaces an external MCP tool as `mcp__<server>__<tool>`. */
export function mcpToolName(serverName: string, toolName: string): string {
  return `mcp__${sanitizeMcpSegment(serverName)}__${sanitizeMcpSegment(toolName)}`;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

/** Extracts a JSON-RPC response object from a `text/event-stream` body. */
export function parseSseJsonRpc(body: string): JsonRpcResponse {
  const lines = body.split(/\r?\n/);
  let dataLines: string[] = [];
  let lastParsed: JsonRpcResponse | undefined;

  const flush = () => {
    if (!dataLines.length) return;
    const raw = dataLines.join('\n').trim();
    dataLines = [];
    if (!raw || raw === '[DONE]') return;
    try {
      const parsed = JSON.parse(raw) as JsonRpcResponse;
      if (parsed && typeof parsed === 'object') {
        lastParsed = parsed;
      }
    } catch {
      // Ignore non-JSON SSE comments/keepalives.
    }
  };

  for (const line of lines) {
    if (line === '') {
      flush();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  flush();

  if (!lastParsed) {
    throw new Error('MCP SSE response contained no JSON-RPC payload');
  }
  return lastParsed;
}

/** An HTTP failure from an MCP server, with its status code. */
export class McpHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'McpHttpError';
  }
}

export interface McpRequestOptions {
  headers?: Record<string, string>;
  sessionId?: string;
  signal?: AbortSignal;
  notification?: boolean;
}

export async function mcpRequest<T = unknown>(
  url: string,
  method: string,
  params?: Record<string, unknown>,
  opts: McpRequestOptions = {},
): Promise<{ result?: T; sessionId?: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...opts.headers,
  };
  if (opts.sessionId) {
    headers['Mcp-Session-Id'] = opts.sessionId;
  }

  const payload: Record<string, unknown> = {
    jsonrpc: '2.0',
    method,
    ...(opts.notification ? {} : { id: nextRequestId++ }),
    ...(params !== undefined ? { params } : {}),
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: opts.signal,
  });

  const sessionId = response.headers.get('Mcp-Session-Id') ?? opts.sessionId;

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new McpHttpError(
      response.status,
      `MCP HTTP ${response.status}${errText ? `: ${errText.slice(0, 300)}` : ''}`,
    );
  }

  if (opts.notification || response.status === 202 || response.status === 204) {
    return { sessionId };
  }

  const text = await response.text();
  if (!text.trim()) {
    return { sessionId };
  }

  const contentType = response.headers.get('Content-Type') ?? '';
  const rpc: JsonRpcResponse = contentType.includes('text/event-stream')
    ? parseSseJsonRpc(text)
    : (JSON.parse(text) as JsonRpcResponse);

  if (rpc.error) {
    const code = rpc.error.code !== undefined ? ` ${rpc.error.code}` : '';
    throw new Error(`MCP error${code}: ${rpc.error.message ?? JSON.stringify(rpc.error)}`);
  }

  return { result: rpc.result as T, sessionId };
}

async function initializeSession(
  server: Pick<McpServerConfig, 'url' | 'headers'>,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const init = await mcpRequest(
    server.url,
    'initialize',
    {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'nanobrowser', version: '1.0.0' },
    },
    { headers: server.headers, signal },
  );

  await mcpRequest(
    server.url,
    'notifications/initialized',
    {},
    {
      headers: server.headers,
      sessionId: init.sessionId,
      signal,
      notification: true,
    },
  ).catch(() => undefined);

  if (init.sessionId) {
    sessionCache.set(server.url, init.sessionId);
  }
  return init.sessionId;
}

interface ToolsListResult {
  tools?: Array<{
    name?: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
  }>;
  nextCursor?: string;
}

/** Connects to a Streamable HTTP MCP server and returns its advertised tools. */
export async function discoverMcpTools(
  server: Pick<McpServerConfig, 'url' | 'headers'>,
  signal?: AbortSignal,
): Promise<McpToolInfo[]> {
  const sessionId = await initializeSession(server, signal);
  const discovered: McpToolInfo[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < 10; page++) {
    const res = await mcpRequest<ToolsListResult>(server.url, 'tools/list', cursor ? { cursor } : {}, {
      headers: server.headers,
      sessionId,
      signal,
    });
    const items = res.result?.tools ?? [];
    for (const item of items) {
      if (!item?.name) continue;
      discovered.push({
        name: item.name,
        ...(item.description ? { description: item.description } : {}),
        inputSchema:
          item.inputSchema && typeof item.inputSchema === 'object'
            ? item.inputSchema
            : { type: 'object', properties: {} },
      });
    }
    if (!res.result?.nextCursor) break;
    cursor = res.result.nextCursor;
  }

  return discovered;
}

interface ToolCallContentItem {
  type?: string;
  text?: string;
  mimeType?: string;
  data?: string;
  resource?: { uri?: string; text?: string };
}

interface ToolCallResult {
  content?: ToolCallContentItem[];
  isError?: boolean;
}

function formatMcpContent(content: ToolCallContentItem[] | undefined): string {
  if (!content?.length) return '(empty result)';
  return content
    .map(item => {
      if (item.type === 'text' && typeof item.text === 'string') return item.text;
      if (item.type === 'image') return `[image: ${item.mimeType ?? 'image/png'}]`;
      if (item.type === 'resource' && item.resource) {
        return item.resource.text ?? `[resource: ${item.resource.uri ?? 'unknown'}]`;
      }
      return JSON.stringify(item);
    })
    .join('\n');
}

/** Calls a tool on a Streamable HTTP MCP server, initializing or refreshing the session as needed. */
export async function callMcpTool(
  server: Pick<McpServerConfig, 'url' | 'headers'>,
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ text: string; isError: boolean }> {
  let sessionId = sessionCache.get(server.url);
  if (!sessionId) {
    sessionId = await initializeSession(server, signal);
  }

  let res: { result?: ToolCallResult; sessionId?: string };
  try {
    res = await mcpRequest<ToolCallResult>(
      server.url,
      'tools/call',
      { name: toolName, arguments: args },
      { headers: server.headers, sessionId, signal },
    );
  } catch (err) {
    // Only an expired session is retried: the Streamable HTTP spec answers a request with an unknown session id with
    // 404, and the server did not run the tool. Any other failure (a 5xx, a dropped connection, a JSON-RPC error) may
    // come after the tool already ran, so it is never sent again; nor is a call the user stopped.
    const expired = err instanceof McpHttpError && err.status === 404 && sessionId !== undefined;
    if (!expired || signal?.aborted) throw err;
    sessionCache.delete(server.url);
    const freshSessionId = await initializeSession(server, signal);
    res = await mcpRequest<ToolCallResult>(
      server.url,
      'tools/call',
      { name: toolName, arguments: args },
      { headers: server.headers, sessionId: freshSessionId, signal },
    );
  }

  const text = formatMcpContent(res.result?.content);
  return { text, isError: Boolean(res.result?.isError) };
}

/** Clears the in-memory MCP session cache (useful in tests or when servers are removed). */
export function clearMcpSessionCache(): void {
  sessionCache.clear();
}
