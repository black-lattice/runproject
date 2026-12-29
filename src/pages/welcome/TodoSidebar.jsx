import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { views } from "@/utils/todoWorkspace";
import TodoIcon from "./TodoIcon";

function NewList({ onClose, onCreate, disabled }) {
  const ref = useRef(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector("input").focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="todo-dialog"
      ref={ref}
      aria-labelledby="todo-list-name"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onCreate(event.currentTarget.elements.listName.value.trim());
            onClose();
          } catch (failure) {
            setError(failure.message);
          }
        }}
      >
        <h3 id="todo-list-name">新建清单</h3>
        <input
          aria-label="清单名称"
          name="listName"
          placeholder="清单名称"
          maxLength={32}
          required
          onChange={() => setError("")}
          aria-invalid={Boolean(error)}
        />
        {error && (
          <p className="todo-error" role="alert">
            {error}
          </p>
        )}
        <div className="todo-actions">
          <button type="button" className="todo-quiet" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="todo-action" disabled={disabled}>
            新建
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function TodoSidebar({
  workspace,
  current,
  onChoose,
  onCreate,
  disabled,
}) {
  const [creating, setCreating] = useState(false);
  return (
    <aside aria-label="待办导航" className="app-sidebar todo-sidebar">
      <div className="todo-nav-scroll">
        {Object.entries(views).map(([id, label]) => {
          const count = id === "today" ? workspace.todayCount : workspace.groups[id].length;
          return (
            <button
              key={id}
              className="todo-nav"
              aria-current={current === id ? "page" : undefined}
              onClick={() => onChoose(id)}
            >
              <TodoIcon name={id} />
              <span>{label}</span>
              {count > 0 && <small>{count}</small>}
            </button>
          );
        })}
        <h3>清单</h3>
        {Array.from(
          workspace.folders.values(),
          ({ name, completed, items }, index) => {
            const progress = completed / (items.length + completed || 1);
            const id = `list:${name}`;
            return (
              <button
                key={id}
                className="todo-nav"
                title={name}
                aria-current={current === id ? "page" : undefined}
                onClick={() => onChoose(id)}
              >
                <i
                  className={`todo-disc color-${index % 2}`}
                  aria-hidden
                  style={{ "--progress": `${progress * 100}%` }}
                />
                <span>{name}</span>
                {items.length > 0 && <small>{items.length}</small>}
              </button>
            );
          },
        )}
      </div>
      <button
        type="button"
        disabled={disabled}
        className="todo-new-list"
        onClick={() => setCreating(true)}
      >
        <Plus size={16} aria-hidden />
        新建清单
      </button>
      {creating && (
        <NewList
          onCreate={onCreate}
          disabled={disabled}
          onClose={() => setCreating(false)}
        />
      )}
    </aside>
  );
}
