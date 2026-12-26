import { dateKey, isFinished, taskLists, withLists } from "./taskModel.js";
import {
  addTaskToList,
  saveTaskList,
  updateActiveTask,
} from "./taskOrganization.js";
import { createTrayTodo, normalizeTodoTitle } from "./trayTodoInput.js";
import { completedTime, todoItems } from "./trayTodos.js";

export const plans = {
  today: "今天",
  night: "今晚",
  later: "稍后",
  inbox: "收件箱",
};
export const views = {
  inbox: "收件箱",
  today: "今天",
  later: "稍后",
  all: "全部待办",
  done: "已完成",
};

// 日期沿用桌面端和 MCP 的本地日期。只有“今晚”和无具体日期的“稍后”需要额外标记。
// 跨过午夜的未完成事项继续出现在今天，保留原日期，避免悄悄改期。
export function planFor(task, today) {
  if (!task.date) return task.todoPlan === "later" ? "later" : "inbox";
  if (task.date > today) return "later";
  if (task.date < today) return "today";
  return task.todoPlan === "night" ||
    (task.todoPlan !== "today" && task.time >= "18:00")
    ? "night"
    : "today";
}

export function todoWorkspace(tasks, lists, now) {
  const today = dateKey(new Date(now));
  const groups = {
    today: [],
    night: [],
    inbox: [],
    later: [],
    all: [],
    done: [],
  };
  const folders = new Map();
  function addFolder(name) {
    if (!folders.has(name))
      folders.set(name, { name, items: [], completed: 0 });
    return folders.get(name);
  }
  for (const [name] of lists) {
    if (name && name !== "收件箱") addFolder(name);
  }
  // 使用主页面原来的过滤和排序，包括旧版引导、循环后继和历史完成项。
  for (const task of todoItems(tasks, now)) {
    const done = isFinished(task);
    if (done) groups.done.push(task);
    else {
      groups.all.push(task);
      groups[planFor(task, today)].push(task);
    }
    for (const name of taskLists(task)) {
      if (name === "收件箱") continue;
      const folder = addFolder(name);
      if (done) folder.completed++;
      else folder.items.push(task);
    }
  }
  const todayCount = groups.today.length + groups.night.length;
  const initial = todayCount
    ? "today"
    : groups.all.length
      ? "all"
      : groups.done.length
        ? "done"
        : "today";
  return { groups, today, todayCount, initial, folders };
}

export function todoDraft(task, today, group, folder) {
  const initialPlan = task
    ? task.time || (task.date && task.date !== today)
      ? "scheduled"
      : planFor(task, today)
    : Object.hasOwn(plans, group)
      ? group
      : "inbox";
  return {
    source: task,
    group,
    title: task?.title ?? "",
    detail: task?.detail ?? "",
    list: task ? taskLists(task)[0] : (folder ?? "收件箱"),
    initialPlan,
    plan: initialPlan,
  };
}

function schedule(plan, today) {
  const date = plan === "today" || plan === "night" ? today : "";
  return { date, todoPlan: plan === "night" || plan === "later" ? plan : "" };
}

// 仅修改用户动过的字段。编辑期间托盘或 MCP 更新的其它字段必须保留。
export function saveTodoDraft(data, draft, today) {
  const { source, title, detail, plan, list } = draft;
  if (!title.trim()) return data;
  const changes = {};
  if (detail !== (source?.detail ?? "")) {
    if (new TextEncoder().encode(detail).length > 100000)
      throw new Error("备注过长，请控制在 100000 字节以内");
    changes.detail = detail;
  }
  // 有些老记录只有任务上的清单名。仅在主动向该清单添加或移动时补建清单。
  const originalLists = source ? taskLists(source) : [];
  if (
    list !== originalLists[0] &&
    list !== "收件箱" &&
    !data.lists.some(([name]) => name === list) &&
    data.tasks.some(
      (task) =>
        !task.deleted &&
        task.status !== "abandoned" &&
        taskLists(task).includes(list),
    )
  )
    data = saveTaskList(data, null, list);
  if (!source) {
    const task = createTrayTodo(title);
    return addTaskToList(data, {
      ...task,
      ...changes,
      ...schedule(plan, today),
      list,
    });
  }
  if (source.title !== title) changes.title = normalizeTodoTitle(title);
  if (plan !== draft.initialPlan) {
    Object.assign(changes, schedule(plan, today));
    if (!changes.date) changes.time = "";
    else if (plan === "today" && source.time >= "18:00")
      changes.todoPlan = "today";
  }
  if (list !== originalLists[0]) {
    if (list !== "收件箱" && !data.lists.some(([name]) => name === list))
      throw new Error("清单已更改，请重新选择");
    // 下拉框只切换主清单，保留旧任务的其它归属与分组。
    Object.assign(changes, withLists({}, [list, ...originalLists.slice(1)]));
  }
  if (!Object.keys(changes).length) return data;
  return updateActiveTask(data, source.id, (current) => {
    if (current.status === "abandoned") throw new Error("这条待办已放弃");
    for (const field of Object.keys(changes)) {
      if (
        JSON.stringify(source[field]) !== JSON.stringify(current[field]) &&
        JSON.stringify(changes[field]) !== JSON.stringify(current[field])
      )
        throw new Error("这条待办已在别处修改，请取消后重新打开");
    }
    return changes;
  });
}

// 撤销只恢复状态和时间，不覆盖其它窗口刚写入的标题、备注或循环后继。
export function undoTodoToggle(tasks, before, after) {
  return tasks.map((task) => {
    if (
      task.id !== before.id ||
      task.deleted ||
      task.status !== after.status ||
      task.done !== after.done ||
      task.completedAt !== after.completedAt
    )
      return task;
    const result = { ...task };
    for (const key of ["status", "done", "completedAt"]) {
      if (Object.hasOwn(before, key)) result[key] = before[key];
      else delete result[key];
    }
    if (isFinished(before) && !result.completedAt && completedTime(before))
      result.completedAt = completedTime(before);
    return result;
  });
}
