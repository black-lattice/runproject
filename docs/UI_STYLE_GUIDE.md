# 界面样式规范

项目管理、终端、待办、设置与托盘共用主题。主窗口标题栏高 42px，导航和工具按钮高 28px，上下各留 7px。保留 macOS 原生窗口控件和窗口拖动区，调整栏高时同步核对 `src-tauri/tauri.conf.json` 的 `trafficLightPosition`。主导航居中，只为当前页显示强调色底。

## 样式入口

- `src/styles/theme.css` 定义浅色、深色、强调色、文字层级和输入框样式。
- `src/styles/layout.css` 管理标题栏、主导航、侧栏分隔线、窄窗口抽屉和减少动态效果的偏好。
- `src/components/AppTheme.jsx` 同步系统外观、本机偏好和 Ant Design 配色。主窗口和托盘都要使用这一层。
- `src/hooks/useSidebar.js` 统一处理收起、展开、窄窗口和待办分栏。`src/components/SidebarLayout.jsx` 为各页的 `.app-sidebar` 提供宽度和拖动交互。
- 页面特有的布局保存在各页面或组件的 CSS 中，例如 `src/pages/welcome/todo.css` 和 `src/components/Terminal/terminal.css`。

## 配色与层级

| 用途 | Tailwind 或 CSS 变量 |
| --- | --- |
| 页面底色 | `bg-background` |
| 侧栏和标题栏 | `--sidebar`、`--chrome` |
| 轻量底色、悬停 | `bg-muted` |
| 正文、路径与次要信息 | `text-foreground`、`text-muted-foreground` |
| 操作、链接和选中状态 | `text-primary`、`bg-accent` |
| 成功、警告、错误 | `success`、`warning`、`destructive` |
| 分隔线 | `border-border` |

主要操作与危险操作分别使用 `text-primary-foreground` 和 `text-destructive-foreground` 保证对比度。状态图标、分类图标和终端输出可保留独立配色。

## 输入与排版

- 文本输入、搜索框和备注均无描边。聚焦时保留插入光标，可使用柔和底色或图标变色。输入框外层也不使用环形阴影或边框。按钮、链接和复选框保留键盘焦点提示。
- 内容用留白和字重分组。列表使用轻分隔线，阴影留给浮层和选中的分段按钮。
- 页面标题常用 24–27px，正文 14–15px，说明、分类与计数 12–13px。界面使用 `--font-sans`，代码和路径使用 `--font-mono`，终端使用系统等宽字体。
- 侧栏默认随窗口宽度变化，拖动右边缘后在本机记住宽度，双击分隔线恢复自适应。分隔线聚焦时可用左右方向键微调，Home 和 End 跳到宽度下限和上限。窗口不超过 670px 时仍使用抽屉，保留桌面宽度偏好。
- 操作区优先换行或收起文字，图标按钮提供可访问名称。

## 页面检查

运行 `node --test tests/*.test.js` 与 `npm run build`。检查深浅外观、强调色、窄窗口、输入法组合输入、待办撤销、脚本筛选和托盘切换。终端检查应覆盖活动会话、失效会话、退出后的标签清理和重新打开历史日志。
