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

test('a # token searches the tags only, ordinary terms still match text', () => {
  assert.equal(matchWords('dev #开发')('dev', 'echo #开发', ['发布']), false);
  assert.equal(matchWords('dev #开发')('dev', 'vite', ['开发调试']), true);
  const workspace = { name: '测试', path: '/a', projects: [
    { path: '/a/dev', name: 'dev' }, { path: '/a/#开发', name: 'dev' },
  ] };
  const results = filterWorkspaces([workspace], 'dev #团队 #开发', { '/a': ['团队'] }, { '/a/dev': ['开发'] });
  assert.deepEqual(results[0].projects.map(p => p.path), ['/a/dev']);
});

test('quick search distinguishes equal script names and paths, and combines all tag levels', async () => {
  const { paletteItems } = await import('../src/components/ProjectDetails/projectGroups.js');
  const workspace = (name) => ({
    name, path: '/' + name,
    projects: [{ path: '/' + name + '/app', name: 'app', commands: [{ name: 'dev', script: 'vite' }] }],
  });
  const spaces = [workspace('one'), workspace('two'), workspace('one')];
  const commands = paletteItems(spaces, 'dev');
  assert.equal(commands.length, 2);
  assert.equal(new Set(commands.map(c => c.location)).size, 2);
  assert.match(commands[0].location, /one.*app/);
  const found = paletteItems(spaces, '#团队 app #前端 #调试 vite',
    { '/two': ['团队'] }, { '/two/app': ['前端'] }, { '/two/app::dev': ['调试'] });
  assert.deepEqual(found.map(c => c.id), ['command:/two/app:dev']);
  assert.deepEqual(paletteItems(spaces, '#dev'), []);
});
