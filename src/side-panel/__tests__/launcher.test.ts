import { describe, expect, it } from 'vitest';
import type { SavedShortcut } from '@src/store/shortcuts';
import type { SkillEntry } from '@src/store/skills';
import { launcherItems, skillSlashName } from '../Composer';

const shortcut = (name: string, pinned = false, description = ''): SavedShortcut => ({
  id: name,
  name,
  description,
  text: `text of ${name}`,
  pinned,
  updatedAt: '',
});

const skill = (name: string, description = '', id = `${name.toLowerCase().replace(/\s+/g, '-')}.md`): SkillEntry => ({
  id,
  name,
  description,
  content: `body of ${name}`,
  relativePath: id,
  updatedAt: '',
});

const names = (query: string, list: SavedShortcut[], skills: SkillEntry[] = []) =>
  launcherItems(query, list, skills).map(i =>
    i.kind === 'shortcut' ? i.shortcut.name : i.kind === 'skill' ? `skill:${skillSlashName(i.skill)}` : `/${i.command}`,
  );

describe('skillSlashName', () => {
  it('slugifies skill names and falls back to id without .md when name has no ASCII alphanumerics', () => {
    expect(skillSlashName(skill('GitHub Triage'))).toBe('github-triage');
    expect(skillSlashName(skill('  Deploy_v2! '))).toBe('deploy-v2');
    expect(skillSlashName(skill('技能', '', 'custom/triage.md'))).toBe('custom-triage');
  });
});

describe('the / launcher', () => {
  const list = [shortcut('alpha'), shortcut('news-digest', true), shortcut('compare', false, 'Compare prices')];
  const skills = [
    skill('GitHub Triage', 'Triage open issues'),
    skill('Deploy App', 'Run checks before release', 'deploy/SKILL.md'),
  ];

  it('lists pinned shortcuts, the others, loaded skills, then /new and /compact', () => {
    expect(names('', list, skills)).toEqual([
      'news-digest',
      'alpha',
      'compare',
      'skill:github-triage',
      'skill:deploy-app',
      '/new',
      '/compact',
    ]);
  });

  it('filters shortcuts and skills by name, slug, and description, and commands by prefix', () => {
    expect(names('pri', list, skills)).toEqual(['compare']);
    expect(names('comp', list, skills)).toEqual(['compare', '/compact']);
    expect(names('ne', list, skills)).toEqual(['news-digest', '/new']);
    expect(names('github-triage', list, skills)).toEqual(['skill:github-triage']);
    expect(names('issues', list, skills)).toEqual(['skill:github-triage']);
    expect(names('deploy', list, skills)).toEqual(['skill:deploy-app']);
    expect(names('zzz', list, skills)).toEqual([]);
  });
});
