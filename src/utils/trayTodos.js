import { isFinished } from './taskModel.js';
import { isLegacyIntroduction } from '../store/productivityDefaults.js';

const timestamp = value => {
  const parsed = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const completedTime = task => Math.max(timestamp(task.completedAt),
  ...(task.activity || []).filter(item => item.message?.split('；').includes('状态改为已完成'))
    .map(item => timestamp(item.at)));

// 主窗口保留所有历史完成项，托盘只显示今天完成的事项。
export function todoItems(tasks, now = Date.now(), { tray = false } = {}) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const today = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  // 旧版可能在完成逾期任务时生成当天的后继，第二天才展示，避免同名项再次出现。
  const deferred = new Set(tasks.filter(task => task.recurrenceNextId && isFinished(task)
    && completedTime(task) >= start.getTime() && completedTime(task) < end.getTime())
    .map(task => task.recurrenceNextId));
  const pending = [];
  const completed = [];
  for (const task of tasks) {
    if (task.deleted || task.status === 'abandoned') continue;
    if (!tray && isLegacyIntroduction(task)) continue;
    if (!isFinished(task)) {
      if (task.repeat && (task.date > today || deferred.has(task.id))) continue;
      pending.push(task);
      continue;
    }
    const at = completedTime(task);
    if (tray && (at <= 0 || at < start.getTime() || at >= end.getTime())) continue;
    completed.push({ task, at });
  }
  // 只调整显示顺序，取消勾选时可回到原位。缺少完成时间的旧记录排在最后。
  completed.sort((a, b) => b.at - a.at);
  return pending.concat(completed.map(item => item.task));
}

export function trayTodos(tasks, now = Date.now()) {
  return todoItems(tasks, now, { tray: true });
}

function updateTodo(tasks, id, changes) {
  return tasks.map(task => task.id === id && !task.deleted && task.status !== 'abandoned'
    ? { ...task, ...changes } : task);
}

export function renameTodo(tasks, id, title) {
  return updateTodo(tasks, id, { title });
}

export function trashTodo(tasks, id, now = Date.now()) {
  return updateTodo(tasks, id, { deleted: true, deletedAt: now });
}

export function toggleTrayTodo(tasks, id, now = Date.now()) {
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  // 同一毫秒连续勾选时也按操作顺序递增，且不能跨到次日。
  const completedAt = Math.min(end.getTime() - 1, tasks.reduce((latest, task) => {
    const at = completedTime(task);
    return at < end.getTime() ? Math.max(latest, at + 1) : latest;
  }, now));
  return tasks.map(task => {
    if (task.id !== id || task.deleted || task.status === 'abandoned') return task;
    const done = !isFinished(task);
    const next = { ...task, done, status: done ? 'done' : 'pending' };
    if (done) next.completedAt = completedAt;
    else delete next.completedAt;
    return next;
  });
}
