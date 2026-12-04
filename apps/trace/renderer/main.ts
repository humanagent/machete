// A pure view of the state: the last minutes of each line, and the button that saves the trace.
import { Effect, Stream } from 'effect';
import { byId, fromBridge, runMain } from '../../../core/renderer/runtime';
import type { TraceBridge, TraceState } from '../ipc';
import { macheteTotal, type Sample } from '../sample';

// Not `declare global`: each window has its own bridge.
const app = (window as unknown as { readonly app: TraceBridge }).app;

const el = {
  save: byId<HTMLButtonElement>('save'),
  rows: byId('rows'),
  kept: byId('kept'),
  saved: byId('saved'),
};
el.save.addEventListener('click', () => app.send({ _tag: 'Save' }));
el.saved.addEventListener('click', () => app.send({ _tag: 'Reveal' }));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') app.send({ _tag: 'Close' });
});

const mb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`);

const spark = (values: ReadonlyArray<number>) => {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? 160 / (values.length - 1) : 0;
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(17 - (v / max) * 16).toFixed(1)}`)
    .join(' ');
  return `<svg viewBox="0 0 160 18"><polyline points="${points}"/></svg>`;
};

interface Row {
  readonly label: string;
  readonly value: (s: Sample) => number;
  readonly show: (n: number) => string;
  readonly warn?: (n: number) => boolean;
}

const ROWS: ReadonlyArray<Row> = [
  { label: 'Machete memory', value: (s) => macheteTotal(s).mb, show: mb, warn: (n) => n > 2048 },
  {
    label: 'Machete CPU',
    value: (s) => macheteTotal(s).cpu,
    show: (n) => `${Math.round(n)}%`,
    warn: (n) => n > 100,
  },
  {
    label: 'Machete stalled',
    value: (s) => s.lagMs,
    show: (n) => `${(n / 1000).toFixed(1)} s`,
    warn: (n) => n >= 1000,
  },
  { label: 'Chrome memory', value: (s) => s.chrome.mb, show: mb },
  { label: 'Chrome CPU', value: (s) => s.chrome.cpu, show: (n) => `${Math.round(n)}%` },
  {
    label: 'WindowServer CPU',
    value: (s) => s.windowServer.cpu,
    show: (n) => `${Math.round(n)}%`,
    warn: (n) => n > 80,
  },
  { label: 'Mac free memory', value: (s) => s.freeMB, show: mb, warn: (n) => n < 4096 },
];

const escape = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const render = (s: TraceState) =>
  Effect.sync(() => {
    const last = s.recent.at(-1);
    el.kept.textContent = `Recording since Machete started: a sample every ${s.everyMs / 1000} s, the last ${Math.round(
      (s.kept * s.everyMs) / 60_000,
    )} min kept. Save writes them with Machete's log to a file (⌥⇧M from anywhere).`;
    el.rows.innerHTML = last
      ? [
          ...ROWS.map((r) => {
            const now = r.value(last);
            return `<tr class="${r.warn?.(now) ? 'warn' : ''}"><td>${r.label}</td><td class="n">${r.show(now)}</td><td class="spark">${spark(
              s.recent.map(r.value),
            )}</td></tr>`;
          }),
          ...last.machete.map(
            (p) =>
              `<tr class="note"><td>&nbsp;&nbsp;${escape(p.kind)}</td><td class="n">${mb(p.mb)}</td><td class="spark">${Math.round(p.cpu)}% CPU</td></tr>`,
          ),
        ].join('')
      : '<tr><td class="note">First sample in a few seconds…</td></tr>';
    el.saved.textContent = s.saved ? `Saved: ${s.saved}` : '';
  });

runMain(fromBridge(app.onState).pipe(Stream.runForEach(render)));
