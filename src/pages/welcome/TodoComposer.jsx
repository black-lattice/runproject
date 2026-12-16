import { useRef, useState } from "react";
import { Input } from "antd";
import { CornerDownLeft, Plus } from "lucide-react";
import { createTodoEnterGuard, createTrayTodo } from "@/utils/trayTodoInput";

export default function TodoComposer({ disabled, onAdd }) {
  const input = useRef(null);
  const button = useRef(null);
  const guard = useRef(createTodoEnterGuard());
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const hasText = Boolean(draft.trim());
  const action = !open ? "添加待办" : hasText ? "确认添加" : "收起输入框";

  function close() {
    setOpen(false);
    setError("");
    button.current?.focus();
  }

  function submit() {
    if (disabled) return;
    try {
      const item = createTrayTodo(draft);
      if (!item) return;
      onAdd(item);
      setDraft("");
      close();
    } catch (failure) {
      setError(failure.message || "待办添加失败，请重试");
      input.current?.focus();
    }
  }

  function handleKeyDown(event) {
    // 中文输入法选词时交给系统处理，避免误提交或在取消选词时收起输入框。
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (guard.current.shouldSubmit(event)) submit();
  }

  return (
    <div className={open ? "todo-composer is-open" : "todo-composer"}>
      <div
        className="todo-field"
        onBlur={(event) => {
          if (!hasText && !event.currentTarget.contains(event.relatedTarget))
            setOpen(false);
        }}
      >
        <div className="todo-editor" id="todo-editor">
          {open && (
            <Input.TextArea
              id="todo-input"
              ref={input}
              autoFocus
              autoSize={{ minRows: 1 }}
              variant="borderless"
              aria-label="待办内容"
              placeholder="添加待办"
              value={draft}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "todo-input-error" : undefined}
              onChange={(event) => {
                setDraft(event.target.value);
                setError("");
              }}
              onCompositionStart={() => guard.current.compositionStart()}
              onCompositionEnd={() => guard.current.compositionEnd()}
              onKeyDown={handleKeyDown}
            />
          )}
        </div>
        <button
          ref={button}
          type="button"
          className="todo-add"
          aria-label={action}
          aria-expanded={open}
          aria-controls="todo-editor"
          title={open && hasText ? "确认添加（Enter）" : action}
          disabled={disabled}
          onMouseDown={(event) => {
            if (open) event.preventDefault();
          }}
          onClick={() => {
            if (!open) setOpen(true);
            else if (hasText) submit();
            else close();
          }}
        >
          {open && hasText ? (
            <CornerDownLeft size={18} aria-hidden="true" />
          ) : (
            <Plus className="todo-plus" size={24} aria-hidden="true" />
          )}
        </button>
      </div>
      {error && (
        <p id="todo-input-error" className="mt-2 text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
