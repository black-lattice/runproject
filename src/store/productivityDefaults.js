const introductions = [
  [
    "创建你的第一个任务",
    "新手入门",
    "在任务列表上方输入标题，按回车创建。可以输入“明天下午3点开会”，自动识别日期与时间。",
  ],
  [
    "用清单整理工作和生活",
    "新手入门",
    "点击清单旁的加号创建清单。在任务详情中选择所属清单，或通过清单菜单重命名、删除清单。",
  ],
  [
    "安排日历与时间线",
    "计划安排",
    "日历支持月、周、日和议程。点击日期旁的加号创建任务，拖动任务或使用任务菜单调整计划；未安排任务单独展示。",
  ],
  [
    "用四象限区分重要和紧急",
    "计划安排",
    "拖动任务或使用移动菜单选择象限。重要性与紧急性独立保存，已结束任务不会混入待办象限。",
  ],
  [
    "在看板中追踪进度",
    "计划安排",
    "看板按照待处理、进行中、已完成和已放弃分列。可以拖动任务调整状态，也可通过任务菜单操作。",
  ],
  [
    "搜索任务与添加标签",
    "查找与协作工具",
    "点击搜索或按 Cmd/Ctrl+K，跨清单查找标题、备注与标签。在任务详情添加标签后，可通过侧栏筛选。",
  ],
  [
    "把任务拆成可完成的步骤",
    "查找与协作工具",
    "在详情底部添加子任务；分别勾选完成，编辑标题或删除。子任务不会因为完成而消失。",
  ],
  [
    "通过 MCP 连接 AI 工具",
    "查找与协作工具",
    "桌面应用运行时提供本地 MCP 服务。点击左下角 MCP 图标查看配置，可管理清单、任务、项目和脚本执行。",
  ],
];
const seedTasks = introductions.map(([title, section, detail], index) => ({
  id: index + 1,
  title,
  section,
  detail,
  date: "",
  time: "",
  list: "👋欢迎",
  priority: "无",
  done: false,
  status: "pending",
  tags: ["欢迎"],
  reminder: "",
  repeat: "",
  subtasks: [],
}));

// 旧版引导项教的是已移除的操作。仅在展示时跳过原样的示例，用户改过的记录照常保留。
export function isLegacyIntroduction(task) {
  if (typeof task.id !== "number") return false;
  const sample = seedTasks[task.id - 1];
  if (!sample || task.list !== sample.list || task.detail !== sample.detail)
    return false;
  return Object.entries(task).every(([key, value]) =>
    key === "deleted"
      ? !value
      : JSON.stringify(value) === JSON.stringify(sample[key]),
  );
}
