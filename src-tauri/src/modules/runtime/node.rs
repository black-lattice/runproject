//! Resolve Node once per launch, using installed versions only. Discovery for
//! the project page never starts a shell, Node, or a project-supplied command.
use super::*;
use crate::modules::nvm_manager;
use std::fs;

pub(super) struct Node {
    pub bin: PathBuf,
    pub source: &'static str,
    pub version: Option<String>,
}

impl Node {
    pub fn describe(&self) -> Value {
        json!({"source": self.source, "version": self.version, "bin": self.bin})
    }

    fn at(bin: PathBuf, source: &'static str) -> Option<Self> {
        let executable_path = bin.join(format!("node{}", env::consts::EXE_SUFFIX));
        if !executable(&executable_path) {
            return None;
        }
        // Resolve e.g. Homebrew's Cellar symlink and fnm's multishell link.
        // Keep the original bin on Unix so sibling npm/corepack links still work.
        let file = executable_path.canonicalize().unwrap_or(executable_path);
        let source = if source == "PATH"
            && nvm_root().is_some_and(|p| bin.starts_with(&p) || file.starts_with(&p))
        {
            if cfg!(windows) {
                "nvm-windows"
            } else {
                "nvm"
            }
        } else if matches!(source, "PATH" | "系统目录")
            && (file.starts_with("/opt/homebrew/Cellar") || file.starts_with("/usr/local/Cellar"))
        {
            "Homebrew"
        } else {
            source
        };
        let version = file.ancestors().skip(1).take(3).find_map(|dir| {
            let version = dir.file_name()?.to_str()?.split('_').next()?;
            let [major, minor, patch] = version_parts(version)?.try_into().ok()?;
            Some(format!("v{major}.{minor}.{patch}"))
        });
        #[cfg(windows)]
        let bin = shell_path(file.parent()?);
        Some(Self {
            bin,
            source,
            version,
        })
    }
}

pub(crate) fn version_parts(value: &str) -> Option<Vec<u32>> {
    let value = value.strip_prefix('v').unwrap_or(value);
    if !value.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return None;
    }
    let parts: Vec<_> = value
        .split('.')
        .map(|s| s.parse::<u32>().ok())
        .collect::<Option<_>>()?;
    (parts.len() <= 3).then_some(parts)
}

pub(crate) fn nvm_root() -> Option<PathBuf> {
    #[cfg(windows)]
    let root = env::var_os("NVM_HOME").map(PathBuf::from);
    #[cfg(unix)]
    let root = env::var_os("NVM_DIR")
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(env::var_os("HOME")?).join(".nvm")));
    root.filter(|dir| dir.is_absolute())
}

fn fnm_roots() -> Vec<PathBuf> {
    if let Some(path) = env::var_os("FNM_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
    {
        return vec![path];
    }
    let mut dirs = Vec::new();
    #[cfg(windows)]
    for name in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(path) = env::var_os(name) {
            dirs.push(PathBuf::from(path).join("fnm"));
        }
    }
    #[cfg(unix)]
    {
        if let Some(base) = env::var_os("XDG_DATA_HOME") {
            dirs.push(PathBuf::from(base).join("fnm"));
        }
        if let Some(home) = env::var_os("HOME") {
            for name in [
                ".local/share/fnm",
                "Library/Application Support/fnm",
                ".fnm",
            ] {
                dirs.push(PathBuf::from(&home).join(name));
            }
        }
    }
    dirs
}

fn collect(nodes: &mut Vec<Node>, root: &Path, suffix: &str, source: &'static str) {
    for entry in fs::read_dir(root).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let Some(parts) = name
            .to_str()
            .and_then(version_parts)
            .filter(|v| v.len() == 3)
        else {
            continue;
        };
        if let Some(mut node) = Node::at(entry.path().join(suffix), source) {
            node.version = Some(format!("v{}.{}.{}", parts[0], parts[1], parts[2]));
            nodes.push(node);
        }
    }
}

pub(crate) fn installed_versions() -> Vec<(String, &'static str)> {
    installed()
        .into_iter()
        .filter_map(|n| Some((n.version?, n.source)))
        .collect()
}

pub(super) fn installed() -> Vec<Node> {
    let mut nodes = Vec::new();
    if let Some(root) = nvm_root() {
        #[cfg(unix)]
        collect(&mut nodes, &root.join("versions/node"), "bin", "nvm");
        #[cfg(windows)]
        collect(&mut nodes, &root, "", "nvm-windows");
    }
    for root in fnm_roots() {
        let suffix = if cfg!(windows) {
            "installation"
        } else {
            "installation/bin"
        };
        collect(&mut nodes, &root.join("node-versions"), suffix, "fnm");
    }
    nodes
}

pub(super) fn matching(nodes: Vec<Node>, version: &str) -> Option<Node> {
    let requested = match version {
        "node" | "stable" => Vec::new(),
        _ => version_parts(version)?,
    };
    let mut candidates = nodes
        .into_iter()
        .filter_map(|node| Some((version_parts(node.version.as_ref()?)?, node)))
        .filter(|(v, _)| v.starts_with(&requested))
        .collect::<Vec<_>>();
    // Prefer nvm over fnm when both supply the exact same version.
    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    candidates.into_iter().next().map(|(_, node)| node)
}

pub(crate) fn inherited_dirs() -> Vec<PathBuf> {
    env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|dir| dir.is_absolute())
        .map(|dir| shell_path(&dir))
        .collect()
}

#[cfg(unix)]
fn nvm_default(root: &Path) -> Option<String> {
    let mut alias = String::from("default");
    // Follow local nvm alias chains (e.g. default -> lts/* -> lts/jod).
    // Never ask nvm to fetch or evaluate anything while scanning a project.
    for _ in 0..8 {
        if alias.is_empty()
            || !Path::new(&alias)
                .components()
                .all(|part| matches!(part, std::path::Component::Normal(_)))
        {
            return None;
        }
        alias = fs::read_to_string(root.join("alias").join(alias))
            .ok()?
            .trim()
            .to_owned();
        if version_parts(&alias).is_some() || matches!(alias.as_str(), "node" | "stable") {
            return Some(alias);
        }
    }
    None
}

pub(super) fn system() -> Option<Node> {
    if let Some(node) = inherited_dirs()
        .into_iter()
        .find_map(|bin| Node::at(bin, "PATH"))
    {
        return Some(node);
    }
    // Finder and other GUI launchers often supply only the system PATH.
    #[cfg(unix)]
    if let Some(root) = nvm_root() {
        if let Some(default) = nvm_default(&root) {
            let mut nodes = Vec::new();
            collect(&mut nodes, &root.join("versions/node"), "bin", "nvm");
            if let Some(node) = matching(nodes, &default) {
                return Some(node);
            }
        }
    }
    for dir in fnm_roots() {
        let bin = dir.join(if cfg!(windows) {
            "aliases/default"
        } else {
            "aliases/default/bin"
        });
        if let Some(node) = Node::at(bin, "fnm") {
            return Some(node);
        }
    }
    #[cfg(unix)]
    for bin in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
        if let Some(node) = Node::at(bin.into(), "系统目录") {
            return Some(node);
        }
    }
    None
}

pub(super) fn resolve(version: Option<&str>) -> Result<Option<Node>, String> {
    let Some(version) = version.filter(|v| !matches!(*v, "" | "auto" | "system")) else {
        return Ok(system());
    };
    if let Some(node) = matching(installed(), version) {
        return Ok(Some(node));
    }
    if let Some((file, source)) = nvm_manager::lookup_node(version) {
        if let Some(node) = file
            .parent()
            .and_then(|p| Node::at(p.to_path_buf(), source))
        {
            return Ok(Some(node));
        }
    }
    Err(format!(
        "未找到项目所需的 Node {version}，请先安装或切换项目环境。"
    ))
}
