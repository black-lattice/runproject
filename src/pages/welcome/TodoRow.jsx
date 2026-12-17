import { useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { isFinished } from "@/utils/taskModel";
import {
  createTodoEnterGuard,
  normalizeTodoTitle,
} from "@/utils/trayTodoInput";

export default function TodoRow({ item, disabled, onRename, onDelete }) {
  const guard = useRef(createTodoEnterGuard());
  const cancel = useRef(false);
  // 仅在实际输入后保留本地草稿，其他时候直接显示同步过来的标题。
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const value = draft ?? item.title;
  const done = isFinished(item);

  function finishEditing() {
    if (cancel.current) {
      cancel.current = false;
    } else if (draft !== null) {
      if (disabled) return;
      try {
        const title = normalizeTodoTitle(draft);
        if (title && title !== item.title) onRename(title);
      } catch (failure) {
        setError(failure.message || "待办修改失败，请重试");
        return;
      }
    }
    setDraft(null);
    setError("");
  }

  function handleKeyDown(event) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancel.current = true;
      event.currentTarget.blur();
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (guard.current.shouldSubmit(event)) event.currentTarget.blur();
    }
  }

  return (
    <li className="todo-row">
      <button
        type="button"
        className={done ? "todo-delete is-done" : "todo-delete"}
        title="删除待办"
        aria-label={`删除待办：${item.title}`}
        disabled={disabled}
        onClick={onDelete}
      >
        {done && <Check size={12} strokeWidth={3} aria-hidden="true" />}
        <X
          className="todo-cross"
          size={12}
          strokeWidth={3}
          aria-hidden="true"
        />
      </button>
      <div className="todo-text" data-value={value}>
        <textarea
          rows={1}
          className={done ? "is-done" : undefined}
          aria-label={done ? "编辑已完成待办" : "编辑待办"}
          aria-invalid={Boolean(error)}
          disabled={disabled}
          value={value}
          onChange={(event) => {
            setDraft(event.target.value);
            setError("");
          }}
          onCompositionStart={() => guard.current.compositionStart()}
          onCompositionEnd={() => guard.current.compositionEnd()}
          onKeyDown={handleKeyDown}
          onBlur={finishEditing}
        />
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
