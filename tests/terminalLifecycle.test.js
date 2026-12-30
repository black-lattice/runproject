import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function load(file, imports, globals) {
  const module = { exports: {} };
  const code = transformSync(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), { loader: file.endsWith('.jsx') ? 'jsx' : 'js', format: 'cjs', jsx: 'automatic' }).code;
  vm.runInNewContext(code, { module, exports: module.exports, console: { log() {}, warn() {}, error() {} }, ...globals, require: name => imports[name] ?? require(name) });
  return module.exports;
}

function terminalHarness({
  id = 'terminal-1', alive = true, resizeFailure = false, delayedListen = false,
  buffer, imports = {}, compact = false, fontSize = 14,
} = {}) {
  const effects = [], listeners = {}, calls = [], output = [], pendingListen = deferred();
  let send, options, disposed = 0;
  let fit = 0;
  let historyUnavailable = false;
  class FakeTerminal {
    constructor(config) { options = config; this.cols = 80; this.rows = 24; }
    loadAddon() {} open() {} write(text) { output.push(text); }
    onData(handler) { send = handler; return { dispose() { send = null; } }; } dispose() { disposed++; }
  }
  const module = load('src/components/Terminal/XtermTerminal.jsx', {
    react: {
      useEffect: effect => effects.push(effect), useRef: value => ({ current: value }),
      useState: () => [historyUnavailable, value => { historyUnavailable = value; }],
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    xterm: { Terminal: FakeTerminal }, '@xterm/addon-fit': { FitAddon: class { fit() { fit++; } } },
    '@tauri-apps/api/core': { invoke: async (command, args) => {
      calls.push({ command, args });
      if (command === 'resize_terminal' && (!alive || resizeFailure)) throw new Error('无法调整终端大小');
      if (command === 'ping_terminal_session') return alive;
      if (command === 'get_terminal_buffer') return buffer ?? Buffer.from('历史日志\r\n').toString('base64');
    } },
    '@tauri-apps/api/event': { emit() {}, listen: async (name, handler) => {
      if (delayedListen) await pendingListen.promise;
      listeners[name] = handler;
      return () => delete listeners[name];
    } },
    '@/store/useAppStore': { useAppStore: { getState: () => ({ runningCommands: {} }) } },
    '@/components/AppTheme': { useAppAppearance: () => ({ isDark: true, fontSize }) },
    '@/hooks/use-toast': { toast() {} },
    './useTerminalViewport': { __esModule: true, default: () => () => { fit++; return true; }, terminalTheme: () => ({}) },
    'xterm/css/xterm.css': {},
    ...imports,
  }, {
    atob, btoa, TextDecoder, TextEncoder, Uint8Array, navigator: { platform: 'MacIntel' },
    requestAnimationFrame: callback => { queueMicrotask(callback); return 1; },
  });
  const render = () => module.default({ sessionId: id, cwd: '/项目', existingSession: true, compact });
  render().props.children.find(child => child?.props?.ref).props.ref.current = {};
  const cleanup = effects.map(effect => effect());
  return {
    calls, output, listeners, options, pendingListen, render,
    cleanup: () => cleanup.forEach(fn => fn?.()), send: data => send?.(data),
    disposed: () => disposed, fit: () => fit,
  };
}

test('both terminal layouts start at the preferred size, with compact logs one pixel smaller', t => {
  for (const compact of [false, true]) {
    const env = terminalHarness({ fontSize: 17, compact });
    t.after(env.cleanup);
    assert.equal(env.options.fontSize, compact ? 16 : 17);
  }
});

test('Cmd + left click opens terminal web links in the default browser', async t => {
  // Run xterm with its real buffer and addons, without mounting a browser DOM.
  const self = {};
  vm.runInNewContext(readFileSync(require.resolve('xterm'), 'utf8'), { self, setTimeout, clearTimeout });
  let terminal, provider;
  class HeadlessTerminal extends self.Terminal {
    open() { terminal = this; }
    registerLinkProvider(value) { provider = value; return super.registerLinkProvider(value); }
  }
  const opened = [];
  const env = terminalHarness({ id: 'script-1', imports: {
    xterm: { Terminal: HeadlessTerminal },
    '@xterm/addon-fit': require('@xterm/addon-fit'),
    '@tauri-apps/plugin-opener': { openUrl: async url => opened.push(url) },
  } });
  t.after(env.cleanup);
  await tick();
  const url = 'http://localhost:5173/app?mode=dev#preview';
  await new Promise(resolve => terminal.write(`服务地址 \x1b[36m${url}\x1b[0m`, resolve));
  assert.ok(provider, 'terminal output must have a web link provider');
  const row = terminal.buffer.active.cursorY + 1;
  const [link] = await new Promise(resolve => provider.provideLinks(row, resolve));
  assert.equal(link.text, url);
  const cmdClick = { button: 0, metaKey: true };
  link.activate({ button: 0 }, link.text);
  link.activate({ button: 0, ctrlKey: true }, link.text);
  link.activate({ button: 2, metaKey: true }, link.text);
  assert.deepEqual(opened, []);
  link.activate(cmdClick, link.text);
  assert.deepEqual(opened, [url]);

  const oscLink = terminal.options.linkHandler;
  oscLink.activate(cmdClick, 'file:///tmp/output');
  oscLink.activate(cmdClick, 'https://example.com/docs');
  assert.deepEqual(opened, [url, 'https://example.com/docs']);
});

test('attaching and remounting a live terminal restores logs without spawning or closing a PTY', async () => {
  for (let i = 0; i < 2; i++) {
    const env = terminalHarness();
    await tick();
    assert.ok(env.output.some(text => text.includes('历史日志')));
    assert.equal(env.calls.filter(call => call.command === 'create_terminal_session').length, 0);
    env.cleanup();
    assert.equal(env.calls.filter(call => call.command === 'close_terminal_session').length, 0);
    assert.equal(Object.keys(env.listeners).length, 0);
    assert.equal(env.disposed(), 1);
  }
});

test('managed snapshots and queued or late events display each byte once, including repeated lines', async t => {
  const history = deferred();
  const env = terminalHarness({ id: 'script-dev', buffer: history.promise });
  t.after(env.cleanup);
  await tick();
  const chunk = (offset, bytes) => ({ offset, data: Buffer.from(bytes).toString('base64') });
  const emit = (offset, bytes) => env.listeners['terminal-output-script-dev']({ payload: chunk(offset, bytes) });
  const base = 2100000; // The log has rolled over. Offsets remain absolute.
  const line = Buffer.from('启动中\r\n');
  emit(base, line);
  emit(base + line.length, line.subarray(0, 2));
  history.resolve(chunk(base, Buffer.concat([line, line.subarray(0, 1)])));
  await tick();
  emit(base, line); // Already included in history, delivered late.
  emit(base + line.length + 2, line.subarray(2));
  emit(base + 2 * line.length, line);
  assert.equal(Buffer.concat(env.output.map(data => Buffer.from(data))).toString(), '启动中\r\n'.repeat(3));
});

test('历史输出读取失败时单独提示，实时日志仍按原文展示', async t => {
  const history = deferred();
  const env = terminalHarness({ id: 'script-dev', buffer: history.promise });
  t.after(env.cleanup);
  await tick();
  env.listeners['terminal-output-script-dev']({ payload: { offset: 0, data: btoa('ready') } });
  history.reject(new Error('missing history'));
  await tick();
  const warning = env.render().props.children.find(child => child?.props?.role === 'status');
  assert.equal(warning.props.children, '历史输出读取失败');
  assert.equal(Buffer.concat(env.output).toString(), 'ready');
});

test('interactive terminals still accept base64 strings and keep identical output', async t => {
  const line = Buffer.from('hello\r\n').toString('base64');
  const env = terminalHarness({ buffer: line });
  t.after(env.cleanup);
  await tick();
  env.listeners['terminal-output-terminal-1']({ payload: line });
  assert.equal(env.output.join(''), 'hello\r\nhello\r\n');
});

test('a resize error keeps a live PTY writable until native exit', async t => {
  const shell = terminalHarness({ resizeFailure: true });
  t.after(shell.cleanup);
  await tick();
  shell.send('pwd\r');
  const writes = () => shell.calls.filter(call => call.command === 'write_to_terminal');
  assert.equal(writes().length, 1);
  assert.equal(atob(writes()[0].args.data), 'pwd\r');
  shell.listeners['terminal-closed-terminal-1']();
  shell.send('ls\r');
  assert.equal(writes().length, 1);
});

test('an ended managed script still loads read-only logs; an expired shell never silently respawns', async () => {
  const script = terminalHarness({ id: 'script-1', alive: false });
  await tick();
  script.send('ls\r');
  assert.ok(script.output.some(text => text.includes('历史日志')));
  assert.equal(script.calls.some(call => call.command === 'write_to_terminal'), false);
  assert.equal(script.calls.some(call => call.command === 'create_terminal_session'), false);
  script.cleanup();
  const shell = terminalHarness({ alive: false });
  await tick();
  assert.equal(shell.calls.some(call => call.command === 'create_terminal_session'), false);
  assert.ok(shell.output.some(text => text.includes('请新建终端')));
  shell.cleanup();
});

test('late event subscriptions are disposed when the user leaves before terminal attachment finishes', async () => {
  const env = terminalHarness({ delayedListen: true });
  await tick();
  env.cleanup();
  env.pendingListen.resolve();
  await tick();
  assert.equal(Object.keys(env.listeners).length, 0);
  assert.equal(env.calls.length, 0);
});

test('ResizeObserver fits a visible terminal to its container, ignores hidden terminals, and cleans up', async () => {
  const effects = [], observers = [], frames = new Map(), calls = [];
  const fontReady = deferred();
  const fontFamily = '"JetBrains Mono Variable", monospace';
  let frameId = 0, fits = 0, focused = 0;
  const container = { clientWidth: 640, clientHeight: 220 };
  const terminal = { cols: 80, rows: 24, options: {}, focus: () => focused++ };
  const terminalRef = { current: terminal };
  const viewport = load('src/components/Terminal/useTerminalViewport.js', {
    react: { useCallback: fn => fn, useRef: value => ({ current: value }), useEffect: effect => effects.push(effect) },
    '@tauri-apps/api/core': { invoke: async (command, args) => calls.push({ command, args }) },
  }, {
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe() {} disconnect() { this.disconnected = true; }
    },
    requestAnimationFrame: callback => { const id = ++frameId; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    getComputedStyle: () => ({
      backgroundColor: 'black', color: 'white',
      getPropertyValue: key => key === '--font-mono' ? fontFamily : '',
    }),
    document: { fonts: { load: font => {
      assert.equal(font, `1em ${fontFamily}`);
      return fontReady.promise;
    } } },
    window: { addEventListener() {}, removeEventListener() {} },
  });
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const fitAddonRef = { current: {
    fit() {
      fits++;
      terminal.cols = Math.floor(container.clientWidth / (terminal.options.fontSize / 2));
      terminal.rows = 12;
    },
  } };
  const containerRef = { current: container };
  let cleanup = [];
  const update = (fontSize, active = true) => {
    cleanup.forEach(fn => fn?.());
    viewport.default({ containerRef, terminalRef, fitAddonRef, sessionId: 'terminal-1', active, isDark: true, fontSize });
    cleanup = effects.splice(0).map(effect => effect());
  };
  update(14);
  flush(); await tick();
  assert.equal(fits, 1); assert.equal(focused, 1);
  assert.equal(calls[0].args.rows, 12);
  container.clientHeight = 0;
  observers[0].callback(); flush();
  assert.equal(calls.length, 1);
  container.clientHeight = 300;
  observers[0].callback(); flush();
  assert.equal(calls.length, 2);
  assert.equal(terminal.options.fontFamily, undefined);
  fontReady.resolve();
  await tick(); flush();
  assert.equal(terminal.options.fontFamily, fontFamily);
  assert.equal(fits, 3);
  assert.equal(calls.length, 3);
  update(16); flush();
  assert.equal(terminal.options.fontSize, 16);
  assert.equal(calls.at(-1).args.cols, 80);
  update(17, false); flush();
  assert.equal(calls.length, 4);
  assert.equal(terminal.options.fontSize, 16);
  update(17); flush();
  assert.equal(terminal.options.fontSize, 17);
  assert.equal(calls.at(-1).args.cols, 75);
  assert.ok(calls.every(call => call.command === 'resize_terminal' && call.args.sessionId === 'terminal-1'));
  cleanup.forEach(fn => fn?.());
  assert.equal(observers[0].disconnected, true);
});

test('interactive PTY deduplicates overlapping history and preserves split UTF-8', async t => {
  const history = deferred();
  const env = terminalHarness({ buffer: history.promise });
  t.after(env.cleanup);
  await tick();
  const all = Buffer.from('中文 🌙\r\n');
  const chunk = (offset, part) => ({ offset, data: part.toString('base64') });
  const emit = (offset, part) => env.listeners['terminal-output-terminal-1']({payload:chunk(offset, part)});
  emit(0, all.subarray(0, 3));
  emit(3, all.subarray(3, 9));
  history.resolve(chunk(0, all.subarray(0, 5)));
  await tick();
  emit(9, all.subarray(9));
  emit(all.length, all);
  assert.equal(Buffer.concat(env.output.map(data=>Buffer.from(data))).toString(), all.toString().repeat(2));
});

test('Kitty and a tray/MCP run of the same script keep their own stop targets and tab selection', async () => {
  const listeners = {};
  const localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const terminals = load('src/utils/terminalPageState.js', {}, { window: { localStorage } });
  const runs = require('zustand').create(() => ({ runs: [] }));
  const { useAppStore } = load('src/store/useAppStore.js', {
    '@tauri-apps/api/core': { isTauri: () => true },
    '@tauri-apps/api/event': { listen: async (name, handler) => { listeners[name] = handler; } },
    '@/store/useScriptRunStore': { useScriptRunStore: runs },
    '@/utils/projectModel': load('src/utils/projectModel.js', {}, {}),
    '@/utils/terminalPageState': terminals,
  }, { localStorage });
  const get = useAppStore.getState;
  await get().initCommandStatusSync();
  const project = { name: 'app', path: '/app' };
  const command = { name: 'dev' };
  const key = '/app::dev';
  const managed = { id: 'script-a', runId: 1, project, command, status: 'running' };
  const start = () => listeners['script-run-started']({ payload: { ...managed, sessionId: managed.id } });
  const refresh = () => runs.setState({ runs: [{ ...managed }] });
  const finish = (sessionId, runId) => listeners['command-finished']({ payload: { sessionId, runId } });
  const launchKitty = () => get().setCommandRunning(key, { id: 'kitty-a', project, command });

  launchKitty();
  start();
  assert.equal(get().runningCommands[key].id, 'kitty-a');
  assert.equal(terminals.readTerminalPageState().activeTerminalId, 'script-a');
  terminals.upsertTerminalPageSession({ id: 'terminal-b', cwd: '/other' });
  const selected = terminals.readTerminalPageState();
  refresh();
  refresh();
  start();
  assert.equal(terminals.readTerminalPageState(), selected);
  finish('script-a', 1);
  runs.setState({ runs: [] });
  assert.equal(get().runningCommands[key].id, 'kitty-a');
  finish('kitty-a');
  assert.equal(get().runningCommands[key], undefined);

  // If the event was missed, the run snapshot must attach the tab only once.
  managed.id = 'script-c';
  managed.runId = 2;
  launchKitty();
  refresh();
  assert.equal(terminals.readTerminalPageState().activeTerminalId, 'script-c');
  terminals.selectTerminalPageSession('terminal-b');
  const resumed = terminals.readTerminalPageState();
  finish('kitty-a');
  refresh();
  assert.equal(get().runningCommands[key].id, 'script-c');
  assert.equal(terminals.readTerminalPageState(), resumed);
  runs.setState({ runs: [] });
  assert.equal(get().runningCommands[key], undefined);
});
