import { describe, expect, it } from 'vitest';
import { mcpToolName } from '@src/store/mcp';
import { type AgentTool, devtoolsLayerTools, kindOf, toolsForRun } from '../tools';
import { REQUEST_DEVTOOLS_REASON_MAX, requestDevtoolsReason } from '../request-devtools';

describe('toolsForRun: built-in DevTools & external MCP tools', () => {
  it('omits eval and devtools by default or when devtools is false', () => {
    const defaultNames = toolsForRun({ vision: false }).map(t => t.name);
    expect(defaultNames).not.toContain('eval');
    expect(defaultNames).not.toContain('devtools');

    const disabledNames = toolsForRun({ vision: false, devtools: false }).map(t => t.name);
    expect(disabledNames).not.toContain('eval');
    expect(disabledNames).not.toContain('devtools');
  });

  it('exposes eval and devtools as acting layer tools when devtools is true', () => {
    const tools = toolsForRun({ vision: false, devtools: true });
    const evalTool = tools.find(t => t.name === 'eval');
    const devtoolsTool = tools.find(t => t.name === 'devtools');

    expect(evalTool).toBeDefined();
    expect(evalTool?.source).toBe('layer');
    expect(evalTool?.group).toBe('acting');

    expect(devtoolsTool).toBeDefined();
    expect(devtoolsTool?.source).toBe('layer');
    expect(devtoolsTool?.group).toBe('acting');
  });

  it('includes namespaced external MCP agent tools alongside built-in tools', () => {
    const mcpTool: AgentTool = {
      name: mcpToolName('Chrome DevTools', 'take_snapshot'),
      source: 'agent',
      group: 'working',
      description: '[MCP: Chrome DevTools] Take a DOM snapshot',
      parameters: { type: 'object', properties: {} },
    };

    const tools = toolsForRun({ vision: false, devtools: false, agentTools: [mcpTool] });
    const found = tools.find(t => t.name === 'mcp__Chrome_DevTools__take_snapshot');

    expect(found).toBeDefined();
    expect(found?.source).toBe('agent');
    expect(found?.group).toBe('working');
    expect(kindOf(mcpTool.name, {})).toBe('mutate');
  });
});

describe('request_devtools', () => {
  it('is offered only when asked for and DevTools is not already allowed', () => {
    expect(toolsForRun({ vision: false }).map(t => t.name)).not.toContain('request_devtools');
    const offered = toolsForRun({ vision: false, offerDevtoolsRequest: true }).map(t => t.name);
    expect(offered).toContain('request_devtools');
    expect(offered).not.toContain('eval');
    const allowed = toolsForRun({ vision: false, devtools: true, offerDevtoolsRequest: true }).map(t => t.name);
    expect(allowed).not.toContain('request_devtools');
    expect(allowed).toContain('eval');
  });

  it('runs serially as a state call, and devtoolsLayerTools gives exactly eval and devtools', () => {
    expect(kindOf('request_devtools', {})).toBe('state');
    expect(devtoolsLayerTools().map(t => t.name)).toEqual(['eval', 'devtools']);
    expect(devtoolsLayerTools().every(t => t.source === 'layer')).toBe(true);
  });

  it('trims and caps the reason the card shows', () => {
    expect(requestDevtoolsReason({ reason: '  read a canvas  ' })).toBe('read a canvas');
    expect(requestDevtoolsReason({ reason: 'x'.repeat(1000) })).toHaveLength(REQUEST_DEVTOOLS_REASON_MAX);
    expect(requestDevtoolsReason({})).toBe('');
  });
});
