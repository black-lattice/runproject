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
| Node.js environments | Use NVM / FNM integration to choose a Node.js version and package manager for each project |
| Built-in terminal | Open a terminal panel within the project page, use multiple sessions, or switch to the dedicated terminal page |
| Git and editors | View and switch Git branches, and open a project in an editor or file manager |
| To-dos | Click the plus button to add an item, the text to edit it, or the circle to mark it complete |
| MCP integration | Access local project, task, and script management from compatible MCP clients |
| Appearance | Choose a light or dark theme |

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

Running project scripts requires the appropriate Node.js environment and package manager on your computer. Configure NVM or FNM to switch Node.js versions per project.

## Get started

1. Open Project Management (项目管理) and select Add Workspace (添加工作区) to choose a directory containing your projects.
2. Select a project in the sidebar to see its scripts, Node.js version, package manager, and Git information.
3. Choose the required Node.js version and use a script's run button to start it.
4. Inspect status and logs in the run overview, stop or restart scripts as needed, and expand the terminal panel for further terminal work.
5. Add tags to workspaces, projects, and scripts to make them easier to find.
6. After editing `package.json`, use Refresh (刷新) in the project details to reload its information.

On the project management page, press `⌘/Ctrl + K` to search projects and commands, or `⌘/Ctrl + Shift + O` to add a workspace.

Workspaces import direct child folders, preserving folder names and non-Node projects. Selecting a directory with its own project manifest imports that project itself. To manage a project deeper in the directory tree, add its directory as a separate workspace. Node package names remain available as metadata.

## Manage to-dos

Open To-dos (待办) in the top bar. Click the plus button on the left to expand the input and shift the list to the right. Use Shift + Enter for a line break. Press Enter or click the return icon to add the item at the top of the list. The input closes automatically.

Click the text to edit it in place. Press Enter or click elsewhere to save, Shift + Enter to insert a line break, or Esc to cancel.

Click the circle to mark an item complete. Completed items appear with a strikethrough below unfinished items, most recent first. Click the circle again to return the item to its original position. You can also check or uncheck items in the tray.

In-app reminders require the application to remain running. No system notifications are sent after the app has fully quit.

## Connect an MCP client

Keep the desktop app running, then open Settings → MCP Service (设置 → MCP 服务) to check the service status and copy the connection configuration. Compatible clients can manage lists, tasks, workspaces, and project scripts.

See the [MCP guide](docs/MCP.md) for configuration and tool details (in Chinese). Keep connection tokens private and out of public repositories and screenshots.

## Usage notes

- “Running” means that the process is alive. Check its logs to determine whether a service is ready.
- Script run records last for the current app session. External Kitty sessions are not included in the run overview.
- Hiding the terminal panel keeps sessions alive. Closing a session ends its process; ended sessions do not restart automatically.
- Scripts execute in local project directories. Their behavior is defined by each project's `package.json`.

## Feedback

Report problems or suggest features through [GitHub Issues](https://github.com/black-lattice/runproject/issues).
