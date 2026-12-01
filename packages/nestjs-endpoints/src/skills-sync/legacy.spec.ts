import fs from 'node:fs';
import path from 'node:path';
import { legacyFile, tempFolderPerTest, writeFiles } from '../../test/skills';
import { RETIRED_SKILLS, SKILLS } from './layout';
import { legacySkillAt, readLegacyFile } from './legacy';

const root = tempFolderPerTest('ne-skills-legacy-');
const at = (file: string) => path.join(root(), file);

/** `text` with a line of someone's own added to its end. */
const edited = (text: string) => `${text}One line of my own.\n`;

describe('readLegacyFile', () => {
  test.each(['rules', ...SKILLS, ...RETIRED_SKILLS] as const)(
    'tells an unedited %s file from an edited one',
    (kind) => {
      writeFiles(root(), { unedited: legacyFile(kind), edited: edited(legacyFile(kind)) });
      expect(readLegacyFile(at('unedited'), kind)).toBe('unedited');
      expect(readLegacyFile(at('edited'), kind)).toBe('edited');
    },
  );

  test.each(['rules', ...SKILLS, ...RETIRED_SKILLS] as const)(
    'reads a %s file checked out with CRLF line endings as the LF one 3.2.0 wrote',
    (kind) => {
      const crlf = (text: string) => text.replaceAll('\n', '\r\n');
      writeFiles(root(), {
        unedited: crlf(legacyFile(kind)),
        edited: crlf(edited(legacyFile(kind))),
      });
      expect(readLegacyFile(at('unedited'), kind)).toBe('unedited');
      expect(readLegacyFile(at('edited'), kind)).toBe('edited');
    },
  );

  test('finds no banner in a file of its own, or one of the other kind', () => {
    writeFiles(root(), {
      own: '---\nname: nestjs-endpoints\n---\n\nMine.\n',
      refactor: legacyFile('nestjs-endpoints-refactor'),
    });
    expect(readLegacyFile(at('own'), 'nestjs-endpoints')).toBeUndefined();
    expect(readLegacyFile(at('own'), 'rules')).toBeUndefined();
    expect(readLegacyFile(at('refactor'), 'nestjs-endpoints')).toBeUndefined();
    expect(readLegacyFile(at('missing'), 'rules')).toBeUndefined();
  });
});

describe('legacySkillAt', () => {
  test('replaces a folder holding the SKILL.md 3.2.0 wrote, alone and unedited', () => {
    writeFiles(root(), { 'x/SKILL.md': legacyFile('nestjs-endpoints') });
    expect(legacySkillAt(at('x'), 'nestjs-endpoints')).toEqual({
      replace: 'the copy nestjs-endpoints 3.2.0 wrote',
    });
  });

  test('leaves one edited since, or with files of its own beside it', () => {
    writeFiles(root(), {
      'edited/SKILL.md': edited(legacyFile('nestjs-endpoints')),
      'added/SKILL.md': legacyFile('nestjs-endpoints'),
      'added/notes.md': 'mine\n',
    });
    expect(legacySkillAt(at('edited'), 'nestjs-endpoints')).toEqual({
      leave: 'its SKILL.md was edited since nestjs-endpoints 3.2.0 wrote it',
    });
    expect(legacySkillAt(at('added'), 'nestjs-endpoints')).toEqual({
      leave: 'it holds files besides the SKILL.md nestjs-endpoints 3.2.0 wrote',
    });
  });

  test('knows nothing of a folder 3.2.0 did not write', () => {
    writeFiles(root(), { 'own/SKILL.md': '---\nname: nestjs-endpoints\n---\n' });
    fs.mkdirSync(at('empty'));
    expect(legacySkillAt(at('own'), 'nestjs-endpoints')).toBeUndefined();
    expect(legacySkillAt(at('empty'), 'nestjs-endpoints')).toBeUndefined();
  });
});
