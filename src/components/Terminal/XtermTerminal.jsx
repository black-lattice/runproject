import { useEffect, useRef, useState } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { invoke } from '@tauri-apps/api/core';
import { listen, emit } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { toast } from '@/hooks/use-toast';
import { useAppStore } from '@/store/useAppStore';
import { useAppAppearance } from '@/components/AppTheme';
import 'xterm/css/xterm.css';
import useTerminalViewport, { terminalTheme } from './useTerminalViewport';

const XtermTerminal = ({
	sessionId,
	cwd,
	existingSession = false,
	active = true,
	compact = false
}) => {
	const { isDark, fontSize: baseFontSize } = useAppAppearance();
	const fontSize = compact ? baseFontSize - 1 : baseFontSize;
	const containerRef = useRef(null);
	const terminalRef = useRef(null);
	const fitAddonRef = useRef(null);
	const closedRef = useRef(false);
	const [historyUnavailable, setHistoryUnavailable] = useState(false);
	const fitVisible = useTerminalViewport({ containerRef, terminalRef, fitAddonRef, sessionId, active, isDark, fontSize });

	// 字号只在创建时初始化，后续交给视口更新，避免重新挂载会话和重放日志。
	useEffect(() => {
		if (!containerRef.current) return;

		closedRef.current = false;
		setHistoryUnavailable(false);

		let unmounted = false;
		let unlistenOutput = null;
		let unlistenClose = null;
		let dataDisposable = null;
		let terminal = null;
		let fitAddon = null;
		const pendingChunks = [];
		const managed = sessionId.startsWith('script-');
		let backlogLoaded = false;
		const decoder = new TextDecoder();
		let nextOffset = 0;
		const COMMAND_DONE_MARKER = '__RUNPROJECT_CMD_DONE__:';
		const commandDoneRegex = /__RUNPROJECT_CMD_DONE__:(\d+):(\d+)/g;
		let markerCarry = '';

		const writeDecodedText = text => {
			if (!text) return;
			if (managed) { terminal?.write(text); return; }
			const combined = markerCarry + text;
			let carry = '';
			for (let i = combined.length - 1; i >= 0; i--) {
				const suffix = combined.slice(i);
				if (
					suffix.length < COMMAND_DONE_MARKER.length &&
					COMMAND_DONE_MARKER.startsWith(suffix)
				) {
					carry = suffix;
					break;
				}
			}
			const processable = combined.slice(0, combined.length - carry.length);
			const matches = [...processable.matchAll(commandDoneRegex)];
			if (matches.length) {
				matches.forEach(match => {
					const runId = Number(match[1]);
					const exitCode = Number(match[2]);
					emit('command-finished', { sessionId, runId, exitCode });
				});
			}
			const output = processable.replace(commandDoneRegex, '');
			markerCarry = carry;
			if (terminal && output) {
				terminal.write(output);
			}
		};

		const writeEncodedChunk = payload => {
			if (unmounted || !terminal) return;
			try {
				const indexed = Number.isSafeInteger(payload.offset);
				const decoded = atob(indexed ? payload.data : payload);
				const bytes = Uint8Array.from(decoded, c => c.charCodeAt(0));
				if (indexed) {
					// 历史快照可能已包含刚收到的事件。按字节位置衔接，交给 xterm 流式解码 UTF-8。
					const skip = Math.max(0, nextOffset - payload.offset);
					if (skip >= bytes.length) return;
					nextOffset = payload.offset + bytes.length;
					terminal.write(bytes.subarray(skip));
					return;
				}
				const text = decoder.decode(bytes, { stream: true });
				writeDecodedText(text);
			} catch (error) {
				console.error('解码输出失败:', error);
			}
		};

		// 纯文本网址和 OSC 8 超链接共用打开方式，悬停时显示实际目标。
		const isMac = /Mac/.test(navigator.platform);
		const linkHandler = {
			activate(event, url) {
				if (event.button !== 0 || !(isMac ? event.metaKey : event.ctrlKey)) return;
				if (terminal.hasSelection() || !/^https?:\/\//i.test(url)) return;
				openUrl(url).catch(() => {
					toast({ title: '无法在默认浏览器中打开链接', variant: 'destructive' });
				});
			},
			hover(_event, url) {
				terminal.element.title = `${isMac ? '⌘' : 'Ctrl'} + 单击打开 ${url}`;
			},
			leave() {
				terminal.element.removeAttribute('title');
			}
		};

		terminal = new Terminal({
			linkHandler,
			cursorBlink: true,
			fontSize,
			lineHeight: compact ? 1.35 : 1.45,
			minimumContrastRatio: 4.5,
			fontFamily: 'ui-monospace, Menlo, Monaco, monospace',
			theme: terminalTheme(containerRef.current, isDark),
			scrollback: 1000,
			cols: 80,
			rows: 24
		});

		fitAddon = new FitAddon();
		terminal.loadAddon(fitAddon);
		terminal.loadAddon(new WebLinksAddon(linkHandler.activate, linkHandler));
		terminal.open(containerRef.current);

		terminalRef.current = terminal;
		fitAddonRef.current = fitAddon;

		// 初始化会话
		const initSession = async () => {
			try {
				// 等待 DOM 完全渲染
				await new Promise(resolve => requestAnimationFrame(resolve));

				if (unmounted) return;

				// 调整终端大小
				const visible = fitVisible();

				// 创建或连接 PTY 会话
				const { cols, rows } = terminal;

				// 先建立输出监听，避免错过早期输出
				unlistenOutput = await listen(`terminal-output-${sessionId}`, event => {
					if (unmounted) return;
					if (!backlogLoaded) {
						pendingChunks.push(event.payload);
						return;
					}
					writeEncodedChunk(event.payload);
				});

				if (unmounted) { unlistenOutput(); return; }

				unlistenClose = await listen(`terminal-closed-${sessionId}`, () => {
					if (unmounted) return;
					closedRef.current = true;
					terminal.write('\r\n\x1b[33m[进程已退出]\x1b[0m\r\n');
				});
				if (unmounted) { unlistenClose(); return; }

				let sessionReady = true;
				if (!existingSession && !managed) {
					await invoke('create_terminal_session', {
						sessionId,
						config: { cwd, cols, rows }
					});
				} else {
					try {
						if (visible) await invoke('resize_terminal', { sessionId, cols, rows });
					} catch (error) {
						console.warn('调整已存在会话大小失败:', error);
					}
					// 调整尺寸失败并不代表会话已退出。仅在原生层确认后将终端转为只读。
					try {
						sessionReady = await invoke('ping_terminal_session', { sessionId }) !== false;
					} catch (error) {
						console.warn('检查终端状态失败:', error);
					}
				}

				if (unmounted || (closedRef.current && !managed)) return;
				if (!sessionReady) {
					closedRef.current = true;
					if (!managed) {
						terminal.write('\r\n\x1b[33m[会话已结束，请新建终端]\x1b[0m\r\n');
						return;
					}
				}

				if (unmounted) return;

				// 监听用户输入 - 必须在会话创建后立即注册
				dataDisposable = terminal.onData(data => {
					if (unmounted || closedRef.current) return;
					const encoded = btoa(
						String.fromCharCode(...new TextEncoder().encode(data))
					);
					invoke('write_to_terminal', { sessionId, data: encoded }).catch(
						console.error
					);

					if (!managed && data === '\x03') {
						const runningCommands =
							useAppStore.getState().runningCommands || {};
						const currentEntry = Object.values(runningCommands).find(
							item => item && item.id === sessionId
						);
						const runId = currentEntry ? currentEntry.runId : null;
						emit('command-interrupted', { sessionId, runId });
					}
				});

				try {
					const buffered = await invoke('get_terminal_buffer', { sessionId });
					if (unmounted) return;
					if (buffered) {
						writeEncodedChunk(buffered);
					}
				} catch (error) {
					if (unmounted) return;
					// 历史快照读取失败不影响后续实时输出，提示与原始日志分开显示。
					setHistoryUnavailable(true);
					console.warn('获取终端历史失败:', error);
				}

				backlogLoaded = true;
				while (pendingChunks.length > 0) {
					const chunk = pendingChunks.shift();
					writeEncodedChunk(chunk);
				}

			} catch (error) {
				if (unmounted) return;
				console.error('终端初始化失败:', error);
				terminal.write(`\r\n\x1b[31m错误: ${error}\x1b[0m\r\n`);
			}
		};

		void initSession();

		// 清理
		return () => {
			unmounted = true;

			if (dataDisposable) {
				try {
					dataDisposable.dispose();
				} catch (e) {
					console.warn('清理 dataDisposable 失败:', e);
				}
			}

			if (unlistenOutput) unlistenOutput();
			if (unlistenClose) unlistenClose();

			if (terminal) {
				try {
					terminal.dispose();
				} catch (e) {
					console.warn('清理终端失败:', e);
				}
			}

			// 清理 refs
			terminalRef.current = null;
			fitAddonRef.current = null;
			closedRef.current = false;
		};
	}, [sessionId, cwd, existingSession, compact]);

	return (
		<div className='flex h-full flex-col'>
			{historyUnavailable && <p className='term-log-warning' role='status'>历史输出读取失败</p>}
			<div
				ref={containerRef}
				className='terminal-surface w-full min-h-0 flex-1 overflow-hidden text-foreground'
			/>
		</div>
	);
};

export default XtermTerminal;
