import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPS } from '../../apps';
import type { AppManifest } from '../../core/app';
import { HOTKEYS } from '../../core/hotkeys';
import { pageOf, type Row } from '../../core/settingsPage';

const page = pageOf(APPS);
const tab = (name: string) => page.find((t) => t.name === name)!;
const kinds = (rows: ReadonlyArray<Row>) => rows.map((r) => r.row);

describe('the Settings page', () => {
  test('three tabs, however many programs there are', () => {
    expect(page.map((t) => t.name)).toEqual(['General', 'Programs', 'Shortcuts']);
  });

  test('every shortcut is in Shortcuts, once, under its program', () => {
    const shown: Array<readonly [string, string]> = [];
    let program = '';
    for (const r of tab('Shortcuts').rows) {
      if (r.row === 'heading') program = r.text;
      if (r.row === 'shortcut') shown.push([program, r.info.id]);
    }
    const names = new Map(APPS.map((a) => [a.id, a.name]));
    expect(shown).toEqual(HOTKEYS.map((k) => [names.get(k.app)!, k.id] as const));
    for (const name of ['General', 'Programs']) expect(kinds(tab(name).rows)).not.toContain('shortcut');
  });

  test('every setting is shown once', () => {
    const shown = page.flatMap((t) => t.rows.flatMap((r) => (r.row === 'setting' ? [r.field] : [])));
    expect(shown.sort()).toEqual(
      APPS.flatMap((a) => (a.settings ?? []).map((s) => `${a.id}.${s.name}`)).sort(),
    );
  });

  test('General has the account, the model, usage, the Dock icon and permissions', () => {
    expect(tab('General').rows.map((r) => (r.row === 'setting' ? r.field : r.row))).toEqual([
      'copilot.account',
      'copilot.model',
      'usage.show',
      'dock',
      'permissions',
    ]);
  });

  test('the context has its own panel: Settings only has the button that opens it', () => {
    const context = tab('Programs').rows.find((r) => r.row === 'setting' && r.field === 'copilot.context');
    expect(context?.row === 'setting' && context.setting.kind).toBe('action');
    expect(APPS.find((a) => a.id === 'copilot')?.windows).toHaveProperty('context');
  });

  test('only what has nothing to open can turn its shortcuts off', () => {
    const rows = tab('Shortcuts').rows;
    expect(kinds(rows)[0]).toBe('resetShortcuts');
    expect(rows.flatMap((r) => (r.row === 'switch' ? [r.app] : []))).toEqual(['windows']);
  });

  test('a program with nothing to show has no heading', () => {
    const bare: AppManifest = { id: 'x', name: 'X', icon: '<path/>', shortcuts: [], menu: 'none' };
    expect(pageOf([bare], []).map((t) => kinds(t.rows))).toEqual([
      ['dock', 'permissions'],
      [],
      ['resetShortcuts'],
    ]);
  });
});

test('nothing in Settings is transparent', () => {
  const read = (f: string) => readFileSync(join(import.meta.dir, '../..', f), 'utf8');
  const css = read('core/renderer/settings/styles.css');
  expect(css).not.toMatch(/backdrop-filter|background[^;]*(rgba\(|transparent)/);
  expect(css).not.toMatch(/--(bg|box|bar|on|over|line): *rgba/);
  expect(read('core/electron/SettingsWindow.ts')).not.toMatch(
    /vibrancy|transparent: true|setContentProtection/,
  );
});
