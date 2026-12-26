// What the Settings window shows, from the apps' manifests: plain data, drawn by its renderer.
import type { AppManifest, Setting } from './app';
import { HOTKEYS, type HotkeyInfo } from './hotkeys';

export type Row =
  | { readonly row: 'setting'; readonly field: string; readonly setting: Setting }
  | { readonly row: 'switch'; readonly app: string }
  | { readonly row: 'heading'; readonly text: string }
  | { readonly row: 'shortcut'; readonly info: HotkeyInfo; readonly icon: string }
  | { readonly row: 'dock' }
  | { readonly row: 'permissions' }
  | { readonly row: 'resetShortcuts' };

export interface Tab {
  readonly name: string;
  readonly icon: string;
  readonly rows: ReadonlyArray<Row>;
}

const GENERAL =
  '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>';
const PROGRAMS =
  '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>';
const SHORTCUTS =
  '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M8.5 14h7"/>';

const settingsOf = (app: AppManifest, general: boolean): ReadonlyArray<Row & { readonly row: 'setting' }> =>
  (app.settings ?? [])
    .filter((s) => (s.general ?? false) === general)
    .map((setting) => ({ row: 'setting', field: `${app.id}.${setting.name}`, setting }));

/** An app's rows under its name; nothing if it has none. */
const under = (app: AppManifest, rows: ReadonlyArray<Row>): ReadonlyArray<Row> =>
  rows.length === 0 ? [] : [{ row: 'heading', text: app.name }, ...rows];

/** What is Machete's, what is each program's, and every shortcut: three tabs, however many programs there are. */
export const pageOf = (
  apps: ReadonlyArray<AppManifest>,
  hotkeys: ReadonlyArray<HotkeyInfo> = HOTKEYS,
): ReadonlyArray<Tab> => [
  {
    name: 'General',
    icon: GENERAL,
    rows: [...apps.flatMap((a) => settingsOf(a, true)), { row: 'dock' }, { row: 'permissions' }],
  },
  { name: 'Programs', icon: PROGRAMS, rows: apps.flatMap((a) => under(a, settingsOf(a, false))) },
  {
    name: 'Shortcuts',
    icon: SHORTCUTS,
    rows: [
      { row: 'resetShortcuts' },
      ...apps.flatMap((app) => {
        const own = hotkeys
          .filter((k) => k.app === app.id)
          .map((info): Row => ({ row: 'shortcut', info, icon: app.icon }));
        // Nothing to open: its shortcuts can be turned off instead.
        const all = app.menu === undefined && own.length > 0;
        return under(app, [...(all ? [{ row: 'switch', app: app.id } as const] : []), ...own]);
      }),
    ],
  },
];
