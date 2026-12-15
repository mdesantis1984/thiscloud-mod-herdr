import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

export const PVRECORDER_VERSION = '1.2.9';
const PACKAGE = '@picovoice/pvrecorder-node';
export const INSTALL_COMMAND = `npm install --save-exact --legacy-peer-deps ${PACKAGE}@${PVRECORDER_VERSION}`;

// Looks for pvrecorder next to the plugin first (the plugin is loaded by path in every Gentle Shell
// home, so one install serves all of them), then in the agent's own npm root.
export function resolvePvRecorder({ pluginDir, agentDir }) {
  const roots = [resolve(pluginDir), join(agentDir, 'npm')];
  const problems = [];
  for (const root of roots) {
    try {
      const require = createRequire(join(root, 'package.json'));
      const version = require(`${PACKAGE}/package.json`).version;
      if (version !== PVRECORDER_VERSION) {
        problems.push(`${root}: found ${version}, requires ${PVRECORDER_VERSION}`);
        continue;
      }
      return { PvRecorder: require(PACKAGE).PvRecorder, root };
    } catch (error) {
      if (error?.code !== 'MODULE_NOT_FOUND') throw error;
      problems.push(`${root}: not installed`);
    }
  }
  throw new Error(
    `${PACKAGE} ${PVRECORDER_VERSION} not found.\n${problems.join('\n')}\nRun "npm run setup:voice" from the repository, or install manually:\ncd "${roots[0]}" && ${INSTALL_COMMAND}`,
  );
}
