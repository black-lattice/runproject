import { CircleCheck, FolderOpen, Settings, SquareTerminal } from "lucide-react";

export const PAGE_CONFIGS = {
  projects: {
    id: "projects",
    path: "/projects",
    title: "项目管理",
    icon: FolderOpen,
    closable: false,
    fixed: true,
  },
  terminal: {
    id: "terminal",
    path: "/terminal",
    title: "终端",
    icon: SquareTerminal,
    closable: false,
    fixed: true,
  },
  welcome: {
    id: "welcome",
    path: "/welcome",
    title: "待办",
    icon: CircleCheck,
    closable: false,
    fixed: true,
  },
  settings: {
    id: "settings",
    path: "/settings",
    title: "设置",
    icon: Settings,
    closable: false,
    fixed: true,
  },
};
