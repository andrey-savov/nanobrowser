import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ScriptedModel, resolveProfile } from '@src/llm';
import type { ToolCallRequest } from '@src/llm';
import { activeBranch, appendEntry, createConversation } from '@src/store/conversations';
import { closeDb } from '@src/store/db';
import { SKILL_CONTENT_MAX } from '@src/store/skills';
import { AgentLoop } from '../loop';
import { agentSystemPrompt } from '../prompt';
import { SAVE_SKILL_TOOL, parseSaveSkillArgs } from '../save-skill';
import { kindOf, toolsForRun } from '../tools';
import { FakeHost, FakeLayer } from '../testing/fake-layer';

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('SAVE_SKILL_TOOL', () => {
  it('defines the agent tool metadata and JSON schema', () => {
    expect(SAVE_SKILL_TOOL.name).toBe('save_skill');
    expect(SAVE_SKILL_TOOL.source).toBe('agent');
    expect(SAVE_SKILL_TOOL.group).toBe('files');
    const params = SAVE_SKILL_TOOL.parameters as {
      type: string;
      properties: Record<string, unknown>;
      required: string[];
      additionalProperties: boolean;
    };
    expect(params.type).toBe('object');
    expect(Object.keys(params.properties)).toEqual(['name', 'description', 'content', 'filename']);
    expect(params.required).toEqual(['name', 'content']);
    expect(params.additionalProperties).toBe(false);
  });

  it('is registered in toolsForRun, classified as mutate, and described in the system prompt', () => {
    const tools = toolsForRun({ vision: false });
    expect(tools.some(t => t.name === 'save_skill')).toBe(true);
    expect(kindOf('save_skill', {})).toBe('mutate');

    const prompt = agentSystemPrompt({ tools: tools.map(t => t.name) });
    expect(prompt).toContain('save_skill');
  });
});

describe('parseSaveSkillArgs', () => {
  it('accepts valid required and optional fields', () => {
    expect(parseSaveSkillArgs({ name: ' Triage ', content: ' Check labels. ' })).toEqual({
      ok: true,
      input: { name: 'Triage', content: 'Check labels.' },
    });
    expect(
      parseSaveSkillArgs({
        name: 'Deploy',
        description: 'Run before deploying',
        content: 'Run tests first.',
        filename: 'deploy.md',
      }),
    ).toEqual({
      ok: true,
      input: {
        name: 'Deploy',
        description: 'Run before deploying',
        content: 'Run tests first.',
        filename: 'deploy.md',
      },
    });
  });

  it('rejects missing, empty, or oversized fields and unsafe filenames', () => {
    expect(parseSaveSkillArgs({ name: '', content: 'Body' }).ok).toBe(false);
    expect(parseSaveSkillArgs({ name: 'Skill', content: '   ' }).ok).toBe(false);
    expect(parseSaveSkillArgs({ name: 'a'.repeat(121), content: 'Body' }).ok).toBe(false);
    expect(parseSaveSkillArgs({ name: 'Skill', content: 'x'.repeat(SKILL_CONTENT_MAX + 1) }).ok).toBe(false);
    expect(parseSaveSkillArgs({ name: 'Skill', content: 'Body', description: 123 }).ok).toBe(false);
    expect(parseSaveSkillArgs({ name: 'Skill', content: 'Body', description: 'd'.repeat(301) }).ok).toBe(false);
    for (const filename of ['../evil.md', 'a/b.md', 'C:\\x.md', '.hidden.md', 'foo..bar.md']) {
      expect(parseSaveSkillArgs({ name: 'Skill', content: 'Body', filename }).ok).toBe(false);
    }
  });
});

describe('save_skill execution through AgentLoop', () => {
  it('dispatches save_skill to options.agentTool and records the tool result', async () => {
    const c = await createConversation({ mode: 'ask' });
    await appendEntry(c.id, {
      type: 'message',
      message: { role: 'user', parts: [{ type: 'text', text: 'Save this workflow as a skill.' }] },
    });

    const scripted = new ScriptedModel([
      {
        toolCalls: [
          {
            id: 's1',
            name: 'save_skill',
            input: { name: 'Triage', description: 'Triage issues', content: 'Check labels.' },
          },
        ],
      },
      {
        toolCalls: [{ id: 'd1', name: 'done', input: { outcome: 'success', summary: 'Saved the Triage skill.' } }],
      },
    ]);

    const agentTool = vi.fn(async (_call: ToolCallRequest) => ({
      text: 'save_skill · saved «Triage» to «triage.md» in «Skills».',
      isError: false,
    }));

    const loop = new AgentLoop({
      conversationId: c.id,
      runId: 'r1',
      model: {
        ref: { providerId: 'p', model: 'm' },
        chat: scripted.chat(),
        profile: resolveProfile({ kind: 'openai-compatible', modelName: 'm' }),
        reasoning: 'none',
      },
      system: 'sys',
      tools: toolsForRun({ vision: false }),
      layer: new FakeLayer(),
      host: new FakeHost(),
      signal: new AbortController().signal,
      emit: () => undefined,
      turnCap: 10,
      agentTool,
    });

    const end = await loop.run();
    expect(end).toMatchObject({ status: 'done', outcome: 'success', summary: 'Saved the Triage skill.' });
    expect(agentTool).toHaveBeenCalledTimes(1);
    expect(agentTool.mock.calls[0]?.[0]).toMatchObject({
      toolCallId: 's1',
      toolName: 'save_skill',
      input: { name: 'Triage', description: 'Triage issues', content: 'Check labels.' },
    });

    const branch = await activeBranch(c.id);
    const toolResults = branch
      .filter(e => e.type === 'message' && e.message.role === 'tool')
      .flatMap(e => (e.type === 'message' ? e.message.parts : []))
      .filter(p => p.type === 'tool-result');
    expect(toolResults.find(r => r.toolCallId === 's1')?.text).toBe(
      'save_skill · saved «Triage» to «triage.md» in «Skills».',
    );
  });
});
