// `request_devtools`: the agent asks the user to allow page script (`eval`) and raw DevTools commands (`devtools`) for
// the rest of the conversation. The user answers on a card; the agent cannot turn them on by itself. After Allow there
// is no further card for either tool in this conversation.
import type { AgentTool } from './tools';

export const REQUEST_DEVTOOLS_TOOL: AgentTool = {
  name: 'request_devtools',
  source: 'agent',
  group: 'working',
  description:
    'Ask the user to allow the `eval` (run JavaScript in the page) and `devtools` (raw Chrome DevTools Protocol command) tools for the rest of this conversation. Call it only when the task truly needs page script or a CDP command that the other tools cannot do, and say why in `reason`. The user may decline; if they do, do not ask again in this run.',
  parameters: {
    type: 'object',
    properties: {
      reason: {
        type: 'string',
        description: 'One or two sentences, shown to the user, on what you need page script or DevTools for',
      },
    },
    required: ['reason'],
    additionalProperties: false,
  },
};

/** The most characters of the agent's reason the card shows. */
export const REQUEST_DEVTOOLS_REASON_MAX = 400;

/** The reason from a `request_devtools` call, trimmed and cut to what the card shows. */
export function requestDevtoolsReason(args: Record<string, unknown>): string {
  const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
  return reason.slice(0, REQUEST_DEVTOOLS_REASON_MAX);
}
