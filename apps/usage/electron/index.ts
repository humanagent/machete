// What Usage does in Machete: the numbers beside the menu bar icon, their lines in its menu, and the setting.
import { powerMonitor } from 'electron';
import { Effect, Stream } from 'effect';
import { runApp } from '../../../core/electron/Apps';
import { makeRunner } from '../../../core/electron/Runner';
import { usage } from '../app';
import { Usage } from '../services/Usage';
import { lineOf, titleOf } from '../usage';

export const UsageApp = runApp(
  usage,
  Effect.gen(function* () {
    const service = yield* Usage;
    const run = yield* makeRunner<never>();
    // The network takes a moment to come back.
    const onResume = () => run(Effect.sleep('5 seconds').pipe(Effect.andThen(service.refresh())));
    yield* Effect.acquireRelease(
      Effect.sync(() => powerMonitor.on('resume', onResume)),
      () => Effect.sync(() => powerMonitor.off('resume', onResume)),
    );
    return {
      shortcuts: {},
      settings: {
        show: {
          get: Effect.map(service.shown, (value) => ({ value })),
          set: (on) => service.show(on === true),
        },
      },
      status: {
        changes: service.changes.pipe(
          Stream.map((rows) => ({ title: titleOf(rows), lines: rows.map(lineOf) })),
        ),
        opened: service.refresh('1 minute'),
      },
    };
  }),
);
