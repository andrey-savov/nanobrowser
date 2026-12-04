import { describe, expect, it } from 'vitest';
import { APICallError } from 'ai';
import { createModel } from '../providers';
import { refusesCachePoint, streamTurn, withBedrockCachePoints } from '../stream';
import type { ModelMessage } from 'ai';

describe('Bedrock prompt caching', () => {
  it('withBedrockCachePoints marks the system message and penultimate history message', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'second' },
      { role: 'user', content: 'third' },
    ];
    const prepared = withBedrockCachePoints('Be helpful.', messages);
    expect(prepared.system).toEqual({
      role: 'system',
      content: 'Be helpful.',
      providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
    });
    expect(prepared.messages).toHaveLength(3);
    expect(prepared.messages[0].providerOptions).toBeUndefined();
    expect(prepared.messages[1].providerOptions).toEqual({ bedrock: { cachePoint: { type: 'default' } } });
    expect(prepared.messages[2].providerOptions).toBeUndefined();
  });

  it('withBedrockCachePoints only marks system when there is a single message', () => {
    const messages: ModelMessage[] = [{ role: 'user', content: 'hello' }];
    const prepared = withBedrockCachePoints('Be helpful.', messages);
    expect(prepared.system).toEqual({
      role: 'system',
      content: 'Be helpful.',
      providerOptions: { bedrock: { cachePoint: { type: 'default' } } },
    });
    expect(prepared.messages).toHaveLength(1);
    expect(prepared.messages[0].providerOptions).toBeUndefined();
  });

  it('refusesCachePoint matches 400/422 cachePoint errors and ignores others', () => {
    expect(refusesCachePoint(400, 'ValidationException: cachePoint is not supported by this model')).toBe(true);
    expect(refusesCachePoint(422, 'Prompt caching is not enabled for this model')).toBe(true);
    expect(refusesCachePoint(500, 'cachePoint error')).toBe(false);
    expect(refusesCachePoint(400, 'invalid maxTokens')).toBe(false);
  });

  it('sends cachePoint blocks on the wire for Bedrock and falls back if refused', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ message: 'ValidationException: cachePoint is not supported' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      // Second attempt without cachePoint: return an empty 400 unrelated error just to inspect the wire body
      return new Response(JSON.stringify({ message: 'stop here' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    };

    const chat = createModel(
      {
        kind: 'bedrock',
        modelName: 'us.anthropic.claude-sonnet-4-20250514-v1:0',
        apiKey: 'bedrock-api-key-test',
        baseUrl: 'us-east-1',
      },
      { fetch: mockFetch },
    );

    const result = await streamTurn({
      chat,
      system: 'System instructions',
      messages: [
        { role: 'user', content: 'turn 1' },
        { role: 'assistant', content: 'reply 1' },
        { role: 'user', content: 'turn 2' },
      ],
      retry: { attempts: 1, baseMs: 0, maxMs: 0 },
    });

    expect(result.error?.message).toBe('stop here');
    expect(bodies).toHaveLength(2);
    // First wire request includes cachePoint in system and in the penultimate message
    const firstSystem = bodies[0].system as Array<Record<string, unknown>>;
    expect(firstSystem).toEqual([{ text: 'System instructions' }, { cachePoint: { type: 'default' } }]);
    const firstMsgs = bodies[0].messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    expect(firstMsgs[1].content).toContainEqual({ cachePoint: { type: 'default' } });

    // Fallback request omits cachePoint completely
    const secondSystem = bodies[1].system as Array<Record<string, unknown>>;
    expect(secondSystem).toEqual([{ text: 'System instructions' }]);
    const secondMsgs = bodies[1].messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    expect(secondMsgs[1].content).not.toContainEqual({ cachePoint: { type: 'default' } });
    expect(APICallError).toBeDefined();
  });
});
