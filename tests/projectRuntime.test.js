import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveProjectRuntime } from '../src/utils/projectRuntime.js';
import { projectPreference, updateProjectPreference } from '../src/utils/projectModel.js';

const project = { name: 'web', packageName: '@demo/web', path: '/repo/web', packageManager: 'pnpm', nodeVersion: '22' };
const installed = ['v22.2.0', 'v22.10.0', 'v24.0.1'];
const tools = { packageManager: 'bun', bunAvailable: false, miseAvailable: true, miseConfig: 'mise.toml' };
const resolve = (preference = {}, detected = tools, target = project) =>
  resolveProjectRuntime(target, preference, detected, installed);

test('live project tools override stale scan data and mise can supply Bun', () => {
  const runtime = resolve();
  assert.equal(runtime.managerChoice, 'auto');
  assert.equal(runtime.packageManager, 'bun');
  assert.equal(runtime.environmentChoice, 'auto');
  assert.equal(runtime.environment, 'mise');
  assert.equal(runtime.missingBun, false);
  assert.equal(runtime.installableNode, null);
});

test('automatic mode respects direct Bun and the ordinary Node fallback without mise', () => {
  const unavailable = { ...tools, miseAvailable: false };
  const direct = resolve({}, unavailable);
  assert.equal(direct.environment, 'system');
  assert.equal(direct.missingBun, true);
  assert.equal(direct.installableNode, null);
  assert.equal(resolve({ packageManager: 'npm' }, unavailable).environment, 'v22.10.0');
  const cached = resolve({}, null);
  assert.equal(cached.packageManager, 'pnpm');
  assert.equal(cached.environment, 'v22.10.0');
  assert.equal(cached.installableNode, null);
});

test('explicit versions, system or mise take precedence and missing tools stay visible', () => {
  assert.equal(resolve({ nodeVersion: 'system' }).environment, 'system');
  assert.equal(resolve({ nodeVersion: 'v24.0.1' }).environment, 'v24.0.1');
  const manual = resolve({ nodeVersion: 'mise' }, { ...tools, miseConfig: null, miseAvailable: false });
  assert.equal(manual.environment, 'mise');
  assert.equal(manual.missingMise, true);
  assert.equal(manual.missingBun, false);
  const removed = resolve({}, { ...tools, miseConfig: null }, { ...project, miseConfig: '.mise.toml' });
  assert.equal(removed.environment, 'system');
});

test('installation is offered only for missing Node versions, never Bun or environment choices', () => {
  const manual = { packageManager: 'yarn', nodeVersion: '18.20.0' };
  assert.equal(resolve(manual).installableNode, '18.20.0');
  assert.equal(resolve({ nodeVersion: '18.20.0' }).installableNode, null);
  for (const version of ['auto', 'system', 'mise', '>=18', 'lts/*', 'v22.2.0']) {
    assert.equal(resolve({ ...manual, nodeVersion: version }).installableNode, null);
  }
  for (const version of ['auto', 'mise']) {
    assert.equal(resolve({}, null, { ...project, nodeVersion: version }).environment, 'system');
  }
});

test('reset only removes the chosen override and keeps the editor and legacy preferences', () => {
  const oldKey = '@demo/web_/repo/web';
  const legacy = { [oldKey]: { editor: 'cursor', nodeVersion: '18' } };
  const withBun = updateProjectPreference(project, legacy, 'packageManager', 'bun');
  const withMise = updateProjectPreference(project, withBun, 'nodeVersion', 'mise');
  assert.equal(projectPreference(project, withMise).packageManager, 'bun');
  const autoVersion = updateProjectPreference(project, withMise, 'nodeVersion', 'auto');
  assert.equal(projectPreference(project, autoVersion).packageManager, 'bun');
  const autoBoth = updateProjectPreference(project, autoVersion, 'packageManager', 'auto');
  const preference = projectPreference(project, autoBoth);
  assert.equal(preference.editor, 'cursor');
  assert.equal('nodeVersion' in preference, false);
  assert.equal('packageManager' in preference, false);
  assert.deepEqual(autoBoth[oldKey], { editor: 'cursor', nodeVersion: '18' });
});

test('automatic mode leaves package engine constraints to the package manager', () => {
  for (const nodeVersion of ['>=18', '20.x', '^18.5.0 || >=20', '*']) {
    assert.equal(resolve({}, null, { ...project, nodeVersion }).environment, 'system');
  }
  assert.equal(resolve({}, null, { ...project, nodeVersion: 'lts/*' }).environment, 'lts/*');
});

test('live Node settings replace or clear the cached version without overriding a pin', () => {
  const live = { packageManager: 'pnpm', miseConfig: null, nodeVersion: '24' };
  assert.equal(resolve({}, live).environment, 'v24.0.1');
  assert.equal(resolve({}, { ...live, nodeVersion: null }).environment, 'system');
  assert.equal(resolve({ nodeVersion: '20' }, live).environment, '20');
});

test('automatic and system modes show the effective Node and its source without changing the choice', () => {
  const defaultNode = { source: 'nvm', version: 'v22.14.0', bin: '/nvm/versions/node/v22.14.0/bin' };
  const nodeInstallations = [{ version: 'v24.1.0', source: 'fnm', bin: '/fnm/node-versions/v24.1.0/installation/bin' }];
  const live = { packageManager: 'npm', nodeVersion: null, defaultNode, nodeInstallations };
  for (const choice of ['auto', 'system']) {
    const result = resolve({ nodeVersion: choice }, live);
    assert.equal(result.environmentChoice, choice);
    assert.equal(result.environment, 'system');
    assert.equal(result.resolvedNode, defaultNode);
    assert.equal(result.environmentSource, '系统默认');
    assert.equal(result.installableNode, null);
  }
  const pin = resolve({ nodeVersion: '24' }, live);
  assert.equal(pin.environment, 'v24.1.0');
  assert.equal(pin.resolvedNode, nodeInstallations[0]);
  assert.equal(pin.environmentSource, '手动指定');
  assert.equal(pin.installableNode, null);
  assert.equal(resolve({ packageManager: 'bun' }, live).resolvedNode, null);
  assert.equal(resolve({ nodeVersion: 'mise' }, live).resolvedNode, null);
});
