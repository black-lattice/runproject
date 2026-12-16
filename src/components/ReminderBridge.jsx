import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PAGE_CONFIGS } from "@/config/routes";
import { useProductivityData } from "@/store/dataSync";
import {
  newReminders,
  reminderSnapshot,
  claimReminderNotifications,
  watchReminderClock,
} from "@/utils/taskReminders";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";

// Lives beside the router, so task reminders continue when another page is open.
export default function ReminderBridge() {
  const { tasks, setTasks, syncStatus } = useProductivityData();
  const [now, setNow] = useState(Date.now);
  const { toast } = useToast();
  const navigate = useNavigate();
  useEffect(() => watchReminderClock(setNow), []);
  useEffect(() => {
    if (document.hidden || ["loading", "error", "saving"].includes(syncStatus))
      return;
    const keys = reminderSnapshot(newReminders(tasks, Date.now()));
    if (!keys.size) return;
    let due = [];
    // The external store updater is synchronous. Recheck against its current
    // snapshot so replayed effects or a concurrent edit cannot claim twice.
    setTasks((current) => {
      const claimed = claimReminderNotifications(current, keys, Date.now());
      due = claimed.notifications;
      return claimed.tasks;
    });
    if (!due.length) return;
    toast({
      title: due.length === 1 ? "待办到期提醒" : `${due.length} 个待办到期`,
      description: (
        <span className="block max-h-40 overflow-y-auto break-words">
          {due.map((task) => task.title).join("、")}
        </span>
      ),
      action: (
        <ToastAction
          altText="查看待办"
          onClick={() => navigate(PAGE_CONFIGS.welcome.path)}
        >
          查看
        </ToastAction>
      ),
    });
  }, [tasks, now, syncStatus, setTasks, toast, navigate]);
  return null;
}
