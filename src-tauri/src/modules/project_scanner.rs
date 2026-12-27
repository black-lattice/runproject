use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

const IGNORED_DIRECTORIES: &[&str] = &[
    ".git",
    ".next",
    ".turbo",
    "build",
    "coverage",
    "dist",
    "node_modules",
    "target",
    "vendor",
];

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub name: String,
    pub path: String,
    pub node_version: Option<String>,
    pub package_manager: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mise_config: Option<String>,
    pub commands: Vec<ProjectCommand>,
    pub project_type: String,
    pub package_name: Option<String>,
    pub metadata_error: Option<String>,
}

#[derive(Default)]
pub struct ProjectTools {
    pub node_version: Option<String>,
    pub package_manager: String,
    pub mise_config: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectCommand {
    pub name: String,
    pub script: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub path: String,
    pub name: String,
    pub projects: Vec<Project>,
}

fn read_project(path: &Path, workspace_root: &Path) -> Result<Project, String> {
    if !path.exists() {
        return Err(format!("项目路径不存在: {}", path.display()));
    }
    if !path.is_dir() {
        return Err(format!("项目路径不是目录: {}", path.display()));
    }

    let package_json_path = path.join("package.json");
    let project_type = detect_project_type(path);
    let is_node = project_type == "node";
    let tools = detect_project_tools(path, Some(workspace_root));
    let mut metadata_error = None;
    let content = if is_node {
        match fs::read_to_string(&package_json_path).and_then(|s| {
            serde_json::from_str::<serde_json::Value>(&s)
                .map(|_| s)
                .map_err(std::io::Error::other)
        }) {
            Ok(s) => Some(s),
            Err(e) => {
                metadata_error = Some(format!("package.json 无法读取或解析：{e}"));
                None
            }
        }
    } else {
        None
    };
    let package_name = content
        .as_ref()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
        .and_then(|v| v["name"].as_str().map(str::to_owned));
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("unknown")
        .to_owned();

    Ok(Project {
        name,
        path: path.to_string_lossy().to_string(),
        node_version: tools.node_version,
        package_manager: tools.package_manager,
        mise_config: tools.mise_config,
        commands: content.as_deref().map(extract_scripts).unwrap_or_default(),
        project_type: project_type.into(),
        package_name,
        metadata_error,
    })
}

fn detect_project_type(path: &Path) -> &'static str {
    for (marker, kind) in [
        ("package.json", "node"),
        ("Package.swift", "swift"),
        ("Cargo.toml", "rust"),
        ("go.mod", "go"),
        ("pyproject.toml", "python"),
        ("requirements.txt", "python"),
        ("CMakeLists.txt", "cmake"),
    ] {
        if path.join(marker).is_file() {
            return kind;
        }
    }
    for entry in fs::read_dir(path).into_iter().flatten().flatten() {
        match entry.path().extension().and_then(|s| s.to_str()) {
            Some("xcodeproj" | "xcworkspace") => return "swift",
            Some("sln" | "csproj") => return "dotnet",
            _ => (),
        }
    }
    "directory"
}

fn package_manager_in_dir(dir: &Path) -> Option<String> {
    if let Ok(content) = fs::read_to_string(dir.join("package.json")) {
        if let Ok(package_json) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(value) = package_json
                .get("packageManager")
                .and_then(|value| value.as_str())
            {
                let name = value.split('@').next().unwrap_or_default();
                if matches!(name, "npm" | "pnpm" | "yarn" | "bun") {
                    return Some(name.to_string());
                }
            }
        }
    }

    if dir.join("bun.lock").is_file() || dir.join("bun.lockb").is_file() {
        Some("bun".to_string())
    } else if dir.join("pnpm-lock.yaml").exists() {
        Some("pnpm".to_string())
    } else if dir.join("yarn.lock").exists() {
        Some("yarn".to_string())
    } else if dir.join("package-lock.json").exists() || dir.join("npm-shrinkwrap.json").exists() {
        Some("npm".to_string())
    } else {
        None
    }
}

fn visit_ancestors<T>(
    dir: &Path,
    boundary: &Path,
    detect: impl Fn(&Path) -> Option<T>,
) -> Option<T> {
    let mut current = Some(dir);

    while let Some(path) = current {
        if let Some(value) = detect(path) {
            return Some(value);
        }
        if path == boundary {
            break;
        }
        current = path.parent().filter(|parent| parent.starts_with(boundary));
    }

    None
}

fn mise_config_in_dir(dir: &Path) -> Option<String> {
    // Only identify a marker here. mise resolves the actual merged environment at launch.
    for file in [
        ".mise.local.toml",
        "mise.local.toml",
        "mise/config.local.toml",
        ".mise/config.local.toml",
        ".config/mise.local.toml",
        ".config/mise/mise.local.toml",
        ".config/mise/config.local.toml",
        ".mise.toml",
        "mise.toml",
        "mise/config.toml",
        ".mise/config.toml",
        ".config/mise.toml",
        ".config/mise/mise.toml",
        ".config/mise/config.toml",
    ] {
        if dir.join(file).is_file() {
            return Some(file.to_owned());
        }
    }

    let versions = dir.join(".tool-versions");
    if !versions.is_file() {
        return None;
    }
    let content = fs::read_to_string(versions).ok()?;
    let relevant = content.lines().any(|line| {
        let mut fields = line
            .split('#')
            .next()
            .unwrap_or_default()
            .split_whitespace();
        matches!(fields.next(), Some("node" | "nodejs" | "bun")) && fields.next().is_some()
    });
    relevant.then(|| ".tool-versions".to_owned())
}

fn workspace_boundary<'a>(dir: &'a Path, workspace: Option<&'a Path>) -> &'a Path {
    workspace
        .filter(|root| !root.as_os_str().is_empty() && dir.starts_with(root))
        .unwrap_or(dir)
}

pub fn detect_project_tools(dir: &Path, workspace: Option<&Path>) -> ProjectTools {
    if !dir.join("package.json").is_file() {
        return ProjectTools::default();
    }
    let boundary = workspace_boundary(dir, workspace);
    ProjectTools {
        node_version: detect_node_version_within(dir, boundary),
        package_manager: visit_ancestors(dir, boundary, package_manager_in_dir)
            .unwrap_or_else(|| "npm".to_owned()),
        mise_config: visit_ancestors(dir, boundary, mise_config_in_dir),
    }
}

// A semver range is a compatibility constraint, not an argument to nvm use.
// Keep aliases such as lts/* from .nvmrc intact, including for cached projects.
pub fn is_node_range(value: &str) -> bool {
    value.contains(['<', '>', '=', '^', '~', '|', ' '])
        || value == "*"
        || value.split('.').any(|part| matches!(part, "x" | "X" | "*"))
}

fn node_version_in_dir(dir: &Path) -> Option<String> {
    for file_name in [".nvmrc", ".node-version"] {
        if let Ok(content) = fs::read_to_string(dir.join(file_name)) {
            let version = content.trim();
            if !version.is_empty() {
                return Some(version.to_string());
            }
        }
    }

    if let Ok(content) = fs::read_to_string(dir.join("package.json")) {
        if let Ok(package_json) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(version) = package_json
                .get("volta")
                .and_then(|volta| volta.get("node"))
                .and_then(|version| version.as_str())
            {
                return Some(version.to_string());
            }

            if let Some(version) = package_json
                .get("engines")
                .and_then(|engines| engines.get("node"))
                .and_then(|version| version.as_str())
                .filter(|version| !is_node_range(version))
            {
                return Some(version.to_string());
            }
        }
    }

    None
}

fn detect_node_version_within(dir: &Path, boundary: &Path) -> Option<String> {
    visit_ancestors(dir, boundary, node_version_in_dir)
}

pub fn extract_scripts(package_json_content: &str) -> Vec<ProjectCommand> {
    if let Ok(package_json) = serde_json::from_str::<serde_json::Value>(package_json_content) {
        if let Some(scripts) = package_json
            .get("scripts")
            .and_then(|value| value.as_object())
        {
            return scripts
                .iter()
                .filter_map(|(name, script)| {
                    script.as_str().map(|value| ProjectCommand {
                        name: name.clone(),
                        script: value.to_string(),
                    })
                })
                .collect();
        }
    }

    Vec::new()
}

fn should_skip_directory(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.starts_with('.') || IGNORED_DIRECTORIES.contains(&name))
        .unwrap_or(false)
}

pub fn scan_workspace(workspace_path: &str) -> Result<Vec<Project>, String> {
    let workspace_dir = PathBuf::from(workspace_path);

    if !workspace_dir.exists() {
        return Err(format!("工作区路径不存在: {}", workspace_path));
    }
    if !workspace_dir.is_dir() {
        return Err(format!("路径不是目录: {}", workspace_path));
    }

    let mut projects = Vec::new();
    if detect_project_type(&workspace_dir) != "directory" {
        // A user may select a project itself rather than its parent workspace.
        projects.push(read_project(&workspace_dir, &workspace_dir)?);
    } else {
        for entry in fs::read_dir(&workspace_dir).map_err(|e| format!("读取工作区失败：{e}"))?
        {
            let entry = entry.map_err(|e| e.to_string())?;
            if entry.file_type().map_err(|e| e.to_string())?.is_dir()
                && !should_skip_directory(&entry.path())
            {
                projects.push(read_project(&entry.path(), &workspace_dir)?);
            }
        }
    }
    projects.sort_by(|left, right| {
        left.path
            .to_lowercase()
            .cmp(&right.path.to_lowercase())
            .then_with(|| left.path.cmp(&right.path))
    });
    Ok(projects)
}

pub fn scan_project(project_path: &str, workspace_path: Option<&str>) -> Result<Project, String> {
    let path = Path::new(project_path);
    read_project(
        path,
        workspace_boundary(path, workspace_path.map(Path::new)),
    )
}

#[cfg(test)]
mod tests;
