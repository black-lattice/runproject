import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { createSyncedData } from "../src/utils/syncedData.js";
import { applyTaskRecurrence } from "../src/utils/taskRecurrence.js";
import { appendTaskActivity } from "../src/utils/taskExtras.js";
import { toggleTrayTodo, trayTodos } from "../src/utils/trayTodos.js";

const require = createRequire(import.meta.url);
const { transformSync } = createRequire(require.resolve("vite/package.json"))("esbuild");
const code = transformSync(
  readFileSync(new URL("../src/store/dataSync.js", import.meta.url), "utf8"),
  { format: "cjs" },
).code;

async function completeTask(native) {
  const module = { exports: {} };
  const data = {
    tasks: [{ id: "root", title: "循环待办", done: false, repeat: "每天", date: "2099-01-01" }],
    lists: [],
  };
  let saved;
  const imports = {
    react: { useSyncExternalStore: (_, snapshot) => snapshot() },
    "@tauri-apps/api/core": {
      isTauri: () => native,
      invoke: async (command, payload) => {
        if (command === "load_productivity_data") return { ...data, initialized: true };
        assert.equal(command, "save_productivity_data");
        saved = payload;
        return payload;
      },
    },
    "@tauri-apps/api/event": { listen: async () => {} },
    "./useAppStore": { useAppStore: { getState: () => ({ workspaces: [] }) } },
    "../utils/syncedData": { createSyncedData },
    "../utils/taskRecurrence": { applyTaskRecurrence },
    "../utils/taskExtras": { appendTaskActivity },
    "../utils/projectModel": {},
    "../utils/mergeData": {},
    "@/hooks/use-toast": {},
  };
  vm.runInNewContext(code, {
    module, exports: module.exports,
    require: name => imports[name],
    window: { addEventListener() {} },
    setInterval() {},
    localStorage: {
      getItem: key => key === "runproject-productivity" ? JSON.stringify(data) : null,
      setItem: (_, json) => { saved = JSON.parse(json); },
    },
  });
  const { startProductivitySync, productivityData, useProductivityData } = module.exports;
  startProductivitySync();
  await productivityData.flush();
  useProductivityData().setTasks(tasks => toggleTrayTodo(tasks, "root"));
  await productivityData.flush();
  return saved.tasks;
}

test("native completion lets the transaction generate the next task after merging", async () => {
  const tasks = await completeTask(true);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].recurrenceNextId, undefined);
  assert.equal(tasks[0].done, true);
  assert.equal(tasks[0].activity.at(-1).message, "状态改为已完成");
});

test("browser completion still generates and saves the next task locally", async () => {
  const [next, original] = await completeTask(false);
  assert.equal(next.date, "2099-01-02");
  assert.equal(next.id, original.recurrenceNextId);
  assert.equal(next.done, false);
});

test("tray filters by the saved MCP completion time across local midnight", () => {
  const now = new Date(2026, 11, 27, 23, 59).getTime();
  const task = { id: "mcp", done: true, status: "done", completedAt: now,
    activity: [{ message: "通过 MCP 更新任务", at: now }] };
  assert.deepEqual(trayTodos([task], now), [task]);
  assert.deepEqual(trayTodos([task], now + 60_000), []);
});
