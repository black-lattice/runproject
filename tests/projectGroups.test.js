import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byPrimaryTag,
  filterWorkspaces,
  matchWords,
} from '../src/components/ProjectDetails/projectGroups.js';

test('search combines script name, body and secondary tags across case and whitespace', () => {
  const matches = matchWords('  DeV  VITE  调试 ');
  assert.equal(matches('dev', 'pnpm vite', '前端', '调试'), true);
  assert.equal(matches('dev', 'pnpm vite', '前端'), false);
  assert.equal(matchWords('   ')('anything'), true);
});

test('groups retain source order, use only the first tag and put untagged items last', () => {
  const list = ['build', 'dev', 'preview', 'dev:mobile', 'check'];
  const tags = { dev: ['apps', 'preview'], 'dev:mobile': ['apps'], preview: ['preview'] };
  assert.deepEqual(
    byPrimaryTag(list, (name) => tags[name] || []),
    [
      ['apps', ['dev', 'dev:mobile']],
      ['preview', ['preview']],
      ['未分类', ['build', 'check']],
    ],
  );
});

test('filtering by project or workspace tags retains the original workspace action target', () => {
  const app = { name: 'App', path: '/folder/app', packageName: '@scope/mobile' };
  const lib = { name: 'Lib', path: '/folder/lib' };
  const spaces = [
    { name: 'Empty', path: '/empty' },
    { name: 'Apps', path: '/folder', projects: [app, lib] },
  ];
  const filtered = filterWorkspaces(
    spaces,
    '内部 监管 MOBILE',
    { '/folder': ['内部'] },
    { '/folder/app': ['监管'] },
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].index, 1);
  assert.equal(filtered[0].workspace, spaces[1]);
  assert.deepEqual(filtered[0].projects, [app]);
  assert.deepEqual(spaces[1].projects, [app, lib]);
  assert.equal(filterWorkspaces(spaces, '').length, 2);
  assert.equal(filterWorkspaces(spaces, 'empty')[0].index, 0);
});

test('duplicate project paths only appear once within the same workspace', () => {
  const spaces = [
    {
      name: 'Work',
      path: '/work',
      projects: [
        { path: '/work/app', name: 'Original' },
        { path: '/work/app', name: 'Updated' },
      ],
    },
  ];
  const [{ projects }] = filterWorkspaces(spaces, '');
  assert.deepEqual(projects, [{ path: '/work/app', name: 'Updated' }]);
});
