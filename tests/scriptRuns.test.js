import test from 'node:test';
import assert from 'node:assert/strict';
import { findRunProject, runMatchesProject, runProjectPaths, createRunRefresh, isActiveRun, runStatusLabel, runDuration, runTerminalUrl } from '../src/utils/scriptRuns.js';
import { commandRun, commandState, projectRunIndex } from '../src/components/ProjectDetails/commandRuns.js';

test('脚本行优先展示待同步及处理中，外部终端仅展示运行状态', () => {
  const run = { status: 'running' };
  assert.deepEqual(commandState(run, true, 'stop'), { result: 'busy', status: '停止中' });
  assert.deepEqual(commandState(run, true, 'restart'), { result: 'busy', status: '重启中' });
  assert.deepEqual(commandState(run, true, 'stop', '断开'), { result: 'stale', status: '待同步' });
  assert.deepEqual(commandState(undefined, true), { result: 'running', status: '运行中' });
  assert.deepEqual(commandState({status: 'failed'}), { result: 'failed', status: '执行失败' });
});

test('脚本行只关联当前项目最新结果，保留软链接路径和活动进程优先级', () => {
  const command = { name: 'dev', script: 'vite' };
  const first = { command, project: { path: '/real', sourcePaths: ['/alias'] }, status: 'succeeded', startedAt: 10 };
  const failure = { ...first, status: 'failed', startedAt: 15 };
  const other = { ...first, project: { path: '/other' }, startedAt: 20 };
  const index = projectRunIndex([failure, other, first], '/alias');
  assert.equal(commandRun(index, command), failure);
  assert.equal(commandRun(index, { ...command, script: 'vite --host' }), undefined);
  assert.equal(commandRun(index, command, true), undefined);
  const live = { ...first, status: 'running' };
  for (const runs of [[live, failure], [failure, live]]) {
    assert.equal(commandRun(projectRunIndex(runs, '/real'), { ...command, script: 'next dev' }, true), live);
  }
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

test('a late snapshot is serialized before a new event refresh', async () => {
  const first = deferred();
  let calls = 0;
  const snapshots = [];
  const refresh = createRunRefresh({
    read: () => ++calls === 1 ? first.promise : Promise.resolve([{ id: 'new', status: 'running' }]),
    onData: data => snapshots.push(data), onError: error => assert.fail(error),
  });
  const pending = refresh.refresh();
  refresh.refresh();
  refresh.refresh();
  assert.equal(calls, 1);
  first.resolve([{ id: 'old', status: 'stopped' }]);
  await pending;
  assert.equal(calls, 2);
  assert.deepEqual(snapshots.at(-1), [{ id: 'new', status: 'running' }]);
});

test('IPC failure preserves the last snapshot and a later refresh recovers', async () => {
  let fail = false, snapshot = [], error = null;
  const refresh = createRunRefresh({
    read: async () => { if (fail) throw new Error('IPC unavailable'); return [{ id: 'live', status: 'running' }]; },
    onData: data => { snapshot = data; error = null; }, onError: value => { error = value; },
  });
  await refresh.refresh();
  fail = true;
  await refresh.refresh();
  assert.equal(snapshot[0].id, 'live');
  assert.match(error, /IPC unavailable/);
  fail = false;
  await refresh.refresh();
  assert.equal(error, null);
});

test('disposal prevents a pending query from publishing after cleanup', async () => {
  const read = deferred();
  const refresh = createRunRefresh({ read: () => read.promise, onData: () => assert.fail('stale update'), onError: () => assert.fail('stale error') });
  const pending = refresh.refresh();
  refresh.dispose();
  read.resolve([]);
  await pending;
  await refresh.refresh();
});

test('restart remains active while its old process has exited; finished durations freeze', () => {
  const run = { status: 'stopped', restartPending: true, startedAt: 1000, endedAt: 62000 };
  assert.equal(isActiveRun(run), true);
  assert.equal(runStatusLabel(run), '重启中');
  assert.equal(runDuration(run, 900000), '1 分 1 秒');
  assert.equal(isActiveRun({ ...run, restartPending: false }), false);
  assert.equal(runStatusLabel({ status: 'failed' }), '执行失败');
});

test('log navigation identifies an execution and preserves special characters in paths', () => {
  const url = runTerminalUrl({ id: 'script-42', project: { name: '前端 & 后端', path: '/work/中文 项目#1' }, command: { name: 'dev:local' } });
  const parsed = new URL(url, 'http://localhost');
  assert.equal(parsed.pathname, '/terminal');
  assert.equal(parsed.searchParams.get('sessionId'), 'script-42');
  assert.equal(parsed.searchParams.get('cwd'), '/work/中文 项目#1');
  assert.equal(parsed.searchParams.get('title'), '前端 & 后端-dev:local');
});

test('run navigation prefers the original alias and can fall back to another registered path', () => {
  const run = { project: { path: '/real', sourcePath: '/link', sourcePaths: ['/real', '/other', '/link'] } };
  const paths = runProjectPaths(run.project);
  assert.deepEqual(paths, ['/link', '/real', '/other']);
  for (const path of paths) assert.ok(runMatchesProject(run, path));
  assert.equal(runMatchesProject(run, '/elsewhere'), false);
  const primary = { path: '/link' }, other = { path: '/other' };
  assert.equal(findRunProject([{ projects: [other, primary] }], run), primary);
  assert.equal(findRunProject([{ projects: [other] }], run), other);
  assert.equal(findRunProject([], run), null);
});
