// What Trace does in Machete: its shortcuts. The panel and the sampler are TraceWindow.
import { Effect } from 'effect';
import { runApp } from '../../../core/electron/Apps';
import { trace } from '../app';
import { TraceWindow } from './TraceWindow';

export const TraceApp = runApp(
  trace,
  Effect.gen(function* () {
    const window = yield* TraceWindow;
    return { shortcuts: { toggle: window.toggle, save: window.save } };
  }),
);
