// The Trace panel and its sampler: from launch, a sample every 5 s of who uses the Mac's memory and CPU (Machete's own
// processes, Chrome, WindowServer, the heaviest apps), kept for the last 30 minutes and appended to
// ~/Library/Logs/Machete-trace.jsonl. When something goes wrong, ⌥⇧M (or Save in the panel) writes those 30 minutes
// and the end of Machete's log to one file and shows it in Finder. A stuck Machete shows as a gap, or a big lag.
import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { ipcMain, shell } from 'electron';
import { Context, Effect, Layer, Option, Ref, Schema } from 'effect';
import { makePanel } from '../../../core/electron/Panel';
import { makeRunner } from '../../../core/electron/Runner';
import { AppPaths } from '../../../core/services/AppPaths';
import { CHANNELS, TraceCommand, type TraceState } from '../ipc';
import { PS_ARGS, parsePs, report, type Sample, sampleLine, summarize } from '../sample';

const EVERY_MS = 5_000;
/** 30 minutes of samples. */
const KEEP = 360;
/** What the panel draws. */
const RECENT = 60;
const LOG_LINES = 400;
/** Past this the trace file starts over; the one before stays as `….1`. About 12 hours each. */
const MAX_TRACE_BYTES = 5_000_000;

const run = promisify(execFile);

const command = (file: string, args: ReadonlyArray<string>) =>
  Effect.tryPromise(() => run(file, [...args], { maxBuffer: 16 * 1024 * 1024 })).pipe(
    Effect.map((r) => r.stdout),
  );

/** macOS's own "free" (free + reclaimable), as a share of the memory. */
const freeShare = command('/usr/bin/memory_pressure', ['-Q']).pipe(
  Effect.map((text) => Number(/(\d+)%/.exec(text)?.[1] ?? 'NaN') / 100),
  Effect.orElseSucceed(() => Number.NaN),
);

const stamp = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

const tail = (file: string, lines: number) => {
  try {
    return readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n');
  } catch {
    return '(no log)';
  }
};

export class TraceWindow extends Context.Service<
  TraceWindow,
  { readonly toggle: Effect.Effect<void>; readonly save: Effect.Effect<void> }
>()('machete/TraceWindow') {
  static readonly layer = Layer.effect(
    TraceWindow,
    Effect.gen(function* () {
      const { logFile } = yield* AppPaths;
      const logsDir = dirname(logFile);
      const traceFile = join(logsDir, 'Machete-trace.jsonl');
      const runCommand = yield* makeRunner<never>();
      const panel = yield* makePanel('trace', { width: 620, height: 440 });
      const samples = yield* Ref.make<ReadonlyArray<Sample>>([]);
      const saved = yield* Ref.make<string | null>(null);

      const send = (w: Electron.BrowserWindow) =>
        Effect.gen(function* () {
          const all = yield* Ref.get(samples);
          const state: TraceState = {
            recent: all.slice(-RECENT),
            kept: all.length,
            everyMs: EVERY_MS,
            saved: yield* Ref.get(saved),
          };
          if (!w.isDestroyed()) w.webContents.send(CHANNELS.state, state);
        });
      const redraw = panel.visible.pipe(
        Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: send })),
      );

      let traceBytes: number | undefined;
      const append = (sample: Sample) =>
        Effect.sync(() => {
          try {
            if (traceBytes === undefined) {
              mkdirSync(logsDir, { recursive: true });
              traceBytes = statSync(traceFile, { throwIfNoEntry: false })?.size ?? 0;
            }
            if (traceBytes > MAX_TRACE_BYTES) {
              renameSync(traceFile, `${traceFile}.1`);
              traceBytes = 0;
            }
            const line = `${JSON.stringify(sample)}\n`;
            appendFileSync(traceFile, line);
            traceBytes += Buffer.byteLength(line);
          } catch {
            // The trace must never break the app. Next time it looks at the folder again.
            traceBytes = undefined;
          }
        });

      const take = (lagMs: number) =>
        Effect.gen(function* () {
          const [ps, free] = yield* Effect.all([command('/bin/ps', PS_ARGS), freeShare], { concurrency: 2 });
          const totalMB = totalmem() / 1_048_576;
          const sample = summarize({
            procs: parsePs(ps),
            mainPid: process.pid,
            at: Date.now(),
            lagMs,
            freeMB: Number.isNaN(free) ? 0 : free * totalMB,
            totalMB,
          });
          yield* Ref.update(samples, (list) => [...list, sample].slice(-KEEP));
          yield* append(sample);
          // Into Machete's log too, so the log alone tells when a stall began.
          if (sample.lagMs >= 1_000) yield* Effect.logWarning(`trace: ${sampleLine(sample)}`);
          yield* redraw;
        });

      // Every 5 s, measuring how late each wake-up is: a busy or stuck main process wakes up late.
      yield* Effect.gen(function* () {
        let expected = Date.now();
        while (true) {
          const lagMs = Math.max(0, Date.now() - expected);
          yield* take(lagMs).pipe(Effect.ignore);
          expected = Date.now() + EVERY_MS;
          yield* Effect.sleep(EVERY_MS);
        }
      }).pipe(Effect.forkScoped);

      const save = Effect.gen(function* () {
        const now = Date.now();
        // One fresh sample, so the trace ends at the moment it was saved.
        yield* take(0).pipe(Effect.ignore);
        const file = join(logsDir, `Machete-trace-${stamp(now)}.txt`);
        const text = report({
          savedAt: now,
          samples: yield* Ref.get(samples),
          everyMs: EVERY_MS,
          log: tail(logFile, LOG_LINES),
        });
        const ok = yield* Effect.try(() => writeFileSync(file, text)).pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        );
        if (!ok) return yield* Effect.logError(`trace: could not write ${file}`);
        yield* Effect.logInfo(`trace: saved ${file}`);
        yield* Ref.set(saved, file);
        shell.showItemInFolder(file);
        yield* redraw;
      });

      const decode = Schema.decodeUnknownOption(TraceCommand);
      const onCommand = (_event: Electron.IpcMainEvent, raw: unknown) =>
        Option.map(decode(raw), (cmd) =>
          runCommand(
            TraceCommand.match(cmd, {
              Save: () => save,
              Reveal: () =>
                Ref.get(saved).pipe(Effect.map((file) => file !== null && shell.showItemInFolder(file))),
              Close: () => panel.hide,
            }),
          ),
        );
      yield* Effect.acquireRelease(
        Effect.sync(() => ipcMain.on(CHANNELS.command, onCommand)),
        () => Effect.sync(() => ipcMain.off(CHANNELS.command, onCommand)),
      );

      return {
        toggle: panel.visible.pipe(
          Effect.flatMap(Option.match({ onSome: () => panel.hide, onNone: () => panel.open(send) })),
        ),
        save,
      };
    }),
  );
}
