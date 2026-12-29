import { CalendarDays, Circle, CircleCheck, Inbox, Layers, Moon, Star, Sun } from "lucide-react";

const icons = {
  inbox: Inbox,
  today: Star,
  day: Sun,
  night: Moon,
  later: CalendarDays,
  all: Layers,
  done: CircleCheck,
  folder: Circle,
};

export default function TodoIcon({ name, size = 16 }) {
  const Icon = icons[name];
  return <Icon className={`todo-icon icon-${name}`} size={size} aria-hidden />;
}
