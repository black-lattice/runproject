# RunProject

[简体中文](README.md) | **English**

RunProject is a desktop workspace for developers who work across multiple projects. It brings projects, package scripts, Node.js environments, terminals, and tasks into one place, making it easier to switch between frontend and Node.js projects.

## Screenshots

Browse workspaces, inspect project scripts, and choose a project environment. This screenshot uses a sample workspace.

![RunProject project management: workspaces, project details, and scripts](docs/screenshots/project-management.png)

<details>
<summary>View the to-do list</summary>

![RunProject to-do list](docs/screenshots/task-management.png)

</details>

## Features

| Feature | What you can do |
| --- | --- |
| Workspaces and projects | Scan directories for projects, organize them with tags, and find them with keywords or `#tags` |
| Package scripts | Run, stop, or restart scripts from `package.json`, and inspect their status and logs |
| Project environments | Choose npm, pnpm, Yarn, or Bun per project and use mise, NVM, or FNM |
| Built-in terminal | Open a terminal panel within the project page, use multiple sessions, or switch to the dedicated terminal page |
| Git and editors | View and switch Git branches, and open a project in an editor or file manager |
| To-dos | Organize tasks by day, evening, and list. Edit in place, undo a change, or switch to two columns |
| MCP integration | Access local project, task, and script management from compatible MCP clients |
| Appearance | Follow the system or choose light or dark mode, with five accent colors. Choose a base font size of 13–17 px (default 14 px) in Settings → Appearance to adjust all pages, the tray, and the built-in terminal. |

## Download and install

Visit [GitHub Releases](https://github.com/black-lattice/runproject/releases/latest) and choose a package for your system.

| Platform | Package |
| --- | --- |
| macOS Apple Silicon | DMG with `aarch64` in the filename |
| macOS Intel | DMG with `darwin_x64` in the filename |
| Windows 64-bit | EXE installer |
| Linux 64-bit | AppImage or DEB |

RunProject v0.1.12 and later require macOS 12 or newer on Mac. You can check for updates under Settings → About or let Sparkle check periodically. For a first install or an upgrade from v0.1.10 or earlier, download the DMG for your Mac.

macOS may show a security prompt for builds without Apple notarization. After verifying the source, allow the app in System Settings → Privacy & Security.

Install the runtime and package manager your scripts need. You can use Bun directly or let mise manage tools and environment variables.

## Get started

1. Open Project Management (项目管理) and select Add Workspace (添加工作区) to choose a directory containing your projects.
2. Select a project in the sidebar to see its scripts, environment, package manager, and Git information.
3. Keep automatic detection or choose an environment and a package manager, then use a script's run button to start it.
4. Check the latest result and logs for a built-in script in its row. Use Running (运行中) or Recently finished (最近结束) in the bottom bar to review runs across projects, stop scripts, or restart them.
5. Add tags to workspaces, projects, and scripts to make them easier to find.
6. After editing `package.json`, use Refresh (刷新) in the project details to reload its information.

The project page shows all scripts for the selected project. Filter by name, command, or tag. The tray lists tagged commands for quick access.

On the project management page, press `⌘/Ctrl + K` to search projects and commands, or `⌘/Ctrl + Shift + O` to add a workspace.

Workspaces import direct child folders, preserving folder names and non-Node projects. Selecting a directory with its own project manifest imports that project itself. To manage a project deeper in the directory tree, add its directory as a separate workspace. Node package names remain available as metadata.

### Try Bun and mise

Select `bun` from the package manager menu in project details and run the `dev` script to try `bun run dev`. RunProject saves the choice locally and leaves manifests and lockfiles unchanged. Select Auto (自动) to remove the override.

Use the + button in the project terminal or select a registered project root when opening a terminal. The new tab uses the same environment settings as the project's scripts. Check the version with `node -v`. After changing a setting, open a new tab or restart the script to apply it. Existing tabs keep their own environments.

- **Package manager** detection starts in the project and stops at the workspace root. In each directory, `packageManager` in `package.json` takes precedence over lockfiles, including `bun.lock` and `bun.lockb`. Automatic mode skips Node version switching when running Bun directly.
- **Environment** selection defaults to `mise exec` when mise is available and the project has a config such as `mise.toml` or `.mise.toml`, or a `.tool-versions` entry for Node or Bun. You can also choose mise or the system environment manually. Saved overrides take precedence.
- **First run** If mise reports an untrusted config, review it before running `mise trust` in the project directory. Run `mise install` there if required versions are missing. RunProject disables automatic tool installation.

## Manage to-dos

Open To-dos (待办) and press `N` or click Add (添加待办). Enter a title, add notes, and choose a time and list. In the title, Enter saves and Shift + Enter inserts a line break. Click an existing item to edit it or press Esc to cancel.

Today (今天) includes overdue tasks and plans for today and tonight. Use the bottom-right control to see the two groups side by side. Find unscheduled items in Inbox (收件箱) and browse open tasks across lists in All To-dos (全部待办).

After checking an item, use Undo or uncheck it in Completed (已完成). The tray supports quick entry and lists open items and items completed today.

In-app reminders require the application to remain running. No system notifications are sent after the app has fully quit.

## Connect an MCP client

Keep the desktop app running, then open Settings → MCP Service (设置 → MCP 服务) to check the service status and copy the connection configuration. Compatible clients can manage lists, tasks, workspaces, and project scripts.

See the [MCP guide](docs/MCP.md) for configuration and tool details (in Chinese). Keep connection tokens private and out of public repositories and screenshots.

## Usage notes

- “Running” means that the process is alive. Check its logs to determine whether a service is ready.
- Script run records last for the current app session. External Kitty sessions are not included in the run overview.
- Hiding the panel keeps sessions alive. Manually closing a running session ends its process. Shell tabs disappear when the shell exits.
- The built-in terminal checks every five seconds. Tabs stay open for about 15 seconds after success or a stop, and about a minute after failure. A lack of output never triggers cleanup.
- Reopen logs under Recently ended (最近结束) on the project page during the current app session. The selected history log stays open while you read it.
- Scripts execute in local project directories. Their behavior is defined by each project's `package.json`.

## Feedback

Report problems or suggest features through [GitHub Issues](https://github.com/black-lattice/runproject/issues).
