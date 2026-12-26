import { AlignLeft, Check } from "lucide-react";
import { dateKey, isFinished, taskLists } from "@/utils/taskModel";
import { planFor, plans } from "@/utils/todoWorkspace";
import { completedTime } from "@/utils/trayTodos";

function metadata(task, today, current) {
  if (isFinished(task)) {
    const completed = completedTime(task);
    if (!completed) return "";
    const date = new Date(completed);
    return dateKey(date) === today
      ? "今天"
      : `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  const list = taskLists(task)
    .filter((name) => name !== "收件箱")
    .join("、");
  const plan =
    task.date && task.date !== today ? task.date : plans[planFor(task, today)];
  const showPlan = current === "all" || current.startsWith("list:");
  return [
    showPlan || (task.date && task.date !== today) ? plan : "",
    task.time,
    showPlan ? "" : list,
  ]
    .filter(Boolean)
    .join(" · ");
}

export default function TodoRow({
  item,
  today,
  current,
  disabled,
  onEdit,
  onToggle,
}) {
  const done = Boolean(isFinished(item));
  const meta = metadata(item, today, current);
  return (
    <li className={done ? "todo-row is-done" : "todo-row"}>
      <label className="todo-check">
        <input
          type="checkbox"
          checked={done}
          disabled={disabled}
          aria-label={`${done ? "标为未完成" : "完成"}：${item.title}`}
          onChange={() => onToggle(item)}
        />
        <Check size={13} strokeWidth={2.8} aria-hidden />
      </label>
      <button
        type="button"
        className="todo-title"
        disabled={disabled}
        aria-label={`编辑：${item.title}`}
        onClick={() => onEdit(item)}
      >
        {item.title}
        {item.detail && <AlignLeft size={13} aria-hidden />}
      </button>
      {meta && (
        <span className="todo-meta" title={meta}>
          {meta}
        </span>
      )}
    </li>
  );
}
