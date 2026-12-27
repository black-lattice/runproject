use super::history::History;
use portable_pty::{CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::Path;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerminalConfig {
    pub cwd: String,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Clone)]
pub struct TerminalSession {
    pub master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    pub writer: Arc<Mutex<Box<dyn Write + Send>>>,
    pub child: Arc<Mutex<Option<Box<dyn portable_pty::Child + Send>>>>,
    pub buffer: Arc<Mutex<History>>,
    // Keep any private shell startup files until the interactive PTY closes.
    _startup: Option<Arc<tempfile::TempDir>>,
}

impl TerminalSession {
    pub fn new(config: TerminalConfig, database: &Path) -> Result<Self, String> {
        let (cmd, startup) = super::shell::build(database, Path::new(&config.cwd))?;
        let mut session = Self::spawn(config, cmd)?;
        session._startup = startup.map(Arc::new);
        Ok(session)
    }

    pub fn for_script(config: TerminalConfig, mut cmd: CommandBuilder) -> Result<Self, String> {
        cmd.env("RUNPROJECT_MANAGED_SCRIPT", "1");
        Self::spawn(config, cmd)
    }

    fn spawn(config: TerminalConfig, mut cmd: CommandBuilder) -> Result<Self, String> {
        let pty_system = portable_pty::native_pty_system();

        let pair = pty_system
            .openpty(PtySize {
                rows: config.rows,
                cols: config.cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("创建 PTY 失败: {}", e))?;

        cmd.cwd(crate::modules::runtime::shell_path(Path::new(&config.cwd)));
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("LANG", "en_US.UTF-8");

        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("获取 writer 失败: {}", e))?;

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("启动 shell 失败: {}", e))?;

        Ok(Self {
            master: Arc::new(Mutex::new(pair.master)),
            writer: Arc::new(Mutex::new(writer)),
            child: Arc::new(Mutex::new(Some(child))),
            buffer: Arc::new(Mutex::new(History::default())),
            _startup: None,
        })
    }

    pub fn write(&self, data: &[u8]) -> Result<(), String> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|e| format!("获取锁失败: {}", e))?;
        writer
            .write_all(data)
            .map_err(|e| format!("写入失败: {}", e))?;
        writer.flush().map_err(|e| format!("刷新失败: {}", e))?;
        Ok(())
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        let master = self
            .master
            .lock()
            .map_err(|e| format!("获取锁失败: {}", e))?;
        master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("调整大小失败: {}", e))?;
        Ok(())
    }

    // Serialize natural exit and manual close. Keep the handle available for
    // retries until wait/try_wait has actually reaped the process.
    pub fn reap(&self, terminate: bool) -> Result<bool, String> {
        let mut handle = self.child.lock().map_err(|e| e.to_string())?;
        let Some(child) = handle.as_mut() else {
            return Ok(true);
        };
        if child
            .try_wait()
            .map_err(|e| format!("检查终端进程失败: {e}"))?
            .is_none()
        {
            if !terminate {
                return Ok(false);
            }
            if let Err(error) = child.kill() {
                if child.try_wait().map_err(|e| e.to_string())?.is_none() {
                    return Err(format!("终止失败: {error}"));
                }
            } else {
                child.wait().map_err(|e| format!("等待终端退出失败: {e}"))?;
            }
        }
        *handle = None;
        Ok(true)
    }

    pub fn terminate(&self) -> Result<(), String> {
        self.reap(true).map(|_| ())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn natural_exit_and_manual_close_reap_the_child_once() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..3 {
            for manual in [false, true] {
                let mut cmd = CommandBuilder::new("/bin/sh");
                cmd.args(["-c", if manual { "exec sleep 30" } else { "exit 0" }]);
                let session = TerminalSession::spawn(
                    TerminalConfig {
                        cwd: dir.path().to_string_lossy().into_owned(),
                        rows: 24,
                        cols: 80,
                    },
                    cmd,
                )
                .unwrap();
                let pid = session
                    .child
                    .lock()
                    .unwrap()
                    .as_ref()
                    .unwrap()
                    .process_id()
                    .unwrap();
                if manual {
                    session.terminate().unwrap();
                } else {
                    let deadline = Instant::now() + Duration::from_secs(5);
                    while !session.reap(false).unwrap() {
                        assert!(Instant::now() < deadline);
                        std::thread::sleep(Duration::from_millis(10));
                    }
                }
                session.terminate().unwrap();
                assert!(session.child.lock().unwrap().is_none());
                // No uncollected child remains, even after another close races with the waiter.
                assert_eq!(
                    unsafe { libc::waitpid(pid as _, std::ptr::null_mut(), libc::WNOHANG) },
                    -1
                );
                assert_eq!(
                    std::io::Error::last_os_error().raw_os_error(),
                    Some(libc::ECHILD)
                );
            }
        }
    }
}
