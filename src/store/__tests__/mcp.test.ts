import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  callMcpTool,
  clearMcpSessionCache,
  discoverMcpTools,
  mcpRequest,
  mcpToolName,
  parseSseJsonRpc,
  sanitizeMcpSegment,
} from '../mcp';

function jsonResponse(body: unknown, opts: { status?: number; sessionId?: string } = {}): Response {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (opts.sessionId) headers.set('Mcp-Session-Id', opts.sessionId);
  return new Response(JSON.stringify(body), { status: opts.status ?? 200, headers });
}

function sseResponse(body: string, opts: { status?: number; sessionId?: string } = {}): Response {
  const headers = new Headers({ 'Content-Type': 'text/event-stream' });
  if (opts.sessionId) headers.set('Mcp-Session-Id', opts.sessionId);
  return new Response(body, { status: opts.status ?? 200, headers });
}

describe('mcp naming helpers', () => {
  it('sanitizes segments to valid LLM tool identifiers', () => {
    expect(sanitizeMcpSegment('Chrome DevTools')).toBe('Chrome_DevTools');
    expect(sanitizeMcpSegment('  my.server/v1  ')).toBe('my_server_v1');
    expect(sanitizeMcpSegment('___')).toBe('server');
    expect(sanitizeMcpSegment('')).toBe('server');
  });

  it('namespaces MCP tools as mcp__<server>__<tool>', () => {
    expect(mcpToolName('Chrome DevTools', 'take_snapshot')).toBe('mcp__Chrome_DevTools__take_snapshot');
    expect(mcpToolName('local:3000', 'dom.querySelector')).toBe('mcp__local_3000__dom_querySelector');
  });
});

describe('parseSseJsonRpc', () => {
  it('parses a single SSE data event', () => {
    const body = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n';
    expect(parseSseJsonRpc(body)).toEqual({ jsonrpc: '2.0', id: 1, result: { ok: true } });
  });

  it('ignores comments, non-JSON lines, and [DONE], returning the last JSON-RPC payload', () => {
    const body = [
      ': keepalive',
      'data: not-json',
      '',
      'data: {"jsonrpc":"2.0","id":1,"result":{"step":1}}',
      '',
      'data: {"jsonrpc":"2.0","id":1,"result":{"step":2}}',
      '',
      'data: [DONE]',
      '',
    ].join('\n');
    expect(parseSseJsonRpc(body)).toEqual({ jsonrpc: '2.0', id: 1, result: { step: 2 } });
  });

  it('throws when SSE stream contains no JSON-RPC payload', () => {
    expect(() => parseSseJsonRpc(': ping\n\ndata: [DONE]\n\n')).toThrow(
      'MCP SSE response contained no JSON-RPC payload',
    );
  });
});

describe('Streamable HTTP MCP client', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    clearMcpSessionCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('handles JSON responses and captures Mcp-Session-Id', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ jsonrpc: '2.0', id: 1, result: { hello: 'world' } }, { sessionId: 'sess-123' }),
    );

    const res = await mcpRequest<{ hello: string }>('http://localhost:3000/mcp', 'ping', { a: 1 });
    expect(res).toEqual({ result: { hello: 'world' }, sessionId: 'sess-123' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/mcp');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['Accept']).toBe('application/json, text/event-stream');
    const sent = JSON.parse(String(init?.body));
    expect(sent.jsonrpc).toBe('2.0');
    expect(sent.method).toBe('ping');
    expect(sent.params).toEqual({ a: 1 });
    expect(typeof sent.id).toBe('number');
  });

  it('handles SSE responses', async () => {
    fetchMock.mockResolvedValueOnce(
      sseResponse('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"tools":[]}}\n\n', {
        sessionId: 'sess-sse',
      }),
    );

    const res = await mcpRequest<{ tools: unknown[] }>('http://localhost:3000/mcp', 'tools/list', {});
    expect(res).toEqual({ result: { tools: [] }, sessionId: 'sess-sse' });
  });

  it('throws on HTTP error status and JSON-RPC error payloads', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));
    await expect(mcpRequest('http://localhost:3000/mcp', 'tools/list')).rejects.toThrow('MCP HTTP 401: Unauthorized');

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Method not found' } }),
    );
    await expect(mcpRequest('http://localhost:3000/mcp', 'unknown/method')).rejects.toThrow(
      'MCP error -32601: Method not found',
    );
  });

  it('discovers tools across initialize, notifications/initialized, and paginated tools/list', async () => {
    fetchMock
      // initialize
      .mockResolvedValueOnce(
        jsonResponse({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }, { sessionId: 's-1' }),
      )
      // notifications/initialized
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      // tools/list page 1
      .mockResolvedValueOnce(
        jsonResponse({
          jsonrpc: '2.0',
          id: 2,
          result: {
            tools: [
              {
                name: 'evaluate_script',
                description: 'Run JS in page',
                inputSchema: { type: 'object', properties: { script: { type: 'string' } } },
              },
            ],
            nextCursor: 'page-2',
          },
        }),
      )
      // tools/list page 2
      .mockResolvedValueOnce(
        sseResponse('data: {"jsonrpc":"2.0","id":3,"result":{"tools":[{"name":"list_console"}]}}\n\n'),
      );

    const tools = await discoverMcpTools({ url: 'http://localhost:3000/mcp' });
    expect(tools).toEqual([
      {
        name: 'evaluate_script',
        description: 'Run JS in page',
        inputSchema: { type: 'object', properties: { script: { type: 'string' } } },
      },
      {
        name: 'list_console',
        inputSchema: { type: 'object', properties: {} },
      },
    ]);

    // Verify session header was forwarded to tools/list
    const listCallHeaders = fetchMock.mock.calls[2][1]?.headers as Record<string, string>;
    expect(listCallHeaders['Mcp-Session-Id']).toBe('s-1');
  });

  it('calls tools, reuses cached session, formats content, and surfaces isError', async () => {
    fetchMock
      // initialize
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }, { sessionId: 'cached-s' }))
      // notifications/initialized
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      // first tools/call
      .mockResolvedValueOnce(
        jsonResponse({
          jsonrpc: '2.0',
          id: 2,
          result: {
            content: [
              { type: 'text', text: 'hello' },
              { type: 'image', mimeType: 'image/webp' },
              { type: 'resource', resource: { uri: 'file:///a.txt', text: 'file body' } },
            ],
            isError: false,
          },
        }),
      )
      // second tools/call (reuses cached-s without re-initializing)
      .mockResolvedValueOnce(
        jsonResponse({
          jsonrpc: '2.0',
          id: 3,
          result: {
            content: [{ type: 'text', text: 'selector not found' }],
            isError: true,
          },
        }),
      );

    const server = { url: 'http://localhost:3000/mcp' };
    const first = await callMcpTool(server, 'inspect', { selector: '#app' });
    expect(first).toEqual({
      text: 'hello\n[image: image/webp]\nfile body',
      isError: false,
    });

    const second = await callMcpTool(server, 'inspect', { selector: '#missing' });
    expect(second).toEqual({
      text: 'selector not found',
      isError: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('re-initializes once and retries when a cached session expires', async () => {
    fetchMock
      // initial initialize + notification + call
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }, { sessionId: 'old-s' }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        jsonResponse({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'ok' }] } }),
      )
      // next call fails with expired session (404)
      .mockResolvedValueOnce(new Response('Session expired', { status: 404 }))
      // automatic re-initialize + notification + retry
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 3, result: {} }, { sessionId: 'new-s' }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        jsonResponse({ jsonrpc: '2.0', id: 4, result: { content: [{ type: 'text', text: 'recovered' }] } }),
      );

    const server = { url: 'http://localhost:3000/mcp' };
    await callMcpTool(server, 'ping', {});
    const retried = await callMcpTool(server, 'ping', {});
    expect(retried).toEqual({ text: 'recovered', isError: false });
  });
  it('never resends a call after a failure that may come after the tool ran', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }, { sessionId: 's1' }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response('boom', { status: 500 }));

    const server = { url: 'http://localhost:3001/mcp' };
    await expect(callMcpTool(server, 'click', {})).rejects.toThrow('MCP HTTP 500');
    // initialize, initialized, one tools/call: no second call.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry an expired session once the call was stopped', async () => {
    const controller = new AbortController();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }, { sessionId: 's1' }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockImplementationOnce(async () => {
        controller.abort();
        return new Response('Session expired', { status: 404 });
      });

    const server = { url: 'http://localhost:3002/mcp' };
    await expect(callMcpTool(server, 'click', {}, controller.signal)).rejects.toThrow('MCP HTTP 404');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
