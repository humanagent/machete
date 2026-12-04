// Where Machete keeps its files: ~/Library/Application Support/Machete and ~/Library/Logs/Machete.log on macOS.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Context, Layer } from 'effect';

export interface AppPathsShape {
  readonly supportDir: string;
  readonly settingsFile: string;
  /** Copilot's context, as pasted. */
  readonly contextFile: string;
  readonly tokenFile: string;
  readonly clipboardFile: string;
  readonly snippetsFile: string;
  readonly calculatorFile: string;
  readonly screenshotFile: string;
  /** Each recording, one file per session, plus `index.json` listing them. */
  readonly sessionsDir: string;
  readonly logFile: string;
  /** Chromium's own data, kept apart from the app's files. */
  readonly chromiumDir: string;
}

export class AppPaths extends Context.Service<AppPaths, AppPathsShape>()('machete/AppPaths') {
  static readonly fromSupportDir = (
    supportDir: string,
    logFile = join(supportDir, 'Machete.log'),
  ): AppPathsShape => ({
    supportDir,
    settingsFile: join(supportDir, 'settings.json'),
    contextFile: join(supportDir, 'context.md'),
    tokenFile: join(supportDir, 'siwc.json'),
    clipboardFile: join(supportDir, 'clipboard.json'),
    snippetsFile: join(supportDir, 'snippets.json'),
    calculatorFile: join(supportDir, 'calculator.json'),
    screenshotFile: join(supportDir, 'screenshot.json'),
    sessionsDir: join(supportDir, 'sessions'),
    logFile,
    chromiumDir: join(supportDir, 'electron'),
  });

  static readonly system = (): AppPathsShape =>
    process.platform === 'darwin'
      ? AppPaths.fromSupportDir(
          join(homedir(), 'Library', 'Application Support', 'Machete'),
          join(homedir(), 'Library', 'Logs', 'Machete.log'),
        )
      : AppPaths.fromSupportDir(
          join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Machete'),
        );

  static readonly layer = Layer.sync(AppPaths, AppPaths.system);
  static readonly layerAt = (supportDir: string) =>
    Layer.succeed(AppPaths, AppPaths.fromSupportDir(supportDir));
}
