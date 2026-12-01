// With nothing playing, the link field. Every action is a command to the main process.
import { Effect, Stream } from 'effect';
import { byId, fromBridge, runMain } from '../../../core/renderer/runtime';
import type { VideoBridge, VideoState } from '../ipc';

// Not `declare global`: each window has its own bridge.
const app = (window as unknown as { readonly app: VideoBridge }).app;

const form = byId<HTMLFormElement>('form');
const link = byId<HTMLInputElement>('link');
const hint = byId('hint');

form.addEventListener('submit', (e) => {
  e.preventDefault();
  app.send({ _tag: 'Open', link: link.value });
});
// Pasting a link plays it, no Enter needed.
link.addEventListener('paste', () => setTimeout(() => app.send({ _tag: 'Open', link: link.value })));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') app.send({ _tag: 'Hide' });
});

const render = (s: VideoState) =>
  Effect.sync(() => {
    form.hidden = s.playing;
    document.body.classList.toggle('playing', s.playing);
    hint.textContent = s.error ? 'That is not a YouTube video link' : 'Or copy one and press ⇧⌘R';
    if (!s.playing) {
      link.value = '';
      link.focus();
    }
  });
runMain(fromBridge(app.onState).pipe(Stream.runForEach(render)));
