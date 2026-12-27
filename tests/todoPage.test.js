import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import * as todoInput from "../src/utils/trayTodoInput.js";
import * as taskModel from "../src/utils/taskModel.js";
import * as workspace from "../src/utils/todoWorkspace.js";
import * as todoTools from "../src/utils/trayTodos.js";
import { saveTaskList } from "../src/utils/taskOrganization.js";
import { appendTaskActivity } from "../src/utils/taskExtras.js";
import {
  renameTodo,
  todoItems,
  toggleTrayTodo,
} from "../src/utils/trayTodos.js";

test("待办平铺各清单，保留历史完成项和多行原文，跳过已删除和已放弃项", () => {
  const tasks = [
    { id: 1, list: "工作", title: "旧任务", status: "done", completedAt: 1 },
    { id: 2, list: "工作", title: "已删除", deleted: true },
    { id: 3, list: "个人", title: "已放弃", status: "abandoned" },
    { id: 4, title: "第一行\n第二行", lists: ["个人", "工作"], tags: ["标签"] },
  ];
  assert.deepEqual(todoItems(tasks), [tasks[3], tasks[0]]);
});

test("未完成项保留原顺序，已完成项按完成时间倒序，兼容旧记录", () => {
  const tasks = [
    { id: "unknown", done: true },
    { id: "first" },
    { id: "older", done: true, completedAt: "2026-09-22T12:00:00Z" },
    { id: "second" },
    {
      id: "recent",
      status: "done",
      activity: [{ message: "状态改为已完成", at: "2026-09-23T09:00:00Z" }],
    },
  ];
  assert.deepEqual(
    todoItems(tasks).map((item) => item.id),
    ["first", "second", "recent", "older", "unknown"],
  );
});

test("连续勾选时最新完成的紧跟未完成项，取消再勾选后重新排到已完成首位", () => {
  let tasks = ["a", "b", "c", "pending"].map((id) => ({ id }));
  const order = () => todoItems(tasks).map((item) => item.id);
  for (const id of ["a", "b", "c"]) tasks = toggleTrayTodo(tasks, id, 100);
  tasks = JSON.parse(JSON.stringify(tasks));
  assert.deepEqual(order(), ["pending", "c", "b", "a"]);
  tasks = toggleTrayTodo(tasks, "a", 200);
  assert.deepEqual(order(), ["a", "pending", "c", "b"]);
  tasks = toggleTrayTodo(tasks, "a", 300);
  assert.deepEqual(order(), ["pending", "a", "c", "b"]);
});

test("勾选只调整显示顺序，取消后恢复原顺序并保留旧任务属性", () => {
  const old = {
    id: 1,
    list: "工作",
    title: "复查",
    detail: "记录",
    subtasks: ["子项"],
    done: false,
    status: "pending",
  };
  const tasks = [old, { id: 2, title: "整理" }];
  const checked = toggleTrayTodo(tasks, 1, 100);
  assert.deepEqual(todoItems(checked), [
    tasks[1],
    { ...old, status: "done", done: true, completedAt: 100 },
  ]);
  assert.deepEqual(toggleTrayTodo(checked, 1), tasks);
});

test("未到期的循环后继不会立刻出现在已划掉的待办旁边", () => {
  const now = new Date(2026, 8, 23, 12).getTime();
  const tomorrow = new Date(2026, 8, 24).getTime();
  const tasks = [
    { id: "next", repeat: "每天", date: "2026-09-24" },
    {
      id: "first",
      repeat: "每天",
      done: true,
      completedAt: now,
      recurrenceNextId: "next",
    },
    { id: "plain", date: "2026-09-24" },
  ];
  assert.deepEqual(todoItems(tasks, now), [tasks[2], tasks[1]]);
  assert.deepEqual(todoItems(tasks, tomorrow), [tasks[0], tasks[2], tasks[1]]);
});

test("只隐藏原样的旧版引导，不删除原记录或隐藏用户修改", () => {
  const sample = {
    id: 1,
    title: "创建你的第一个任务",
    list: "👋欢迎",
    detail:
      "在任务列表上方输入标题，按回车创建。可以输入“明天下午3点开会”，自动识别日期与时间。",
    deleted: false,
  };
  const tasks = [sample, { ...sample, id: "other" }];
  assert.deepEqual(todoItems(tasks), [tasks[1]]);
  assert.equal(tasks.length, 2);
  for (const patch of [
    { title: "工作" },
    { detail: "新笔记" },
    { done: true },
    { subtasks: ["新建子项"] },
  ]) {
    const changed = { ...sample, ...patch };
    assert.deepEqual(todoItems([changed]), [changed]);
  }
});

const now = new Date(2026, 8, 23, 12).getTime();
const today = "2026-09-23";
const { todoDraft, todoWorkspace, saveTodoDraft, undoTodoToggle } = workspace;

test("首次打开优先显示实际记录，旧版普通待办和托盘创建的待办不需要迁移", () => {
  const old = { id: 1, title: "旧待办", list: "工作" };
  const fromTray = todoInput.createTrayTodo("托盘新增");
  const completed = { id: 2, title: "完成", done: true };
  const data = todoWorkspace([old, fromTray, completed], [], now);
  assert.equal(data.initial, "all");
  assert.deepEqual(data.groups.all, [old, fromTray]);
  assert.deepEqual(data.groups.inbox, [old, fromTray]);
  assert.deepEqual(data.groups.done, [completed]);
  assert.equal(todoWorkspace([], [], now).initial, "today");
  assert.equal(todoWorkspace([completed], [], now).initial, "done");
});

test("今天包含逾期、白天和今晚，稍后保留未来安排，本地跨日后自动归组", () => {
  const old = { id: 1, date: "2026-09-01" };
  const night = { id: 2, date: today, time: "19:30" };
  const next = { id: 3, date: "2026-09-24" };
  const day = { id: 4, date: today };
  const tasks = [old, night, next, day];
  const data = todoWorkspace(tasks, [], now);
  assert.equal(data.initial, "today");
  assert.equal(data.todayCount, 3);
  assert.deepEqual(data.groups.today, [old, day]);
  assert.deepEqual(data.groups.night, [night]);
  assert.deepEqual(data.groups.later, [next]);
  assert.deepEqual(data.groups.all, tasks);
  const tomorrow = todoWorkspace(tasks, [], new Date(2026, 8, 24).getTime());
  assert.deepEqual(tomorrow.groups.today, tasks);
});

test("新建清单、保存安排与备注，跨清单始终只保存一条记录", () => {
  const data = saveTaskList({ tasks: [], lists: [] }, null, "开发");
  const draft = todoDraft(null, today, "night", "开发");
  const saved = saveTodoDraft(
    data,
    { ...draft, title: "  第一行\n第二行  ", detail: "  保留缩进" },
    today,
  );
  const [item] = saved.tasks;
  assert.equal(item.title, "第一行\n第二行");
  assert.equal(item.detail, "  保留缩进");
  assert.equal(item.date, today);
  const first = todoWorkspace(saved.tasks, saved.lists, now);
  assert.deepEqual(first.groups.night, [item]);
  assert.deepEqual(first.folders.get("开发").items, [item]);
  const deferred = saveTodoDraft(
    saved,
    { ...todoDraft(item, today, "night"), plan: "later" },
    today,
  );
  const second = todoWorkspace(deferred.tasks, deferred.lists, now);
  assert.deepEqual(second.groups.later, deferred.tasks);
  assert.deepEqual(second.groups.inbox, []);
  assert.equal(deferred.tasks.length, 1);
  assert.throws(
    () =>
      saveTodoDraft(
        { tasks: [], lists: [] },
        { ...draft, title: "待办" },
        today,
      ),
    /清单/,
  );
});

test("只改标题保留多清单、旧版精确时间、提醒、重复规则以及托盘刚写入的完成状态", () => {
  const item = {
    id: 7,
    title: "原文",
    detail: "初始",
    list: "开发",
    lists: ["开发", "工作"],
    sections: { 工作: "计划" },
    repeat: "每天",
    date: today,
    time: "20:00",
    reminder: today + "T19:40",
    subtasks: ["保留"],
    recurrenceNextId: "next",
  };
  const draft = todoDraft(item, today, "night");
  const updated = {
    ...item,
    done: true,
    completedAt: now,
    detail: "其他窗口修改了备注",
  };
  const data = { tasks: [updated], lists: [["开发"], ["工作"], ["个人"]] };
  const renamed = saveTodoDraft(
    data,
    { ...draft, title: "改名" },
    "2026-09-24",
  );
  assert.deepEqual(renamed.tasks, [{ ...updated, title: "改名" }]);
  const moved = saveTodoDraft(data, { ...draft, list: "个人" }, today);
  assert.deepEqual(taskModel.taskLists(moved.tasks[0]), ["个人", "工作"]);
  assert.deepEqual(moved.tasks[0].sections, item.sections);
  assert.throws(
    () => saveTodoDraft(data, { ...draft, detail: "冲突" }, today),
    /别处修改/,
  );
  assert.throws(
    () =>
      saveTodoDraft({ ...data, tasks: [] }, { ...draft, title: "编辑" }, today),
    /删除/,
  );
});

test("撤销完成只恢复原状态，保留同步后的内容，跳过已再次勾选或删除的记录", () => {
  const before = { id: "a", title: "原文", status: "in-progress", done: false };
  const [after] = toggleTrayTodo([before], before.id, now);
  const current = { ...after, title: "新标题", recurrenceNextId: "保留" };
  assert.deepEqual(undoTodoToggle([current], before, after), [
    { ...before, title: "新标题", recurrenceNextId: "保留" },
  ]);
  const newer = { ...after, completedAt: now + 1 };
  const removed = { ...after, deleted: true };
  assert.equal(undoTodoToggle([newer], before, after)[0], newer);
  assert.equal(undoTodoToggle([removed], before, after)[0], removed);
  const [undone] = toggleTrayTodo([after], before.id, now + 2);
  assert.deepEqual(undoTodoToggle([undone], after, undone), [after]);
});

// 加载实际 JSX 和事件处理函数，不依赖浏览器或本机数据。
const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve("vite/package.json"))(
  "esbuild",
);
function mount(name, extra = {}) {
  const code = transformSync(
    readFileSync(
      new URL(`../src/pages/welcome/${name}.jsx`, import.meta.url),
      "utf8",
    ),
    { loader: "jsx", jsx: "automatic", format: "cjs" },
  ).code;
  const hooks = [];
  let index;
  const jsx = (type, props) => {
    if (type === "div" && props.ref) props.ref.current ??= { scrollTop: 0 };
    return typeof type === "function" ? type(props) : { type, props };
  };
  const modules = {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState(initial) {
        const slot = index++;
        if (!(slot in hooks))
          hooks[slot] = typeof initial === "function" ? initial() : initial;
        return [
          hooks[slot],
          (value) => {
            hooks[slot] = value;
          },
        ];
      },
      useRef(initial) {
        return (hooks[index++] ??= { current: initial });
      },
      useLayoutEffect() {},
      useEffect() {},
      useMemo(fn) {
        return fn();
      },
      useImperativeHandle(ref, fn) {
        ref.current = fn();
      },
    },
    "lucide-react": {
      Plus: "svg",
      ChevronDown: "svg",
      AlignLeft: "svg",
      Check: "svg",
    },
    "./TodoIcon": "svg",
    "@/utils/taskModel": taskModel,
    "@/utils/trayTodoInput": todoInput,
    "@/utils/trayTodos": todoTools,
    "@/utils/todoWorkspace": workspace,
    ...extra,
  };
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (name) => modules[name],
  });
  const render = (props) => {
    index = 0;
    return module.exports.default(props);
  };
  // Route changes discard React hook state while the module stays loaded.
  render.remount = () => { hooks.length = 0; };
  return render;
}

function find(node, label) {
  if (Array.isArray(node))
    return node.map((child) => find(child, label)).find(Boolean);
  if (!node?.props) return;
  if (
    node.type === label ||
    node.props["aria-label"] === label ||
    node.props.children === label ||
    (Array.isArray(node.props.children) && node.props.children.includes(label))
  )
    return node.props;
  return find(node.props.children, label);
}

function page(initialTasks = [], lists = []) {
  let data = { tasks: initialTasks, lists };
  let splitView = false;
  const component = mount("index", {
    "@/hooks/useSidebar": {
      useSidebar: () => ({
        splitView,
        setSplitView: (value) => {
          splitView = value;
        },
        closeDrawer() {},
      }),
    },
    "@/hooks/useTodoDay": { useTodoDay: () => now },
    "@/store/dataSync": {
      useProductivityData: () => ({
        ...data,
        syncStatus: "ready",
        setTasks: (fn) => {
          data.tasks = fn(data.tasks);
        },
        updateData: (fn) => {
          data = fn(data);
        },
      }),
    },
    "./TodoComposer": "editor",
    "./TodoSidebar": "sidebar",
    "./TodoRow": mount("TodoRow"),
  });
  let editorRef;
  function render() {
    const tree = component();
    const editor = find(tree, "editor");
    if (editorRef && !editor) editorRef.current = null;
    editorRef = editor?.ref;
    return tree;
  }
  return { render, tasks: () => data.tasks, remount: component.remount };
}

function composer(props) {
  const component = mount("TodoComposer");
  function render(disabled = false) {
    const form = component({ ...props, disabled });
    const title = find(form, "待办内容");
    title.ref.current ??= { focus() {} };
    return {
      title,
      form: form.props,
      note: find(form, "备注"),
      plan: find(form, "安排时间"),
      list: find(form, "选择清单"),
    };
  }
  return {
    render,
    type: (value) => render().title.onChange({ target: { value } }),
    press(key, extra = {}, disabled = false) {
      const { title, form } = render(disabled);
      form.onKeyDown({
        key,
        target: title.ref.current,
        nativeEvent: {},
        preventDefault() {},
        ...extra,
      });
    },
    blur: () =>
      render().form.onBlur({ currentTarget: { contains: () => false } }),
  };
}

test("底部添加支持回车、按钮、备注与更改安排；保存后收起并可切换分栏", () => {
  const app = page();
  assert.equal(find(app.render(), "editor"), undefined);
  find(app.render(), "添加待办").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.type("  明天下午3点开会\n整理记录  ");
  entry.render().note.onChange({ target: { value: "备注内容" } });
  entry.render().plan.onChange({ target: { value: "night" } });
  entry.press("Enter");
  assert.equal(app.tasks()[0].title, "明天下午3点开会\n整理记录");
  assert.equal(app.tasks()[0].detail, "备注内容");
  assert.equal(app.tasks()[0].time, "");
  assert.equal(app.tasks()[0].todoPlan, "night");
  assert.equal(find(app.render(), "editor"), undefined);
  find(app.render(), "添加待办").onClick();
  const second = composer(find(app.render(), "editor"));
  assert.equal(second.render().title.value, "");
  second.type("下一项");
  second.render().form.onSubmit({ preventDefault() {} });
  assert.equal(app.tasks()[0].title, "下一项");
  find(app.render(), "分栏视图").onClick();
  assert.equal(find(app.render(), "分栏视图")["aria-pressed"], true);
});

test("空白失焦收起，Esc 收起后保留草稿，取消则丢弃，选词期间不收起", () => {
  const app = page();
  const open = () => {
    find(app.render(), "添加待办").onClick();
    return composer(find(app.render(), "editor"));
  };
  open().blur();
  assert.equal(find(app.render(), "editor"), undefined);
  const entry = open();
  entry.type("未写完");
  entry.press("Escape", { nativeEvent: { isComposing: true } });
  assert.ok(find(app.render(), "editor"));
  entry.press("Escape");
  assert.equal(find(app.render(), "editor"), undefined);
  const resumed = open();
  assert.equal(resumed.render().title.value, "未写完");
  find({ props: resumed.render().form }, "取消").onClick();
  assert.equal(open().render().title.value, "");
  assert.equal(app.tasks().length, 0);
});

test("离开顶栏再返回时恢复新建草稿，提交成功后不再重复出现", () => {
  const app = page([], [["工作", "0"]]);
  find(app.render(), "添加待办").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.type("写一半");
  entry.render().note.onChange({ target: { value: "第二行" } });
  entry.render().plan.onChange({ target: { value: "later" } });
  entry.render().list.onChange({ target: { value: "工作" } });
  entry.blur();
  app.remount();
  const restored = composer(find(app.render(), "editor"));
  assert.equal(app.tasks().length, 0);
  assert.equal(restored.render().title.value, "写一半");
  assert.equal(restored.render().note.value, "第二行");
  assert.equal(restored.render().plan.value, "later");
  assert.equal(restored.render().list.value, "工作");
  restored.press("Enter");
  app.remount();
  assert.equal(find(app.render(), "editor"), undefined);
  assert.equal(app.tasks().length, 1);
  assert.equal(app.tasks()[0].list, "工作");
  find(app.render(), "添加待办").onClick();
  assert.equal(find(app.render(), "editor").initial.title, "");
});

test("视图与同名清单的草稿独立，Esc 暂存，取消只移除当前草稿", () => {
  const app = page([], [["today", "0"]]);
  const open = () => {
    find(app.render(), "添加待办").onClick();
    return composer(find(app.render(), "editor"));
  };
  const view = open();
  view.type("今天视图");
  view.render();
  find(app.render(), "sidebar").onChoose("list:today");
  const list = open();
  assert.equal(list.render().title.value, "");
  list.type("同名清单");
  list.press("Escape");
  app.remount();
  assert.equal(find(app.render(), "editor"), undefined);
  assert.equal(open().render().title.value, "今天视图");
  find(app.render(), "sidebar").onChoose("list:today");
  assert.equal(open().render().title.value, "同名清单");
  app.remount();
  assert.equal(find(app.render(), "sidebar").current, "list:today");
  const resumed = composer(find(app.render(), "editor"));
  find({ props: resumed.render().form }, "取消").onClick();
  app.remount();
  assert.equal(find(app.render(), "editor"), undefined);
  find(app.render(), "sidebar").onChoose("list:today");
  assert.equal(open().render().title.value, "");
  find(app.render(), "sidebar").onChoose("today");
  assert.equal(open().render().title.value, "今天视图");
});

test("只填备注及提交校验失败的草稿都能跨页面继续填写", () => {
  const app = page();
  find(app.render(), "添加待办").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.render().note.onChange({ target: { value: "只有备注" } });
  app.remount();
  const restored = composer(find(app.render(), "editor"));
  assert.equal(restored.render().note.value, "只有备注");
  restored.type("长".repeat(334));
  restored.press("Enter");
  app.remount();
  assert.equal(find(app.render(), "editor").initial.title.length, 334);
  assert.equal(app.tasks().length, 0);
});

test("分栏今晚草稿恢复到今晚，切到白天不会沿用", () => {
  const app = page();
  find(app.render(), "分栏视图").onClick();
  const night = find(app.render(), "今晚");
  find(night.children, "添加待办").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.type("晚上继续");
  app.remount();
  assert.equal(find(app.render(), "sidebar").current, "today");
  const saved = find(app.render(), "editor");
  assert.equal(saved.initial.group, "night");
  assert.equal(saved.initial.plan, "night");
  assert.equal(saved.initial.title, "晚上继续");
  composer(saved).press("Escape");
  find(app.render(), "添加待办").onClick();
  assert.equal(find(app.render(), "editor").initial.title, "");
});

test("切页期间清单被移除，原稿可改存到新清单，不擅自创建任务", () => {
  const lists = [["原清单", "0"], ["其他", "0"]];
  const app = page([], lists);
  find(app.render(), "sidebar").onChoose("list:原清单");
  find(app.render(), "添加待办").onClick();
  composer(find(app.render(), "editor")).type("这条保留");
  lists.shift();
  app.remount();
  const restored = composer(find(app.render(), "editor"));
  restored.press("Enter");
  assert.equal(app.tasks().length, 0);
  restored.render().list.onChange({ target: { value: "其他" } });
  restored.press("Enter");
  assert.equal(app.tasks()[0].title, "这条保留");
  assert.equal(app.tasks()[0].list, "其他");
});

test("空白、选词、换行、按住回车和同步不可用时均不新增", () => {
  const app = page();
  find(app.render(), "添加待办").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.type("   ");
  entry.press("Enter");
  entry.type("输入中");
  for (const event of [
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
    { shiftKey: true },
    { repeat: true },
  ])
    entry.press("Enter", event);
  entry.press("Enter", {}, true);
  assert.equal(entry.render(true).title.disabled, true);
  entry.render().title.onCompositionStart();
  entry.press("Enter");
  entry.render().title.onCompositionEnd();
  entry.press("Enter");
  assert.equal(entry.render().title.value, "输入中");
  assert.equal(app.tasks().length, 0);
});

test("校验错误保留草稿，修正后可继续保存", () => {
  const app = page();
  find(app.render(), "添加待办").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.type("长".repeat(334));
  entry.press("Enter");
  assert.equal(entry.render().title["aria-invalid"], true);
  assert.equal(entry.render().title.value.length, 334);
  entry.type("已缩短");
  entry.press("Enter");
  assert.equal(app.tasks()[0].title, "已缩短");
});

test("原地编辑支持回车、失焦保存、清空或 Esc 恢复；勾选后能撤销", () => {
  const app = page([{ id: 1, title: "原文", date: today }]);
  const edit = () => {
    find(app.render(), "编辑：" + app.tasks()[0].title).onClick();
    return composer(find(app.render(), "editor"));
  };
  const entry = edit();
  entry.type(" 新内容\n第二行 ");
  entry.press("Enter", { nativeEvent: { isComposing: true } });
  entry.press("Enter", { shiftKey: true });
  assert.equal(app.tasks()[0].title, "原文");
  entry.press("Enter");
  assert.equal(app.tasks()[0].title, "新内容\n第二行");
  const next = edit();
  next.type("失焦保存");
  next.blur();
  const clearing = edit();
  clearing.type(" ");
  clearing.blur();
  const invalid = edit();
  invalid.type("长".repeat(334));
  invalid.press("Enter");
  assert.equal(invalid.render().title["aria-invalid"], true);
  invalid.press("Escape");
  assert.equal(app.tasks()[0].title, "失焦保存");
  find(app.render(), "完成：失焦保存").onChange();
  assert.equal(app.tasks()[0].done, true);
  find(app.render(), "撤销").onClick();
  assert.ok(!app.tasks()[0].done);
});

test("已完成项可修改且仍保留完成时间，撤销恢复操作不会把历史任务记作今天完成", () => {
  const item = {
    id: 1,
    title: "旧标题",
    done: true,
    status: "done",
    completedAt: 50,
  };
  const app = page([item]);
  const view = app.render();
  assert.equal(find(view, "标为未完成：旧标题").checked, true);
  find(view, "编辑：旧标题").onClick();
  const entry = composer(find(app.render(), "editor"));
  entry.type("修改后");
  entry.press("Enter");
  assert.deepEqual(app.tasks()[0], { ...item, title: "修改后" });
  find(app.render(), "标为未完成：修改后").onChange();
  const unchecked = app.tasks();
  find(app.render(), "撤销").onClick();
  const restored = appendTaskActivity(unchecked, app.tasks(), now);
  assert.equal(todoTools.completedTime(restored[0]), 50);
  assert.deepEqual(todoTools.trayTodos(restored, now), []);
});

test("修改只影响指定待办，保留原有状态、完成时间和其它字段", () => {
  const item = {
    id: 1,
    title: "同名",
    done: true,
    completedAt: 50,
    detail: "保留备注",
  };
  const other = { id: 2, title: "同名", done: false };
  const renamed = renameTodo([item, other], 1, "新标题");
  assert.deepEqual(renamed[0], { ...item, title: "新标题" });
  assert.equal(renamed[1], other);
  const deleted = { ...item, deleted: true };
  assert.equal(renameTodo([deleted], 1, "过期修改")[0], deleted);
});
