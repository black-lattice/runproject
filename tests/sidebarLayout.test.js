import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
const code = transformSync(readFileSync(new URL('../src/components/SidebarLayout.jsx', import.meta.url), 'utf8'), {
  loader: 'jsx', format: 'cjs', jsx: 'automatic',
}).code;
const widthKey = 'runproject-sidebar-width';

function mount(saved) {
  const storage = new Map(saved ? [[widthKey, saved]] : []);
  const sidebar = { open: true, compact: false };
  const events = {};
  const window = {
    innerWidth: 1300,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    addEventListener: (name, fn) => { events[name] = fn; },
  };
  const hooks = [];
  let index;
  const imports = {
    '../hooks/useSidebar': { useSidebar: () => sidebar },
    react: {
      useState(initial) {
        const slot = index++;
        if (!(slot in hooks)) hooks[slot] = typeof initial === 'function' ? initial() : initial;
        return [hooks[slot], value => { hooks[slot] = value; }];
      },
      useEffect: effect => effect(),
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(code, { module, window, require: name => imports[name] ?? require(name) });
  function handle() {
    index = 0;
    const tree = module.exports.default({});
    return tree.props.children.find(node => node?.props?.role === 'separator')?.props;
  }
  return {
    handle, sidebar,
    width: () => handle()['aria-valuenow'],
    saved: () => storage.get(widthKey),
    resize(width) { window.innerWidth = width; events.resize(); },
    key(key) { handle().onKeyDown({ key, preventDefault() {} }); },
    pointer(type, clientX, pointerId = 1) {
      handle()[type]({ button: 0, clientX, pointerId, currentTarget: { setPointerCapture() {} } });
    },
  };
}

test('侧栏拖动时只预览，忽略其他指针，松手后保存最终宽度', () => {
  const app = mount();
  assert.equal(app.width(), 224);
  app.pointer('onPointerDown', 222);
  app.pointer('onPointerMove', 300);
  app.pointer('onPointerUp', 350, 2);
  assert.equal(app.width(), 302);
  assert.equal(app.saved(), undefined);
  app.pointer('onPointerUp', 310);
  assert.equal(app.saved(), '312');
  assert.equal(mount(app.saved()).width(), 312);
});

test('拖动受上下限约束，取消或丢失指针时恢复原宽度', () => {
  const app = mount('300');
  for (const cancel of ['onPointerCancel', 'onLostPointerCapture']) {
    app.pointer('onPointerDown', 300);
    app.pointer('onPointerMove', 20);
    assert.equal(app.width(), 180);
    app.pointer('onPointerMove', 900);
    assert.equal(app.width(), 420);
    app.pointer(cancel);
    assert.equal(app.width(), 300);
    assert.equal(app.saved(), '300');
  }
});

test('键盘可微调和跳到边界，双击清除选择并恢复自适应宽度', () => {
  const app = mount();
  for (const [key, width] of [['Home', 180], ['ArrowRight', 188], ['End', 420], ['ArrowLeft', 412]]) {
    app.key(key);
    assert.equal(app.width(), width);
    assert.equal(app.saved(), String(width));
  }
  app.handle().onDoubleClick();
  assert.equal(app.saved(), undefined);
  assert.equal(app.width(), 224);
  app.resize(800);
  assert.equal(app.width(), 186);
});

test('缩窄窗口只临时限制宽度，抽屉或收起时隐藏分隔器', () => {
  const app = mount('400');
  assert.equal(app.width(), 400);
  app.resize(720);
  assert.equal(app.handle()['aria-valuemax'], 260);
  assert.equal(app.width(), 260);
  app.pointer('onPointerDown', 260);
  app.pointer('onPointerMove', 200);
  app.resize(650);
  app.sidebar.compact = true;
  assert.equal(app.handle(), undefined);
  app.resize(1300);
  app.sidebar.compact = false;
  assert.equal(app.width(), 400);
  assert.equal(app.saved(), '400');
  app.sidebar.open = false;
  assert.equal(app.handle(), undefined);
});
