import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { isActiveRun, runMatchesProject, runStatusLabel } from '../src/utils/scriptRuns.js';

const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
const tick = () => new Promise(resolve => setImmediate(resolve));
const all = tree => Array.isArray(tree) ? tree.flatMap(all) : tree && typeof tree === 'object' ? [tree, ...all(tree.props?.children)] : [];
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

function fixture(saved = null) {
  const storage = new Map(saved ? [['terminal_page_state', JSON.stringify(saved)]] : []);
  const window = { localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) } };
  function load(file, imports = {}, globals = {}) {
    const module = { exports: {} };
    const code = transformSync(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), { format: 'cjs', loader: file.endsWith('.jsx') ? 'jsx' : 'js', jsx: 'automatic' }).code;
    vm.runInNewContext(code, { module, exports: module.exports, window, console, crypto: { randomUUID: () => 'unique-id' }, ...globals,
      require: name => imports[name] ?? require(name),
    });
    return module.exports;
  }
  const sessions = load('src/utils/terminalPageState.js');
  const panel = load('src/store/useTerminalPanelStore.js', { '@/utils/terminalPageState': sessions });
  return { storage, window, load, sessions, panel };
}

function controller(env, invoke, options = {}, dialog = async () => null, flushProjectData = async () => {}) {
  const notices = [];
  const api = env.load('src/hooks/useTerminalSessions.js', {
    react: {
      useSyncExternalStore: (_, read) => read(), useRef: value => ({ current: value }),
      useState: initial => { let value = initial; return [value, next => { value = typeof next === 'function' ? next(value) : next; }]; },
    },
    '@tauri-apps/api/core': { invoke, isTauri: () => true },
    '@tauri-apps/api/path': { homeDir: async () => '/home/user' },
    '@tauri-apps/plugin-dialog': { open: dialog },
    '@/store/dataSync': { flushProjectData },
    '@/hooks/use-toast': { useToast: () => ({ toast: notice => notices.push(notice) }) },
    '@/utils/terminalPageState': env.sessions,
  }).default(options);
  return { api, notices };
}

function monitor(env, ping = async () => true, delayListen) {
  let timer, now = 100_000;
  const events = {}, scriptState = { runs: [], loading: false, error: null, pending: {} };
  const document = { hidden: false };
  Object.assign(env.window, {
    setInterval: callback => { timer = callback; return 1; },
    clearInterval: () => { timer = null; },
    addEventListener: (name, fn) => { events[name] = fn; },
    removeEventListener: name => { delete events[name]; },
  });
  const { retainVisibleLog, startTerminalCleanup } = env.load('src/store/terminalCleanup.js', {
    '@tauri-apps/api/core': { invoke: async (command, args) => {
      assert.equal(command, 'ping_terminal_session');
      return ping(args.sessionId);
    } },
    '@tauri-apps/api/event': { listen: async (name, fn) => {
      if (delayListen) await delayListen;
      events[name] = fn;
      return () => { delete events[name]; };
    } },
    '@/utils/scriptRuns': { isActiveRun },
    '@/utils/terminalPageState': env.sessions,
    './useScriptRunStore': { useScriptRunStore: { getState: () => scriptState } },
    './useTerminalPanelStore': env.panel,
  }, { document, Date: { now: () => now } });
  const stop = startTerminalCleanup();
  return {
    events, scriptState, document, stop, retainVisibleLog,
    async advance(ms) { now += ms; timer?.(); await tick(); },
    ids: () => Array.from(env.sessions.readTerminalPageState().terminals, t => t.id),
  };
}

test('page and dock share one snapshot; repeats merge by ID and closing selects a remaining session', () => {
  const env = fixture({ terminals: [
    { id: 1, cwd: '/invalid' }, { id: 'a', cwd: [] }, { id: 'a', cwd: '/中文 项目' }, { id: 'a', cwd: '/duplicate' }, null,
  ], activeTerminalId: 'missing' });
  const { sessions } = env;
  assert.equal(sessions.readTerminalPageState().terminals.length, 1);
  assert.equal(sessions.readTerminalPageState().terminals[0].cwd, '/中文 项目');
  assert.equal(sessions.readTerminalPageState().activeTerminalId, 'a');
  assert.equal(sessions.readTerminalPageState(), sessions.readTerminalPageState());
  let updates = 0;
  const unsubscribe = sessions.subscribeTerminalPageState(() => updates++);
  sessions.upsertTerminalPageSession({ id: 'a', cwd: '/中文 项目', title: '脚本日志' });
  sessions.upsertTerminalPageSession({ id: 'b', cwd: '/other', title: 'Shell' });
  sessions.selectTerminalPageSession('a');
  sessions.removeTerminalPageSession('a');
  assert.equal(sessions.readTerminalPageState().activeTerminalId, 'b');
  assert.equal(updates, 4);
  assert.equal(JSON.parse(env.storage.get('terminal_page_state')).terminals.length, 1);
  unsubscribe();
  sessions.removeTerminalPageSession('b');
  assert.equal(env.storage.has('terminal_page_state'), false);
  assert.equal(sessions.readTerminalPageState().activeTerminalId, null);
});

test('hiding and reopening retains the exact sessions, selected ID and saved height', () => {
  const { panel, sessions, storage } = fixture();
  panel.openProjectTerminal({ id: 'script-1', cwd: '/project', title: 'dev' });
  const state = sessions.readTerminalPageState();
  panel.useTerminalPanelStore.getState().setHeight(360);
  panel.useTerminalPanelStore.getState().hide();
  assert.equal(panel.useTerminalPanelStore.getState().visible, false);
  assert.equal(sessions.readTerminalPageState(), state);
  panel.useTerminalPanelStore.getState().show();
  assert.equal(sessions.readTerminalPageState(), state);
  assert.equal(storage.get('project-terminal-height'), '360');
  assert.equal(panel.clampTerminalHeight(5000, 600), 460);
  assert.equal(panel.clampTerminalHeight(10, 600), 160);
  assert.equal(panel.clampTerminalHeight(300, 260), 120);
  assert.equal(panel.clampTerminalHeight(NaN, 600), 300);
});

test('new shell uses selected project directory and is only published after one native creation completes', async () => {
  const env = fixture(), creation = deferred(), calls = [];
  const { api } = controller(env, async (command, args) => { calls.push({ command, args }); return creation.promise; }, { cwd: '/项目 with spaces', title: '项目' });
  const first = api.addTerminal();
  await api.addTerminal();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'create_terminal_session');
  assert.equal(calls[0].args.config.cwd, '/项目 with spaces');
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 0);
  creation.resolve(); await first;
  const terminal = env.sessions.readTerminalPageState().terminals[0];
  assert.equal(terminal.existingSession, true);
  assert.equal(terminal.title, '项目 · 终端');
});

test('project and directory picker shells wait for the latest environment preferences', async () => {
  for (const chooseDirectory of [false, true]) {
    const env = fixture(), saving = deferred(), calls = [];
    const { api } = controller(env, async (command, args) => calls.push(args.config.cwd),
      { cwd: '/project' }, async () => '/picked', () => saving.promise);
    const creating = api.addTerminal(chooseDirectory);
    await tick();
    assert.deepEqual(calls, []);
    assert.equal(env.sessions.readTerminalPageState().terminals.length, 0);
    saving.resolve();
    await creating;
    assert.deepEqual(calls, [chooseDirectory ? '/picked' : '/project']);
  }
});

test('a preference write error preserves the existing shell and a later retry can succeed', async () => {
  const env = fixture(), calls = [];
  env.sessions.upsertTerminalPageSession({ id: 'old', cwd: '/old' });
  const previous = env.sessions.readTerminalPageState();
  let fail = true;
  const { api, notices } = controller(env, async command => calls.push(command), { cwd: '/project' },
    undefined, async () => { if (fail) throw new Error('storage offline'); });
  await api.addTerminal();
  assert.deepEqual(calls, []);
  assert.equal(env.sessions.readTerminalPageState(), previous);
  assert.equal(notices[0].title, '项目设置尚未保存');
  assert.match(notices[0].description, /storage offline/);
  fail = false;
  await api.addTerminal();
  assert.deepEqual(calls, ['create_terminal_session']);
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 2);
});

test('cancelled directory selection and a home shell skip project settings', async () => {
  const env = fixture(), calls = [];
  let writes = 0;
  const { api } = controller(env, async (command, args) => calls.push(args.config.cwd),
    {}, async () => null, async () => { writes++; });
  await api.addTerminal(true);
  await api.addTerminal();
  assert.equal(writes, 0);
  assert.deepEqual(calls, ['/home/user']);
});

test('cancelled directory selection and failed native creation do not leave phantom tabs', async () => {
  const env = fixture(); let calls = 0;
  const { api, notices } = controller(env, async () => { calls++; throw new Error('目录不存在'); });
  await api.addTerminal(true);
  assert.equal(calls, 0);
  await api.addTerminal();
  assert.equal(calls, 1);
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 0);
  assert.equal(notices[0].title, '新建终端失败');
});

test('failed or unconfirmed close retains the tab; a retry only removes it after the backend reports stopped', async () => {
  const env = fixture();
  env.sessions.upsertTerminalPageSession({ id: 'script-1', cwd: '/project' });
  let fail = true, alive = true;
  const { api, notices } = controller(env, async command => {
    if (command === 'close_terminal_session' && fail) throw new Error('停止失败');
    return command === 'ping_terminal_session' ? alive : undefined;
  });
  await api.closeTerminal('script-1');
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 1);
  fail = false;
  await api.closeTerminal('script-1');
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 1);
  assert.equal(notices.length, 2);
  alive = false;
  await api.closeTerminal('script-1');
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 0);
});

test('finishing a manual close cannot dismiss the same log reopened from history', async () => {
  const env = fixture(), stop = deferred();
  const tab = { id: 'script-1', cwd: '/project' };
  env.panel.openProjectTerminal(tab);
  const { api } = controller(env, command => command === 'close_terminal_session' ? stop.promise : false);
  const closing = api.closeTerminal(tab.id);
  env.panel.openProjectTerminal({ ...tab, viewLog: true });
  stop.resolve();
  await closing;
  assert.equal(env.sessions.readTerminalPageState().terminals[0].viewLog, true);
});

test('duplicate close clicks share one request while the app-level listener handles shell exit', async () => {
  const env = fixture(), stop = deferred(); let calls = 0;
  env.sessions.upsertTerminalPageSession({ id: 'terminal-1', cwd: '/project' });
  const watcher = monitor(env);
  const { api } = controller(env, async command => {
    if (command === 'close_terminal_session') { calls++; return stop.promise; }
    return false;
  });
  await tick();
  const first = api.closeTerminal('terminal-1');
  await api.closeTerminal('terminal-1');
  assert.equal(calls, 1);
  watcher.events['terminal-closed']({ payload: { sessionId: 'terminal-1' } });
  assert.equal(env.sessions.readTerminalPageState().terminals.length, 0);
  stop.resolve(); await first;
  watcher.stop();
});

test('hidden and unmounted views drop expired shells but retain quiet live shells and IPC errors', async t => {
  const env = fixture();
  for (const id of ['quiet', 'lost', 'unknown']) {
    env.panel.openProjectTerminal({ id, cwd: '/project' });
  }
  env.panel.useTerminalPanelStore.getState().hide();
  const watcher = monitor(env, async id => {
    if (id === 'unknown') throw new Error('IPC offline');
    return id === 'quiet';
  });
  t.after(watcher.stop);
  watcher.document.hidden = true;
  await tick();
  assert.deepEqual(watcher.ids(), ['quiet', 'unknown']);
  await watcher.advance(24 * 3600_000);
  assert.deepEqual(watcher.ids(), ['quiet', 'unknown']);
  watcher.events['terminal-closed']({ payload: { sessionId: 'quiet' } });
  assert.deepEqual(watcher.ids(), ['unknown']);
});

test('only ended script tabs age out; errors, restarts and unsynced state are protected', async t => {
  const env = fixture();
  const watcher = monitor(env);
  t.after(watcher.stop);
  const { scriptState } = watcher;
  for (const status of ['succeeded', 'stopped', 'failed', 'running', 'stopping', 'unknown']) {
    const id = 'script-' + status;
    env.panel.openProjectTerminal({ id, cwd: '/project' });
    scriptState.runs.push({ id, status, endedAt: 100_000 });
  }
  const stopped = scriptState.runs[1];
  stopped.restartPending = true;
  watcher.events['terminal-closed']({ payload: { sessionId: 'script-succeeded' } });
  await watcher.advance(14_999);
  assert.equal(watcher.ids().length, 6);
  await watcher.advance(1);
  assert.deepEqual(watcher.ids(), ['script-stopped', 'script-failed', 'script-running', 'script-stopping', 'script-unknown']);
  stopped.restartPending = false;
  scriptState.pending[stopped.id] = 'restart';
  await watcher.advance(44_999);
  assert.equal(watcher.ids().length, 5);
  scriptState.pending = {};
  scriptState.error = '断开连接';
  await watcher.advance(1000);
  assert.equal(watcher.ids().length, 5);
  scriptState.error = null;
  scriptState.loading = true;
  await watcher.advance(1000);
  assert.equal(watcher.ids().length, 5);
  scriptState.loading = false;
  await watcher.advance(1);
  assert.deepEqual(watcher.ids(), ['script-running', 'script-stopping', 'script-unknown']);
});

test('history can be reopened and retained while being read; cleanup never removes run logs', async t => {
  const env = fixture();
  const watcher = monitor(env);
  t.after(watcher.stop);
  const run = { id: 'script-archive', status: 'failed', endedAt: 100_000 };
  watcher.scriptState.runs.push(run);
  const terminal = { id: run.id, cwd: '/project' };
  env.panel.openProjectTerminal(terminal);
  await watcher.advance(60_000);
  assert.deepEqual(watcher.ids(), []);
  assert.equal(env.panel.useTerminalPanelStore.getState().visible, false);
  assert.deepEqual(watcher.scriptState.runs, [run]);
  env.panel.openProjectTerminal({ ...terminal, viewLog: true });
  const [log] = env.sessions.readTerminalPageState().terminals;
  const release = watcher.retainVisibleLog(log);
  await watcher.advance(5_000);
  await watcher.advance(120_000);
  assert.deepEqual(watcher.ids(), [run.id]);
  release();
  await watcher.advance(5_000);
  assert.deepEqual(watcher.ids(), []);
});

test('missing run IDs require a native negative response; late results cannot evict a new tab or restart', async t => {
  const env = fixture(), ping = deferred();
  const requests = [];
  const watcher = monitor(env, async id => {
    requests.push(id);
    return ping.promise;
  });
  t.after(watcher.stop);
  const current = { id: 'script-reopened', cwd: '/project' };
  for (const id of ['script-expired', current.id, 'script-restarting']) {
    env.sessions.upsertTerminalPageSession({ id, cwd: '/project' });
  }
  await watcher.advance(5_000);
  assert.deepEqual(requests, []);
  await watcher.advance(5_000);
  await watcher.advance(5_000);
  assert.equal(requests.length, 3);
  env.sessions.upsertTerminalPageSession({ ...current, viewLog: true });
  watcher.scriptState.runs.push({ id: 'script-restarting', status: 'running' });
  ping.resolve(false);
  await tick();
  assert.deepEqual(watcher.ids(), [current.id, 'script-restarting']);
});

test('disposing the app monitor cancels a pending ping and a late native subscription', async () => {
  const env = fixture(), ping = deferred(), subscription = deferred();
  env.sessions.upsertTerminalPageSession({ id: 'terminal-quiet', cwd: '/project' });
  const watcher = monitor(env, () => ping.promise, subscription.promise);
  watcher.stop();
  ping.resolve(false);
  subscription.resolve();
  await tick();
  assert.deepEqual(watcher.ids(), ['terminal-quiet']);
  assert.deepEqual(watcher.events, {});
});

function workspace(env, watcher, effects, callbacks = {}) {
  return env.load('src/components/Terminal/TerminalWorkspace.jsx', {
    react: { useRef: value => ({ current: value }), useEffect: effect => effects.push(effect) },
    '@/components/ui/button': { Button: 'button' },
    '@/components/ScriptRuns': { RunControls: 'RunControls' },
    '@/store/terminalCleanup': { retainVisibleLog: watcher.retainVisibleLog },
    '@/store/useScriptRunStore': { useScriptRunStore: () => watcher.scriptState },
    '@/utils/scriptRuns': { isActiveRun, runMatchesProject, runStatusLabel },
    '@/hooks/useTerminalSessions': { __esModule: true, default: () => ({ ...env.sessions.readTerminalPageState(), closing: {}, ...callbacks }) },
    './XtermTerminal': { __esModule: true, default: 'XtermTerminal' },
    './terminal.css': {},
  }).default;
}

test('切换项目后终端仍标识原项目和脚本，隐藏面板不会关闭会话', t => {
  const env = fixture(), watcher = monitor(env);
  t.after(watcher.stop);
  const run = { id: 'script-dev', project: { name: 'app', path: '/app', sourcePath: '/alias' },
    command: { name: 'dev', script: 'vite' }, status: 'running' };
  watcher.scriptState.runs = [run];
  env.panel.openProjectTerminal({ id: run.id, cwd: '/app', title: 'app-dev' });
  const events = [];
  const Workspace = workspace(env, watcher, [], { closeTerminal: id => events.push(id) });
  const render = cwd => all(Workspace({ cwd, onHide: () => events.push('hide') }));
  const tab = nodes => nodes.find(node => node.props['aria-pressed']);
  assert.equal(all(tab(render('/alias'))).some(node => node.props.children === 'app'), false);
  const other = render('/other');
  assert.ok(all(tab(other)).some(node => node.props.children === 'app'));
  assert.equal(tab(other).props['aria-label'], 'app · dev · 运行中');
  assert.equal(other.find(node => node.type === 'RunControls').props.run, run);
  other.find(node => node.props['aria-label'] === '隐藏终端面板').props.onClick();
  assert.deepEqual(events, ['hide']);
  const close = other.find(node => node.props['aria-label'] === '关闭当前终端');
  assert.match(close.props.title, /结束进程/);
  close.props.onClick();
  assert.deepEqual(events, ['hide', run.id]);
  watcher.scriptState.runs = [{ ...run, status: 'failed', exitCode: 1 }];
  const failed = render('/other');
  assert.equal(tab(failed).props['aria-label'], 'app · dev · 执行失败');
  assert.equal(failed.find(node => node.props['aria-label'] === '关闭当前终端').props.title, '关闭日志');
});

test('switching from the dock to the page retains a viewed log, hiding the dock releases it', async t => {
  const env = fixture(), watcher = monitor(env);
  t.after(watcher.stop);
  const run = { id: 'script-build', status: 'succeeded', endedAt: 1,
    project: { name: 'project', path: '/project' }, command: { name: 'build' } };
  watcher.scriptState.runs = [run];
  env.panel.openProjectTerminal({ id: 'terminal-1', cwd: '/project', title: 'Shell' });
  env.panel.openProjectTerminal({ id: run.id, cwd: '/project', title: 'build', viewLog: true });
  const effects = [];
  const Workspace = workspace(env, watcher, effects);
  const render = options => {
    const views = all(Workspace(options)).filter(node => node.type === 'XtermTerminal');
    assert.deepEqual(views.map(view => view.props.active), [false, options.visible !== false]);
    assert.ok(views.every(view => view.props.compact === !!options.onHide));
    const cleanup = effects.splice(0).map(effect => effect());
    return () => cleanup.forEach(fn => fn?.());
  };
  const dock = render({ onHide() {} });
  await watcher.advance(5000);
  await watcher.advance(20000);
  assert.deepEqual(watcher.ids(), ['terminal-1', run.id]);
  dock();
  const page = render({});
  await watcher.advance(20000);
  assert.deepEqual(watcher.ids(), ['terminal-1', run.id]);
  page();
  const hidden = render({ onHide() {}, visible: false });
  await watcher.advance(5000);
  assert.deepEqual(watcher.ids(), ['terminal-1']);
  hidden();
});

test('dock drag and keyboard resizing respect bounds; hidden panel keeps its terminal workspace mounted', () => {
  const env = fixture();
  env.panel.openProjectTerminal({ id: 'script-1', cwd: '/project', title: 'dev' });
  const effects = [], assigned = [];
  let hookIndex = 0;
  const initial = [true, 600, null];
  const Dock = env.load('src/components/Terminal/ProjectTerminalDock.jsx', {
    react: {
      useRef: value => ({ current: value }),
      useState: () => { const index = hookIndex++; return [initial[index], value => assigned.push({ index, value })]; },
      useEffect: effect => effects.push(effect), useLayoutEffect: () => {},
    },
    'lucide-react': { ChevronUp: 'ChevronUp', Terminal: 'Terminal' },
    '@/hooks/useTerminalSessions': { useTerminalSessionState: env.sessions.readTerminalPageState },
    '@/store/useTerminalPanelStore': { ...env.panel, useTerminalPanelStore: () => env.panel.useTerminalPanelStore.getState() },
    './TerminalWorkspace': { __esModule: true, default: 'TerminalWorkspace' },
  }).default;
  const actions = { type: 'runs', props: {} };
  const nodes = all(Dock({ project: { path: '/project', name: '项目' }, actions }));
  assert.ok(nodes.includes(actions));
  const separator = nodes.find(node => node.props.role === 'separator');
  const target = { focus() {}, setPointerCapture() {}, hasPointerCapture: () => true, releasePointerCapture() {} };
  separator.props.onPointerDown({ button: 0, pointerId: 1, clientY: 450, currentTarget: target, preventDefault() {} });
  separator.props.onPointerMove({ pointerId: 1, clientY: 350 });
  assert.equal(assigned.at(-1).value, 400);
  separator.props.onPointerUp({ pointerId: 1, clientY: 350, currentTarget: target });
  assert.equal(env.panel.useTerminalPanelStore.getState().height, 400);
  separator.props.onKeyDown({ key: 'End', preventDefault() {} });
  assert.equal(env.panel.useTerminalPanelStore.getState().height, 460);
  separator.props.onDoubleClick();
  assert.equal(env.panel.useTerminalPanelStore.getState().height, 300);
  nodes.find(node => node.props['aria-expanded'] === true).props.onClick();
  hookIndex = 0;
  const hiddenNodes = all(Dock({ project: { path: '/project', name: '项目' }, actions }));
  assert.ok(hiddenNodes.includes(actions));
  assert.equal(hiddenNodes.find(node => node.props.id === 'project-terminal-panel').props.hidden, true);
  assert.equal(hiddenNodes.find(node => node.type === 'TerminalWorkspace').props.visible, false);
});
