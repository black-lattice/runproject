import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import * as todoInput from "../src/utils/trayTodoInput.js";
import { isFinished } from "../src/utils/taskModel.js";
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

// 运行实际输入组件的事件，复用托盘的输入法保护和创建规则。
const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve("vite/package.json"))(
  "esbuild",
);
function mount(name) {
  const code = transformSync(
    readFileSync(
      new URL(`../src/pages/welcome/${name}.jsx`, import.meta.url),
      "utf8",
    ),
    { loader: "jsx", jsx: "automatic", format: "cjs" },
  ).code;
  const hooks = [];
  let index;
  const jsx = (type, props) => ({ type, props });
  const modules = {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState(initial) {
        const slot = index++;
        hooks[slot] ??= initial;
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
    },
    antd: { Input: { TextArea: "textarea" } },
    "lucide-react": {
      Plus: "svg",
      CornerDownLeft: "svg",
      Check: "svg",
    },
    "@/utils/taskModel": { isFinished },
    "@/utils/trayTodoInput": todoInput,
  };
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (name) => modules[name],
  });
  return (props) => {
    index = 0;
    return module.exports.default(props);
  };
}

function composer() {
  const component = mount("TodoComposer");
  const added = [];
  function render(disabled = false) {
    const result = component({
      disabled,
      onAdd: (item) => added.push(item),
    });
    const field = result.props.children[0].props;
    const [editor, button] = field.children;
    return { input: editor.props.children?.props, button: button.props, field };
  }
  return {
    added,
    render,
    click: () => render().button.onClick(),
    type: (value) => render().input.onChange({ target: { value } }),
    enter(extra = {}, disabled = false) {
      render(disabled).input.onKeyDown({
        key: "Enter",
        nativeEvent: {},
        preventDefault() {},
        ...extra,
      });
    },
  };
}

test("默认只显示加号，展开自动聚焦，空白时可点按钮或移出焦点收起", () => {
  const page = composer();
  assert.equal(page.render().input, undefined);
  assert.equal(page.render().button["aria-expanded"], false);
  assert.equal(page.render(true).button.disabled, true);
  page.click();
  assert.equal(page.render().input.autoFocus, true);
  assert.equal(page.render().button["aria-expanded"], true);
  page.click();
  assert.equal(page.render().input, undefined);
  page.click();
  page.render().field.onBlur({ currentTarget: { contains: () => false } });
  assert.equal(page.render().input, undefined);
  assert.equal(page.added.length, 0);
});

test("回车和点击按钮都能新增并自动收起，再次展开时输入框为空", () => {
  const page = composer();
  page.click();
  page.type("  明天下午3点开会\n整理记录  ");
  page.enter();
  assert.equal(page.render().input, undefined);
  assert.equal(page.added.length, 1);
  assert.equal(page.added[0].title, "明天下午3点开会\n整理记录");
  assert.equal(page.added[0].date, "");
  assert.equal(page.added[0].time, "");
  page.click();
  assert.equal(page.render().input.value, "");
  page.type("下一项");
  page.click();
  assert.equal(page.render().input, undefined);
  assert.equal(page.added.length, 2);
  assert.equal(page.added[1].title, "下一项");
});

test("Esc 收起后保留草稿，输入法正在选词时不收起", () => {
  const page = composer();
  page.click();
  page.type("未写完");
  page.enter({ key: "Escape", nativeEvent: { isComposing: true } });
  assert.equal(page.render().input.value, "未写完");
  page.enter({ key: "Escape" });
  assert.equal(page.render().input, undefined);
  page.click();
  assert.equal(page.render().input.value, "未写完");
  assert.equal(page.added.length, 0);
});

test("空白、选词、换行、按住回车和同步不可用时均不新增", () => {
  const page = composer();
  page.click();
  page.type("    ");
  page.enter();
  assert.equal(page.render().button["aria-label"], "收起输入框");
  page.type("输入中");
  page.enter({ nativeEvent: { isComposing: true } });
  page.enter({ nativeEvent: { keyCode: 229 } });
  page.enter({ shiftKey: true });
  page.enter({ repeat: true });
  page.enter({}, true);
  assert.equal(page.render(true).button.disabled, true);
  page.render().input.onCompositionStart();
  page.enter();
  page.render().input.onCompositionEnd();
  page.enter();
  assert.equal(page.render().input.value, "输入中");
  assert.equal(page.added.length, 0);
});

test("校验错误保留草稿，修正后可以保存", () => {
  const page = composer();
  page.click();
  const invalid = "长".repeat(334);
  page.type(invalid);
  page.enter();
  assert.equal(page.added.length, 0);
  assert.equal(page.render().input.value, invalid);
  assert.equal(page.render().input["aria-invalid"], true);
  page.type("已缩短");
  assert.equal(page.render().input["aria-invalid"], false);
  page.enter();
  assert.equal(page.added.length, 1);
  assert.equal(page.render().input, undefined);
});

function todoRow(item) {
  const component = mount("TodoRow");
  const saved = [];
  function render(disabled = false) {
    const row = component({
      item,
      disabled,
      onRename: (title) => saved.push(title),
      onToggle: () => {
        item = toggleTrayTodo([item], item.id, 100)[0];
      },
    });
    const [label, text] = row.props.children;
    return {
      checkbox: label.props.children[0].props,
      input: text.props.children[0].props,
    };
  }
  return {
    saved,
    render,
    type: (value) => render().input.onChange({ target: { value } }),
    press(key, extra = {}) {
      const { input } = render();
      input.onKeyDown({
        key,
        nativeEvent: {},
        currentTarget: { blur: input.onBlur },
        preventDefault() {},
        ...extra,
      });
    },
  };
}

test("原地修改支持回车和失焦保存，选词和换行不会提前提交", () => {
  const row = todoRow({ title: "原文" });
  row.type("  新内容\n第二行  ");
  row.press("Enter", { nativeEvent: { isComposing: true } });
  row.press("Enter", { nativeEvent: { keyCode: 229 } });
  row.press("Enter", { shiftKey: true });
  assert.deepEqual(row.saved, []);
  row.press("Enter");
  row.type("失焦保存");
  row.render().input.onBlur();
  assert.deepEqual(row.saved, ["新内容\n第二行", "失焦保存"]);
});

test("取消或清空时恢复原文，超长保留草稿，同步失败时禁用操作", () => {
  const row = todoRow({ title: "原文" });
  row.type("   ");
  row.render().input.onBlur();
  assert.equal(row.render().input.value, "原文");
  row.type("长".repeat(334));
  row.press("Enter");
  assert.equal(row.render().input["aria-invalid"], true);
  assert.equal(row.render().input.value.length, 334);
  row.press("Escape");
  assert.equal(row.render().input.value, "原文");
  assert.deepEqual(row.saved, []);
  assert.equal(row.render(true).input.disabled, true);
  assert.equal(row.render(true).checkbox.disabled, true);
});

test("点击圆圈切换完成和删除线，编辑文字不改变完成状态", () => {
  const row = todoRow({ id: 1, title: "原文" });
  assert.equal(row.render().checkbox.type, "checkbox");
  assert.equal(row.render().checkbox.checked, false);
  row.render().checkbox.onChange();
  assert.equal(row.render().checkbox.checked, true);
  assert.equal(row.render().input.className, "is-done");
  row.type("修改已完成项");
  row.press("Enter");
  assert.deepEqual(row.saved, ["修改已完成项"]);
  assert.equal(row.render().checkbox.checked, true);
  row.render().checkbox.onChange();
  assert.equal(row.render().checkbox.checked, false);
  assert.equal(row.render().input.className, undefined);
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
