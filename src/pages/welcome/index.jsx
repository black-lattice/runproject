import { useEffect, useMemo, useRef, useState } from "react";
import { Columns2, List, Plus } from "lucide-react";
import { useSidebar } from "@/hooks/useSidebar";
import { useTodoDay } from "@/hooks/useTodoDay";
import { useProductivityData } from "@/store/dataSync";
import { isFinished } from "@/utils/taskModel";
import { saveTaskList } from "@/utils/taskOrganization";
import { toggleTrayTodo } from "@/utils/trayTodos";
import {
  plans,
  views,
  saveTodoDraft,
  todoDraft,
  todoWorkspace,
  undoTodoToggle,
} from "@/utils/todoWorkspace";
import TodoComposer from "./TodoComposer";
import TodoIcon from "./TodoIcon";
import TodoRow from "./TodoRow";
import TodoSidebar from "./TodoSidebar";
import "./todo.css";

// Keep new drafts in this window only, across route unmounts. Group IDs already
// distinguish today/night, other views, and individual lists ("list:<name>").
const drafts = new Map();
let activeDraftGroup = null;

function rememberDraft(draft, active) {
  if (draft.title || draft.detail) drafts.set(draft.group, draft);
  else drafts.delete(draft.group);
  activeDraftGroup = active && drafts.has(draft.group) ? draft.group : null;
}

function discardDraft(group) {
  drafts.delete(group);
  if (activeDraftGroup === group) activeDraftGroup = null;
}

function AddButton({ onClick, disabled, size = 19 }) {
  return (
    <button
      className="todo-add"
      onClick={onClick}
      disabled={disabled}
      aria-keyshortcuts="n"
      title="添加待办（N）"
    >
      <Plus size={size} aria-hidden />
      添加待办
    </button>
  );
}

function Heading({ icon, title, date, count }) {
  return (
    <div className="todo-heading">
      <TodoIcon name={icon} size={count == null ? 31 : 29} />
      <h2 title={title}>{title}</h2>
      {date && <span>{date}</span>}
      {count != null && <small>{count}</small>}
    </div>
  );
}

export default function TodoPage() {
  const { tasks, lists, updateData, setTasks, syncStatus, refresh } =
    useProductivityData();
  const { splitView, setSplitView, closeDrawer, compact, open } = useSidebar();
  const now = useTodoDay();
  const workspace = useMemo(
    () => todoWorkspace(tasks, lists, now),
    [tasks, lists, now],
  );
  const { groups, today, folders } = workspace;
  const loading = syncStatus === "loading";
  const failed = syncStatus === "error";
  const disabled = loading || failed;
  const [selected, setSelected] = useState(() =>
    activeDraftGroup === "night" ? "today" : activeDraftGroup,
  );
  const [editor, setEditor] = useState(() => {
    const saved = drafts.get(activeDraftGroup);
    return saved ? { ...saved, key: 0 } : null;
  });
  const [notice, setNotice] = useState(null);
  const composer = useRef(null);
  const editorKey = useRef(0);
  const content = useRef(null);
  const folder = selected?.startsWith("list:")
    ? folders.get(selected.slice(5))
    : null;
  const current =
    folder || Object.hasOwn(views, selected) ? selected : workspace.initial;
  const isToday = current === "today";
  const dual = isToday && splitView;
  const date = new Date(now);
  const dateLabel = `${date.getMonth() + 1}月${date.getDate()}日　周${"日一二三四五六"[date.getDay()]}`;

  // 只在初次读取后选择默认页。完成最后一项时保留当前位置。
  useEffect(() => {
    if (!disabled && selected !== current) setSelected(current);
  }, [disabled, selected, current]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  function choose(id) {
    if (composer.current && !composer.current.suspend()) return;
    setSelected(id);
    setSplitView(false);
    closeDrawer();
    content.current.scrollTop = 0;
  }

  function createList(name) {
    if (folders.has(name)) throw new Error("清单名称已存在");
    updateData((data) => saveTaskList(data, null, name));
    choose(`list:${name}`);
  }

  function start(item = null, group = current) {
    if (disabled || (composer.current && !composer.current.finish())) return;
    if (current === "done" && !item) {
      setSelected("inbox");
      group = "inbox";
    }
    const saved = !item && drafts.get(group);
    if (saved) activeDraftGroup = group;
    const draft = saved || todoDraft(item, today, group, folder?.name);
    setEditor({ ...draft, key: ++editorKey.current });
  }

  useEffect(() => {
    function shortcut(event) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.repeat ||
        event.key.toLowerCase() !== "n" ||
        editor ||
        disabled ||
        (compact && open) ||
        event.target.closest?.(
          "input,textarea,select,[contenteditable],dialog",
        ) ||
        document.querySelector("dialog[open], [role=dialog]")
      )
        return;
      event.preventDefault();
      start();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  });

  function save(draft) {
    updateData((data) => saveTodoDraft(data, draft, today));
    if (!draft.source) discardDraft(draft.group);
    setEditor(null);
  }

  function toggle(item) {
    if (composer.current && !composer.current.finish()) return;
    let before, after;
    setTasks((currentTasks) => {
      before = currentTasks.find((task) => task.id === item.id);
      if (
        !before ||
        before.deleted ||
        before.status === "abandoned" ||
        Boolean(isFinished(before)) !== Boolean(isFinished(item))
      )
        return currentTasks;
      const next = toggleTrayTodo(currentTasks, before.id);
      after = next.find((task) => task.id === item.id);
      return next;
    });
    if (after) setNotice({ before, after });
  }

  function undo() {
    setTasks((items) => undoTodoToggle(items, notice.before, notice.after));
    setNotice(null);
  }

  function renderGroup(id, items) {
    // A list can disappear via MCP while away. Keep the form reachable and
    // preserve its original destination until the user picks a valid list.
    const missingList = !editor?.source && editor?.group.startsWith("list:") &&
      !folders.has(editor.group.slice(5));
    const editingHere = editor?.group === id || (missingList && id === current);
    const adding = editingHere && !editor.source;
    // 托盘在编辑期间改变状态时，保留已打开的编辑器和输入内容。
    const source = editingHere && editor.source;
    if (source && !items.some((item) => item.id === source.id))
      items = [source, ...items];
    const editing = editingHere && (
      <TodoComposer
        key={editor.key}
        ref={composer}
        initial={editor}
        folders={folders}
        disabled={disabled}
        onDraftChange={(draft) => rememberDraft(draft, true)}
        onSave={save}
        onCancel={(draft) => {
          if (draft) rememberDraft(draft, false);
          else if (!editor.source) discardDraft(editor.group);
          setEditor(null);
        }}
      />
    );
    return (
      <section
        className="todo-group"
        key={id}
        aria-label={folder?.name ?? plans[id] ?? views[id]}
      >
        {dual ? (
          <Heading icon={id} title={plans[id]} count={items.length} />
        ) : (
          id === "night" && (
            <h3>
              <TodoIcon name="night" size={19} />
              今晚
            </h3>
          )
        )}
        {adding && editing}
        <ul aria-label="待办列表">
          {items.map((item) =>
            editor?.source?.id === item.id ? (
              editingHere && <li key={item.id}>{editing}</li>
            ) : (
              <TodoRow
                key={item.id}
                item={item}
                disabled={disabled}
                current={current}
                today={today}
                onEdit={(task) => start(task, id)}
                onToggle={toggle}
              />
            ),
          )}
        </ul>
        {!items.length && !adding && !dual && (
          <p className="todo-empty">
            {id === "done"
              ? "暂时没有已完成的待办"
              : id === "today"
                ? groups.night.length
                  ? "白天暂无安排"
                  : "今天暂无安排"
                : "暂无待办"}
          </p>
        )}
        {dual && !adding && (
          <AddButton
            size={17}
            disabled={disabled}
            onClick={() => start(null, id)}
          />
        )}
      </section>
    );
  }

  return (
    <div className="todo-page">
      <TodoSidebar
        current={current}
        workspace={workspace}
        onChoose={choose}
        onCreate={createList}
        disabled={disabled}
      />
      <main className="todo-view">
        {failed && (
          <p role="alert" className="todo-error">
            待办同步失败，修改可能还未保存。
            <button onClick={refresh}>重试</button>
          </p>
        )}
        <div
          ref={content}
          className={dual ? "todo-content is-dual" : "todo-content"}
        >
          {!dual && (
            <Heading
              icon={folder ? "folder" : current}
              title={folder?.name ?? views[current]}
              date={isToday && dateLabel}
            />
          )}
          {loading ? (
            <p role="status" className="todo-empty">
              正在加载待办…
            </p>
          ) : (
            <>
              {renderGroup(current, folder?.items ?? groups[current])}
              {isToday &&
                (groups.night.length > 0 ||
                  dual ||
                  editor?.group === "night") &&
                renderGroup("night", groups.night)}
            </>
          )}
        </div>
        <footer>
          {dual ? (
            <span>{dateLabel}</span>
          ) : (
            current !== "done" && (
              <AddButton disabled={disabled} onClick={() => start()} />
            )
          )}
          {isToday && (
            <div className="todo-views">
              <button
                aria-label="列表视图"
                title="列表视图"
                aria-pressed={!dual}
                onClick={() => setSplitView(false)}
              >
                <List size={18} />
              </button>
              <button
                aria-label="分栏视图"
                title="分栏视图"
                aria-pressed={dual}
                onClick={() => setSplitView(true)}
              >
                <Columns2 size={18} />
              </button>
            </div>
          )}
        </footer>
        {notice && (
          <div className="todo-notice">
            <span role="status">
              {isFinished(notice.after) ? "已完成一项" : "已恢复待办"}
            </span>
            <button onClick={undo} disabled={disabled}>
              撤销
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
