// Expose this setup-node installation via an isolated nvm layout. The next
// setup-node step installs the default PATH version for the restart test.
import { appendFileSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';

const { RUNNER_TEMP, GITHUB_ENV } = process.env;
if (!RUNNER_TEMP || !GITHUB_ENV) throw new Error('Run this script in a GitHub Actions job.');
if (!process.version.startsWith('v24.')) throw new Error('Expected Node 24 for the project fixture.');

const windows = process.platform === 'win32';
const root = mkdtempSync(join(RUNNER_TEMP, 'runproject-ci-node-'));
const bin = windows
  ? join(root, process.version)
  : join(root, 'versions', 'node', process.version, 'bin');
mkdirSync(dirname(bin), { recursive: true });
symlinkSync(dirname(process.execPath), bin, windows ? 'junction' : 'dir');
appendFileSync(GITHUB_ENV, [
  `${windows ? 'NVM_HOME' : 'NVM_DIR'}=${root}`,
  `RUNPROJECT_CI_PINNED_NODE=${process.version}`,
  '',
].join('\n'));
