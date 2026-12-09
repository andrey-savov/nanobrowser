// `save_skill`: saves a reusable Markdown skill into the user's configured Skills folder.
import { SKILL_CONTENT_MAX } from '@src/store/skills';
import type { SaveSkillInput } from '@src/store/skills';
import type { AgentTool } from './tools';

export const SAVE_SKILL_TOOL: AgentTool = {
  name: 'save_skill',
  source: 'agent',
  group: 'files',
  description:
    "Save a reusable Markdown skill to the user's configured Skills folder (Settings → Memory). The skill is saved with YAML frontmatter and immediately available for future tasks.",
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Short, clear name for the skill (e.g. "Triage issues")' },
      description: {
        type: 'string',
        description: 'Optional one-line summary of when to use this skill',
      },
      content: {
        type: 'string',
        description: `Markdown instructions for the skill (at most ${SKILL_CONTENT_MAX} characters)`,
      },
      filename: {
        type: 'string',
        description: 'Optional plain file name (e.g. "triage-issues.md"); derived from name if omitted',
      },
    },
    required: ['name', 'content'],
    additionalProperties: false,
  },
};

export type SaveSkillParseResult = { ok: true; input: SaveSkillInput } | { ok: false; reason: string };

/** Validates a `save_skill` tool call before writing to the Skills folder. */
export function parseSaveSkillArgs(args: Record<string, unknown>): SaveSkillParseResult {
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  if (!name) return { ok: false, reason: 'name must be a non-empty string.' };
  if (name.length > 120) return { ok: false, reason: 'name must be at most 120 characters.' };

  const content = typeof args.content === 'string' ? args.content.trim() : '';
  if (!content) return { ok: false, reason: 'content must be a non-empty string.' };
  if (content.length > SKILL_CONTENT_MAX) {
    return { ok: false, reason: `content must be at most ${SKILL_CONTENT_MAX} characters.` };
  }

  let description: string | undefined;
  if (args.description !== undefined) {
    if (typeof args.description !== 'string') return { ok: false, reason: 'description must be a string.' };
    const trimmed = args.description.trim();
    if (trimmed.length > 300) return { ok: false, reason: 'description must be at most 300 characters.' };
    if (trimmed) description = trimmed;
  }

  let filename: string | undefined;
  if (args.filename !== undefined) {
    if (typeof args.filename !== 'string') return { ok: false, reason: 'filename must be a string.' };
    const trimmed = args.filename.trim();
    if (trimmed) {
      // eslint-disable-next-line no-control-regex
      if (/[/\\:*?"<>|\u0000-\u001f]/.test(trimmed) || trimmed.startsWith('.') || trimmed.includes('..')) {
        return { ok: false, reason: 'filename must be a plain file name without folders or path traversal.' };
      }
      if (trimmed.length > 120) return { ok: false, reason: 'filename must be at most 120 characters.' };
      filename = trimmed;
    }
  }

  return {
    ok: true,
    input: {
      name,
      content,
      ...(description ? { description } : {}),
      ...(filename ? { filename } : {}),
    },
  };
}
