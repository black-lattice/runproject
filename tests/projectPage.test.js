import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
const code = transformSync(readFileSync(new URL('../src/pages/project/index.jsx', import.meta.url), 'utf8'), {
  loader: 'jsx', format: 'cjs', jsx: 'automatic',
}).code;
function mount() {
  const state = {
    workspaces: [{ path: '/one' }], runningCommands: {},
    normalizeWorkspace: w => w, setWorkspaces: list => { state.workspaces = list; },
    setIsLoading() {}, terminalType: 'kitty', useKittenRemote: true,
    setCommandRunning(key, payload) { state.runningCommands[key] = payload; },
    clearRunningCommandBySessionId(id) {
      for (const [key, run] of Object.entries(state.runningCommands)) {
        if (run.id === id) delete state.runningCommands[key];
      }
    },
  };
  const calls = [], events = [], scans = new Map(), module = { exports: {} };
  let keydown;
  const imports = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useEffect: fn => fn(), useCallback: fn => fn, useState: value => [value, () => {}] },
    '@/store/useAppStore': { useAppStore: Object.assign(() => state, { getState: () => state }) },
    '@/hooks/use-toast': { useToast: () => ({ toast() {} }) },
    '@tauri-apps/plugin-dialog': { open: async () => state.path },
    '@tauri-apps/api/core': { isTauri: () => true, invoke: async (action, args) => {
      events.push(action);
      calls.push({ action, args });
      if (state.failure === action) throw new Error('offline');
      if (action === 'add_workspace') return new Promise(resolve => scans.set(args.path, resolve));
    } },
    '@/store/dataSync': { flushProjectData: async () => {} },
    '@/store/useBranchState': { isBranchBusy: () => false },
  };
  vm.runInNewContext(code, {
    module, exports: module.exports, require: name => imports[name] || {}, console,
    crypto: { randomUUID },
    document: { addEventListener: (_, fn) => { keydown = fn; } },
    confirm: async () => false, localStorage: { removeItem: k => events.push(k) }, setTimeout() {},
  });
  const tree = module.exports.default();
  const sidebar = tree.props.children[0].props.children[0].props;
  const main = tree.props.children[0].props.children[1].props.children[0].props;
  return { state, events, calls, keydown, main, async add(path) {
    state.path = path;
    const result = sidebar.onAddWorkspace();
    await Promise.resolve();
    await new Promise(resolve => setImmediate(resolve));
    return async () => { scans.get(path)({ path }); await result; };
  }};
}

test('缓存快捷键不会删除工作区或触发重载', () => {
  const app = mount();
  for (const key of ['metaKey','ctrlKey'])
    app.keydown({ [key]:true, shiftKey:true, key:'C', preventDefault() {} });
  assert.deepEqual(app.events, []);
});

test('并发导入返回时按最新工作区去重，保留同步修改和删除', async () => {
  const app = mount();
  const first = await app.add('/large');
  const second = await app.add('/small');
  await second();
  app.state.workspaces = [...app.state.workspaces.slice(1), { path:'/remote' }];
  await first();
  assert.deepEqual(Array.from(app.state.workspaces,w=>w.path), ['/small','/remote','/large']);
  const pending = await app.add('/new');
  app.state.workspaces.push({ path:'/new', name:'remote' });
  await pending();
  assert.equal(app.state.workspaces.filter(w=>w.path==='/new').length, 1);
  assert.equal(app.state.workspaces.at(-1).name,'remote');
});


test('Kitty 同项目多脚本和跨目录同名项目独立停止，失败后仍能重试', async () => {
  const { state, calls, main } = mount();
  const left = { name: 'app', path: '/left/app' };
  const right = { name: 'app', path: '/right/app' };
  const dev = { name: 'dev', script: 'vite' };
  const build = { name: 'build', script: 'vite build' };
  await Promise.all([main.onExecuteCommand(left, dev), main.onExecuteCommand(left, build),
    main.onExecuteCommand(right, dev), main.onExecuteCommand(left, dev)]);
  assert.equal(calls.length, 3);
  const ids = calls.map(c => c.args.commandId);
  assert.equal(new Set(ids).size, 3);
  assert.ok(calls.every(c => c.action === 'execute_command_with_kitten'));
  assert.deepEqual(calls.map(c => c.args.expectedScript), ['vite', 'vite build', 'vite']);
  const live = () => Object.values(state.runningCommands).map(r => r.id);
  state.failure = 'terminate_command';
  await main.onStopCommand(left, build);
  assert.deepEqual(live(), ids);
  state.failure = null;
  await main.onStopCommand(left, build);
  assert.equal(calls.at(-1).args.commandId, ids[1]);
  assert.deepEqual(live(), [ids[0], ids[2]]);
  state.failure = 'execute_command_with_kitten';
  await main.onExecuteCommand(left, build);
  assert.deepEqual(live(), [ids[0], ids[2]]);
});
