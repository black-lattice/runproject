import { useRef } from "react";
import { Check } from "lucide-react";
import { useTodoDay } from "@/hooks/useTodoDay";
import { PAGE_CONFIGS } from "@/config/routes";
import { useProductivityData } from "@/store/dataSync";
import { todoItems, toggleTrayTodo } from "@/utils/trayTodos";
import { isFinished } from "@/utils/taskModel";
import TodoComposer from "./TodoComposer";

export default function TodoPage() {
  const list = useRef(null);
  const { tasks, setTasks, syncStatus, refresh } = useProductivityData();
  const loading = syncStatus === "loading";
  const failed = syncStatus === "error";
  const now = useTodoDay();
  const items = loading ? [] : todoItems(tasks, now);

  return (
    <main className="todo-page h-full">
      <TodoComposer
        disabled={loading || failed}
        onAdd={(item) => {
          setTasks((current) => [item, ...current]);
          list.current.scrollTop = 0;
        }}
      />
      <section
        ref={list}
        className="todo-list"
        aria-label={PAGE_CONFIGS.welcome.title}
      >
        {loading && (
          <p role="status" className="text-muted-foreground">
            正在加载待办…
          </p>
        )}
        {failed && (
          <p role="alert" className="text-destructive">
            待办同步失败，修改可能还未保存。
            <button className="text-primary underline" onClick={refresh}>
              重试
            </button>
          </p>
        )}
        {items.length > 0 && (
          <ul aria-label="待办列表">
            {items.map((item) => {
              const done = Boolean(isFinished(item));
              return (
                <li key={item.id}>
                  <label className="todo-row">
                    <span className="todo-check">
                      <input
                        type="checkbox"
                        checked={done}
                        disabled={failed}
                        onChange={() =>
                          setTasks((current) =>
                            toggleTrayTodo(current, item.id),
                          )
                        }
                      />
                      <Check size={12} strokeWidth={3} aria-hidden="true" />
                    </span>
                    <span className={done ? "todo-text is-done" : "todo-text"}>
                      {item.title}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
