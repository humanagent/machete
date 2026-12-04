// The context panel: one text area, saved a moment after the last key. Esc or ⌘W closes it.
import { Effect, Stream } from 'effect';
import { ghost } from '../../../../core/renderer/ghost';
import { byId, fromBridge, runMain } from '../../../../core/renderer/runtime';
import type { ContextBridge } from '../../ipc';

declare global {
  interface Window {
    readonly context: ContextBridge;
  }
}

const SAVE_DELAY_MS = 250;
const text = byId<HTMLTextAreaElement>('context');
const closeButton = byId('close');

let timer: ReturnType<typeof setTimeout> | undefined;
/** Typed and not saved yet. */
let dirty = false;

const save = () => {
  clearTimeout(timer);
  if (!dirty) return Promise.resolve();
  dirty = false;
  return window.context.request({ _tag: 'Set', context: text.value });
};

const load = async () => {
  const value = (await window.context.request({ _tag: 'Get' })) as string;
  // Something typed meanwhile wins.
  if (!dirty && text.value !== value) text.value = value;
};

const close = () => void save().then(() => window.context.request({ _tag: 'Close' }));

text.addEventListener('input', () => {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => void save(), SAVE_DELAY_MS);
});
closeButton.addEventListener('click', close);
window.addEventListener('beforeunload', () => void save());
window.addEventListener('blur', () => void save());

document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape' || (e.metaKey && e.key === 'w')) {
    e.preventDefault();
    close();
  }
});

let opened = -1;
ghost();
runMain(
  fromBridge(window.context.onState).pipe(
    Stream.runForEach((state) =>
      Effect.promise(async () => {
        await load();
        if (state.opened !== opened) {
          opened = state.opened;
          text.focus();
        }
      }),
    ),
  ),
);
