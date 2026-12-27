export const packageManagers = ['npm', 'pnpm', 'yarn', 'bun'];
const nodeVersion = /^v?\d+(?:\.\d+){0,2}$/;

// Older workspace snapshots may still have engines.node ranges in nodeVersion.
const isNodeRange = value => /[<>=^~| ]|(?:^|\.)[xX*](?:\.|$)/.test(value);

// A short .nvmrc such as "22" can refer to several installed patch versions.
function matchingVersion(target, installed) {
  if (!nodeVersion.test(target)) return target;
  const parts = target.replace(/^v/, '').split('.');
  return installed
    .filter(version => {
      const candidate = version.replace(/^v/, '').split('.');
      return parts.every((part, index) => part === candidate[index]);
    })
    .sort((a, b) => b.replace(/^v/, '').localeCompare(a.replace(/^v/, ''), 'en', { numeric: true }))[0] || target;
}

// Keep the choice separate from the automatic result. A detected version must
// never turn into a pinned version when switching projects or refreshing tools.
export function resolveProjectRuntime(project, preference, detected, installed) {
  const detectedManager = detected?.packageManager || project.packageManager || 'npm';
  const managerChoice = preference.packageManager || 'auto';
  const packageManager = managerChoice === 'auto' ? detectedManager : managerChoice;
  const miseConfig = detected ? detected.miseConfig : project.miseConfig;
  const environmentChoice = preference.nodeVersion || 'auto';
  const projectNode = detected && 'nodeVersion' in detected ? detected.nodeVersion : project.nodeVersion;
  const installations = detected?.nodeInstallations ?? [];
  const versions = detected?.nodeInstallations
    ? [...new Set(installations.map(item => item.version).filter(Boolean))]
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    : installed;
  let automatic = 'system';
  if (miseConfig && detected?.miseAvailable) {
    automatic = 'mise';
  } else if (packageManager !== 'bun' && projectNode && !isNodeRange(projectNode) && !['mise', 'auto'].includes(projectNode)) {
    automatic = matchingVersion(projectNode, versions);
  }
  const environment = environmentChoice === 'auto' ? automatic : matchingVersion(environmentChoice, versions);
  const missingBun = packageManager === 'bun' && environment !== 'mise' && detected?.bunAvailable === false;
  const missingMise = environment === 'mise' && detected?.miseAvailable === false;
  const installableNode = packageManager !== 'bun' && nodeVersion.test(environment)
    && !versions.includes(environment) ? environment : null;
  const resolvedNode = environment === 'system'
    ? packageManager === 'bun' ? null : detected?.defaultNode ?? null
    : installations.find(item => item.version === environment) ?? null;
  const environmentSource = environment === 'mise' ? miseConfig || 'mise'
    : environmentChoice !== 'auto' && environment !== 'system' ? '手动指定'
    : environment !== 'system' ? '项目配置' : '系统默认';

  return {
    detectedManager, managerChoice, packageManager,
    automatic, environmentChoice, environment, installableNode,
    resolvedNode, environmentSource, versions,
    miseConfig, miseAvailable: detected?.miseAvailable, missingBun, missingMise,
  };
}
