import { join } from 'node:path';

import typia from 'typia';

/** Run the packed consumer with the caller's Node options and temporary Firefox data on macOS. */
export function consumerEnv(env: NodeJS.ProcessEnv, consumerDir?: string): NodeJS.ProcessEnv {
  const child = { ...env };
  if (process.platform === 'darwin' && consumerDir !== undefined) {
    // Firefox consults the shared app-data directory even with a temporary profile.
    child['MOZ_APP_DATA'] ??= join(consumerDir, '.firefox-data');
    child['MOZ_LOCAL_APP_DATA'] ??= join(consumerDir, '.firefox-cache');
  }
  // ttsx 0.38 records [original, withPreloads] when installing its module hooks.
  const record = env['TTSX_NODE_OPTIONS_RECORD'];
  if (record !== undefined) {
    try {
      const options: unknown = JSON.parse(record);
      if (typia.is<[string, string]>(options) && options[1] === env['NODE_OPTIONS']) {
        child['NODE_OPTIONS'] = options[0];
      }
    } catch {
      // A value from another runner does not describe these Node options.
    }
  }
  return child;
}
