import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { isBranchBusy, useBranchState, withBranchChange } from '../src/store/useBranchState.js';

const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild');

// Exercise the actual JSX handlers against in-memory data, without a WebView or user repo.
function mount(name, imports = {}) {
  const code = transformSync(readFileSync(new URL(
    `../src/components/ProjectDetails/${name}.jsx`, import.meta.url,
  ), 'utf8'), { loader: 'jsx', format: 'cjs', jsx: 'automatic' }).code;
  const hooks = [];
  let slot;
  const modules = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useState(value) {
        const i = slot++;
        if (!(i in hooks)) hooks[i] = value;
        return [hooks[i], (next) => { hooks[i] = next; }];
      },
      useRef: (value) => (hooks[slot++] ??= { current: value }),
      useEffect() {},
      useCallback: (fn) => fn,
    },
    '@/hooks/use-toast': { useToast: () => ({ toast() {} }) },
    '@/store/useBranchState': {
      isBranchBusy, withBranchChange, useBranchState: (select) => select(useBranchState.getState()),
    },
    '@/store/dataSync': { useProjectPreferences: () => ({}), flushProjectData: async () => {} },
    '@/utils/projectModel': { projectPreference: () => ({}) },
    '@/utils/projectRuntime': { resolveProjectRuntime: () => ({}) },
    './ProjectInfoCard': 'info',
    './CommandList': 'commands',
    '@/components/ui/button': { Button: 'button' },
    ...imports,
  };
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, require: (id) => modules[id] || {}, console,
  });
  return (props) => {
    slot = 0;
    return module.exports.default(props);
  };
}

function find(tree, label) {
  if (Array.isArray(tree)) return tree.map((part) => find(part, label)).find(Boolean);
  if (!tree?.props) return;
  const { props } = tree;
  if (tree.type === label || props['aria-label'] === label || props.children === label) return props;
  return find(props.children, label);
}

test('切换分支后扫描最新脚本，刷新完成前阻止重复启动，不会抢走新选择的项目', async () => {
  const project = { name: 'app', path: '/repo/app', commands: [{ name: 'dev', script: 'old' }] };
  const other = { name: 'other', path: '/repo/other' };
  const state = {
    selectedProject: project,
    workspaces: [{ path: '/repo', projects: [project, other] }],
    normalizeProject: (p) => p, normalizeWorkspace: (w) => w,
    setGitBranchesCache() {}, clearGitBranchesCache() {},
    setWorkspaces: (next) => { state.workspaces = next; },
    setSelectedProject: (next) => { state.selectedProject = next; },
  };
  const calls = [];
  let finish;
  const invoke = async (name, args) => {
    calls.push(name);
    assert.equal(args.projectPath, project.path);
    if (name === 'list_branches') return [{ name: 'next', is_current: true }];
    if (name === 'scan_project') {
      assert.equal(args.workspacePath, '/repo');
      return new Promise((resolve) => { finish = resolve; });
    }
  };
  const render = mount('ProjectDetails', {
    '@/store/useAppStore': { useAppStore: Object.assign(() => state, { getState: () => state }) },
    '@tauri-apps/api/core': { isTauri: () => true, invoke },
  });
  const change = find(render({ project }), 'info').onSwitchBranch;
  const pending = change('next');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(isBranchBusy(project.path), true);
  assert.equal(find(render({ project }), 'commands').runningDisabled, true);
  assert.equal(isBranchBusy(other.path), false);
  await change('next');
  state.selectedProject = other;
  finish({ ...project, commands: [{ name: 'dev', script: 'new' }] });
  await pending;
  assert.equal(state.workspaces[0].projects[0].commands[0].script, 'new');
  assert.equal(state.selectedProject, other);
  assert.equal(isBranchBusy(project.path), false);
  assert.equal(calls.filter((name) => name === 'switch_branch').length, 1);
  assert.ok(calls.includes('list_branches'));
});

test('工作树删除需要预览与确认，检测到忽略项时必须额外确认，可直接取消', async () => {
  const tree = { path: '/repo/linked', branch: 'dev' };
  const preview = { ...tree, ignored: ['local-data/'], head: 'abc' };
  const calls = [];
  const view = mount('GitWorktreeDialog');
  const render = () => view({
    isOpen: true, loading: false, branches: [], availableEditors: [],
    worktrees: [tree, { path: '/repo', is_main: true }, { path: '/current', is_current: true }],
    onPreviewWorktree: async () => preview,
    onRemoveWorktree: async (...args) => calls.push(args),
  });
  await find(render(), '删除 Worktree').onClick();
  assert.deepEqual(calls, []);
  assert.equal(find(render(), '确认删除').disabled, true);
  find(render(), '取消').onClick();
  assert.deepEqual(calls, []);
  await find(render(), '删除 Worktree').onClick();
  find(render(), 'input').onChange({ target: { checked: true } });
  assert.equal(find(render(), '确认删除').disabled, false);
  await find(render(), '确认删除').onClick();
  assert.deepEqual(calls, [[preview, true]]);
});

test('分支切换失败保留旧脚本，切换成功但扫描失败时清除失效脚本，两次均解除忙状态', async () => {
  const project = { name: 'app', path: '/repo/app', commands: [{ name: 'dev', script: 'old' }] };
  const state = {
    workspaces: [{ path: '/repo', projects: [project] }],
    setGitBranchesCache() {}, clearGitBranchesCache() {},
    setWorkspaces: (next) => { state.workspaces = next; },
  };
  let rejectSwitch = true;
  const render = mount('ProjectDetails', {
    '@/store/useAppStore': { useAppStore: Object.assign(() => state, { getState: () => state }) },
    '@tauri-apps/api/core': {
      isTauri: () => true,
      invoke: async (name) => {
        if (name === 'switch_branch' && rejectSwitch) throw new Error('missing branch');
        if (name === 'scan_project') throw new Error('missing project');
        if (name === 'list_branches') return [];
      },
    },
  });
  const change = find(render({ project }), 'info').onSwitchBranch;
  await change('missing');
  assert.equal(state.workspaces[0].projects[0].commands[0].script, 'old');
  assert.equal(isBranchBusy(project.path), false);
  rejectSwitch = false;
  await change('next');
  assert.equal(state.workspaces[0].projects[0].commands.length, 0);
  assert.match(state.workspaces[0].projects[0].metadataError, /刷新/);
  assert.equal(isBranchBusy(project.path), false);
});
