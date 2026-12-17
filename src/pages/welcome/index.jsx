import { useRef } from "react";
import { useTodoDay } from "@/hooks/useTodoDay";
import { PAGE_CONFIGS } from "@/config/routes";
import { useProductivityData } from "@/store/dataSync";
import { renameTodo, todoItems, toggleTrayTodo } from "@/utils/trayTodos";
import TodoComposer from "./TodoComposer";
import TodoRow from "./TodoRow";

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
            {items.map((item) => (
              <TodoRow
                key={item.id}
                item={item}
                disabled={failed}
                onRename={(title) =>
                  setTasks((current) => renameTodo(current, item.id, title))
                }
                onToggle={() =>
                  setTasks((current) => toggleTrayTodo(current, item.id))
                }
              />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
