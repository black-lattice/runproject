import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { createTodoEnterGuard } from "@/utils/trayTodoInput";
import { plans } from "@/utils/todoWorkspace";
import TodoIcon from "./TodoIcon";

function Picker({ label, icon, value, options, disabled, onChange }) {
  return (
    <label className="todo-picker">
      <TodoIcon name={icon} size={15} />
      <span>{options.find(([id]) => id === value)?.[1]}</span>
      <ChevronDown size={13} aria-hidden />
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function TodoComposer({
  ref,
  initial,
  folders,
  disabled,
  onDraftChange,
  onSave,
  onCancel,
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");
  const input = useRef(null);
  const guard = useRef(createTodoEnterGuard());

  useLayoutEffect(() => {
    input.current.focus({ preventScroll: true });
    input.current.closest(".todo-editor").scrollIntoView({ block: "nearest" });
  }, []);

  function update(key, value) {
    const next = { ...draft, [key]: value };
    setDraft(next);
    if (!draft.source) onDraftChange(next);
    setError("");
  }
  function finish(explicit = false) {
    if (disabled) return false;
    if (!draft.title.trim()) {
      if (!draft.source && explicit) {
        input.current.focus();
        return false;
      }
      onCancel(draft.source ? null : draft);
      return true;
    }
    try {
      onSave(draft);
      return true;
    } catch (failure) {
      setError(failure.message || "待办保存失败，请重试");
      input.current.focus();
      return false;
    }
  }

  // 切换清单、勾选或打开另一行之前，先保存原有编辑；校验失败则留在原位。
  useImperativeHandle(ref, () => ({
    finish,
    suspend() {
      if (draft.source) return finish();
      onCancel(draft);
      return true;
    },
  }));

  function handleKeyDown(event) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel(draft.source ? null : draft);
    } else if (
      event.target === input.current &&
      event.key === "Enter" &&
      !event.shiftKey
    ) {
      event.preventDefault();
      if (guard.current.shouldSubmit(event)) finish(true);
    }
  }
  const choices = Object.entries(plans);
  if (draft.initialPlan === "scheduled")
    choices.unshift([
      "scheduled",
      [draft.source.date, draft.source.time].filter(Boolean).join(" "),
    ]);
  const lists = [
    ["收件箱", "无清单"],
    ...Array.from(folders.keys(), (name) => [name, name]),
  ];

  return (
    <form
      className="todo-editor"
      aria-label={draft.source ? "编辑待办" : "添加待办"}
      onKeyDown={handleKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true);
      }}
      onMouseDown={(event) => {
        // WebKit 点击按钮时不一定会聚焦，避免点击取消前先触发失焦保存。
        if (!event.target.closest("textarea,select,label"))
          event.preventDefault();
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (event.relatedTarget?.closest(".todo-row, .todo-add, .todo-nav"))
          return;
        if (draft.source || (!draft.title.trim() && !draft.detail)) finish();
      }}
    >
      <textarea
        aria-label="待办内容"
        rows={1}
        ref={input}
        placeholder="写下待办"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "todo-editor-error" : undefined}
        value={draft.title}
        disabled={disabled}
        onChange={(event) => update("title", event.target.value)}
        onCompositionStart={() => guard.current.compositionStart()}
        onCompositionEnd={() => guard.current.compositionEnd()}
      />
      <textarea
        aria-label="备注"
        rows={1}
        placeholder="备注"
        disabled={disabled}
        value={draft.detail}
        onChange={(event) => update("detail", event.target.value)}
      />
      <div className="todo-actions">
        <Picker
          label="安排时间"
          icon={draft.plan === "scheduled" ? "later" : draft.plan}
          value={draft.plan}
          options={choices}
          disabled={disabled}
          onChange={(value) => update("plan", value)}
        />
        <Picker
          label="选择清单"
          icon="folder"
          value={draft.list}
          options={lists}
          disabled={disabled}
          onChange={(value) => update("list", value)}
        />
        <div className="todo-buttons">
          <button
            type="button"
            className="todo-quiet"
            onClick={() => onCancel()}
          >
            取消
          </button>
          <button type="submit" className="todo-action" disabled={disabled}>
            {draft.source ? "完成" : "添加"}
          </button>
        </div>
      </div>
      {error && (
        <p id="todo-editor-error" className="todo-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
