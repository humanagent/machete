// Pure pieces of the stall watchers: how late a timer woke up, the line a stall writes to the log, and the name of
// the window a renderer belongs to.

/** How much a stall must last before it is logged. */
export const STALL_MS = 1_000;

/** How late a wake-up was, or 0 when on time. */
export const lateBy = (expectedAt: number, now: number) => Math.max(0, now - expectedAt);

const clock = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/** The log line for a main process that could not run anything from `from` until `now`. */
export const stallLine = (from: number, now: number) =>
  `trace: MAIN STALLED ${((now - from) / 1000).toFixed(1)}s, from ${clock(from)}`;

/** `…/renderer/copilot/index.html` → `copilot`; a renderer without one is named by its id. */
export const rendererName = (url: string, id: number) => {
  const parts = url
    .replace(/[?#].*$/, '')
    .split('/')
    .filter((p) => p !== '');
  const file = parts.at(-1) ?? '';
  const name = file === 'index.html' ? parts.at(-2) : file.replace(/\.html$/, '');
  return name && name !== 'renderer' ? name : `#${id}`;
};
