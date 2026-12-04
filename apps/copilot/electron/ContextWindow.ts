// The context panel: one text area for whatever Copilot should know in a meeting.
import { ipcMain } from 'electron';
import { Context, Effect, Layer, Option, Ref, Schema } from 'effect';
import { Channels } from '../../../core/channels';
import { Invisibility } from '../../../core/electron/Invisibility';
import { makePanel } from '../../../core/electron/Panel';
import { type ContextReply, ContextRequest, type ContextShown } from '../ipc';
import { AppState } from '../services/AppState';

export class ContextWindow extends Context.Service<ContextWindow, { readonly toggle: Effect.Effect<void> }>()(
  'machete/ContextWindow',
) {
  static readonly layer = Layer.effect(
    ContextWindow,
    Effect.gen(function* () {
      const app = yield* AppState;
      const panel = yield* makePanel('context', { width: 640, height: 520 });
      // It stays while you go copy something for it.
      yield* panel.keepOpen(true);
      const opened = yield* Ref.make(0);
      const invisibility = yield* Invisibility;

      const send = (w: Electron.BrowserWindow) =>
        Effect.gen(function* () {
          const shown: ContextShown = { opened: yield* Ref.get(opened) };
          if (!w.isDestroyed()) w.webContents.send(Channels.contextState, shown);
        });

      const reply = <T extends ContextRequest['_tag']>(_tag: T, value: Effect.Effect<ContextReply<T>>) =>
        value;
      const handle = (request: ContextRequest): Effect.Effect<unknown> =>
        ContextRequest.match(request, {
          Get: () => reply('Get', app.model.pipe(Effect.map((m) => m.context))),
          Set: ({ context }) => reply('Set', app.setContext(context)),
          Close: () => reply('Close', panel.hide),
        });
      const decode = Schema.decodeUnknownEffect(ContextRequest);
      const context = yield* Effect.context<never>();
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          ipcMain.handle(Channels.contextRequest, (_event, raw: unknown) =>
            Effect.runPromiseWith(context)(decode(raw).pipe(Effect.flatMap(handle))),
          ),
        ),
        () => Effect.sync(() => ipcMain.removeHandler(Channels.contextRequest)),
      );

      return {
        toggle: panel.visible.pipe(
          Effect.flatMap(
            Option.match({
              onSome: () => panel.hide,
              onNone: () =>
                panel.open((w) =>
                  Ref.update(opened, (n) => n + 1).pipe(
                    Effect.tap(() => Effect.sync(() => invisibility.follow(w, 'context'))),
                    Effect.andThen(send(w)),
                  ),
                ),
            }),
          ),
        ),
      };
    }),
  );
}
