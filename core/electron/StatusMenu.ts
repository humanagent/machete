// The menu bar item: what the apps keep there, one line per app, Settings and Quit. The shortcuts
// beside them are the ones in Settings.
import { app as electronApp, Menu, nativeImage, Tray } from 'electron';
import { Effect, FiberMap, Layer, Stream } from 'effect';
import { APPS } from '../../apps';
import { isAlone, signs } from '../hotkeys';
import { Apps, type Status } from './Apps';
import { Hotkeys } from './Hotkeys';
import { assetFile } from './paths';
import { makeRunner } from './Runner';
import { SettingsWindow } from './SettingsWindow';

export const StatusMenuLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const apps = yield* Apps;
    const hotkeys = yield* Hotkeys;
    const settings = yield* SettingsWindow;
    const run = yield* makeRunner<never>();
    const icon = nativeImage.createFromPath(assetFile('trayTemplate.png'));
    icon.setTemplateImage(true);
    const tray = yield* Effect.acquireRelease(
      Effect.sync(() => new Tray(icon)),
      (t) => Effect.sync(() => t.destroy()),
    );
    tray.setToolTip('Machete');

    /** By app. */
    const statuses = new Map<string, Status>();
    const watching = yield* FiberMap.make<string, void, never>();
    let open = false;
    let waiting = false;

    const drawTitle = Effect.sync(() => {
      const title = APPS.flatMap((a) => statuses.get(a.id)?.title || []).join('  ');
      // Digits of one width: the icons beside it don't move when a number changes.
      tray.setTitle(title === '' ? '' : ` ${title}`, { fontType: 'monospacedDigit' });
    });
    const drawMenu = Effect.gen(function* () {
      // Replacing the menu someone is reading would take it from under the pointer.
      if (open) {
        waiting = true;
        return;
      }
      const running = yield* apps.get;
      const { keys, off } = yield* hotkeys.get;
      const line = (app: (typeof APPS)[number]): ReadonlyArray<Electron.MenuItemConstructorOptions> => {
        const it = running.get(app.id);
        if (!it) return [];
        const click = () => run(it.open);
        // Nothing to run: it only has settings.
        if (app.shortcuts.length === 0) return [];
        // Nothing to open: its line turns its shortcuts on and off.
        if (app.menu === undefined)
          return [{ label: app.name, type: 'checkbox', checked: !off.has(app.id), click }];
        const all = keys.get(`${app.id}.${app.menu}`) ?? [];
        const alone = all.find(isAlone);
        const accelerator = all.find((k) => !isAlone(k));
        return [
          {
            label: alone === undefined ? app.name : `${app.name}  (${signs(alone).join('')})`,
            // Only shown: the shortcut itself is registered for the whole Mac.
            ...(accelerator === undefined ? {} : { accelerator, registerAccelerator: false }),
            click,
          },
        ];
      };
      const lines = APPS.flatMap((a) => statuses.get(a.id)?.lines ?? []);
      const menu = Menu.buildFromTemplate([
        ...lines.map((label) => ({ label })),
        ...(lines.length > 0 ? [{ type: 'separator' as const }] : []),
        ...APPS.flatMap(line),
        { type: 'separator' },
        { label: 'Settings…', click: () => run(settings.show) },
        { type: 'separator' },
        { label: 'Quit Machete', click: () => electronApp.quit() },
      ]);
      menu.on('menu-will-show', () => {
        open = true;
        for (const { status } of running.values()) if (status) run(status.opened);
      });
      menu.on('menu-will-close', () => {
        open = false;
        if (!waiting) return;
        waiting = false;
        // After the click that closed it has been handled.
        setImmediate(() => run(drawMenu));
      });
      tray.setContextMenu(menu);
    });
    /** Follows what each running app keeps in the menu bar. */
    const follow = Effect.gen(function* () {
      for (const [id, { status }] of yield* apps.get)
        if (status)
          yield* FiberMap.run(
            watching,
            id,
            status.changes.pipe(
              Stream.runForEach((now) =>
                Effect.sync(() => statuses.set(id, now)).pipe(
                  Effect.andThen(drawTitle),
                  Effect.andThen(drawMenu),
                ),
              ),
            ),
            { onlyIfMissing: true },
          );
    });
    yield* Stream.merge(
      Stream.map(apps.changes, () => undefined),
      Stream.map(hotkeys.changes, () => undefined),
    ).pipe(
      Stream.runForEach(() => follow.pipe(Effect.andThen(drawMenu))),
      Effect.forkScoped,
    );
  }),
);
