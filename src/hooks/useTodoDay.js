import { useEffect, useState } from "react";

// 跨过本地午夜，或从休眠和后台恢复时，重新判断旧版循环待办是否到期。
export function useTodoDay() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer;
    const refreshDay = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const midnight = new Date(current);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refreshDay, midnight.getTime() - current + 50);
    };
    refreshDay();
    window.addEventListener("focus", refreshDay);
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refreshDay);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);
  return now;
}
