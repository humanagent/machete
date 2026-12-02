// What Video does in Machete: a YouTube video in a small window that floats over everything. ⇧⌘R shows it and
// plays (the link in the clipboard, if there's a new one), and pressed again pauses and hides it. A new link in
// the clipboard always wins: ⇧⌘R (or ⌘V over the video) switches to it, even while one is showing.
import { BrowserWindow, clipboard, ipcMain, WebContentsView } from 'electron';
import { Effect, Option, Schema, Semaphore } from 'effect';
import { otherScreen } from '../../../core/electron/ActiveScreen';
import { runApp } from '../../../core/electron/Apps';
import { Invisibility } from '../../../core/electron/Invisibility';
import { makeRunner } from '../../../core/electron/Runner';
import { preloadFile, rendererFile } from '../../../core/electron/paths';
import { video } from '../app';
import { CHANNELS, VideoCommand, type VideoState } from '../ipc';
import { isNewVideo, parseVideo, playerUrl, REFERRER, shortcutAction, type Video } from '../youtube';

/** Just the video, no bar or buttons: 40% of the screen's width, at 16:9. */
const sizeOn = (area: { readonly width: number }) => {
  const width = Math.round(area.width * 0.4);
  return { width, height: Math.round((width * 9) / 16) };
};
const MARGIN = 16;
/** The top of the video drags the window; YouTube's own title there is only a link, which goes nowhere here. */
const DRAG = `body::before { content: ''; position: fixed; inset: 0 0 auto; height: 32px; z-index: 2147483647;
  -webkit-app-region: drag; }`;

const PAUSE = `document.querySelector('video')?.pause()`;
const PLAY = `document.querySelector('video')?.play()`;
/** Seconds a double click on the left half goes back, and on the right half forward. */
const JUMP = 20;
/** Double click: back or forward JUMP seconds, by the half it lands on (instead of YouTube's full screen). */
const SEEK = `document.addEventListener('dblclick', (e) => {
  const v = document.querySelector('video');
  if (!v) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const back = e.clientX < window.innerWidth / 2;
  v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + (back ? -${JUMP} : ${JUMP})));
}, true);`;

export const VideoApp = runApp(
  video,
  Effect.gen(function* () {
    const run = yield* makeRunner<never>();
    const invisibility = yield* Invisibility;
    let window: BrowserWindow | undefined;
    let player: WebContentsView | undefined;
    let current: Video | undefined;
    let error = false;

    const alive = () => (window && !window.isDestroyed() ? window : undefined);
    const send = () => {
      const w = alive();
      const state: VideoState = { playing: current !== undefined, error };
      if (w) w.webContents.send(CHANNELS.state, state);
    };
    const fit = () => {
      const w = alive();
      if (!w || !player) return;
      const [width, height] = w.getContentSize() as [number, number];
      player.setBounds({ x: 0, y: 0, width, height: current ? height : 0 });
    };
    const js = (code: string) => {
      if (player && !player.webContents.isDestroyed())
        void player.webContents.executeJavaScript(code, true).catch(() => undefined);
    };

    // Bottom right of the other screen (not the main one, if there are two), the first time; after that,
    // wherever you left it.
    const build = Effect.callback<BrowserWindow>((resume) => {
      const area = otherScreen().workArea;
      const size = sizeOn(area);
      const w = new BrowserWindow({
        ...size,
        x: area.x + area.width - size.width - MARGIN,
        y: area.y + area.height - size.height - MARGIN,
        minWidth: 240,
        show: false,
        frame: false,
        backgroundColor: '#000000',
        resizable: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hasShadow: true,
        alwaysOnTop: true,
        hiddenInMissionControl: true,
        ...(process.platform === 'darwin' ? { type: 'panel' as const, roundedCorners: true } : {}),
        webPreferences: {
          preload: preloadFile('video'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      w.setAlwaysOnTop(true, 'floating');
      w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      w.setAspectRatio(16 / 9);
      invisibility.follow(w, 'video');
      const view = new WebContentsView({
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      // The player's own links (the title, the logo) open in the browser, not in the little window.
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      view.webContents.on('will-navigate', (e) => e.preventDefault());
      // Esc on the video does what the shortcut does: pause and hide. ⌘V plays the link in the clipboard.
      view.webContents.on('before-input-event', (e, input) => {
        if (input.type !== 'keyDown') return;
        if (input.key === 'Escape') run(hide);
        else if (
          input.key.toLowerCase() === 'v' &&
          (input.meta || input.control) &&
          !input.shift &&
          !input.alt
        ) {
          e.preventDefault();
          void Promise.resolve(clipboard.readText()).then((text) => {
            const link = parseVideo(text);
            if (isNewVideo(link, current)) load(link);
          });
        }
      });
      view.webContents.on('dom-ready', () => {
        void view.webContents.insertCSS(DRAG).catch(() => undefined);
        void view.webContents.executeJavaScript(SEEK).catch(() => undefined);
      });
      w.contentView.addChildView(view);
      player = view;
      w.on('resize', fit);
      w.on('closed', () => {
        if (window === w) {
          window = undefined;
          player = undefined;
          current = undefined;
        }
        resume(Effect.die(new Error('video: its window closed before it loaded')));
      });
      w.webContents.once('did-finish-load', () => resume(Effect.succeed(w)));
      void w.loadFile(rendererFile('video')).catch(() => w.isDestroyed() || w.destroy());
    });
    const lock = yield* Semaphore.make(1);
    const ensure = lock.withPermit(
      Effect.suspend(() => {
        const w = alive();
        return w ? Effect.succeed(w) : build.pipe(Effect.tap((b) => Effect.sync(() => (window = b))));
      }),
    );
    yield* Effect.addFinalizer(() => Effect.sync(() => alive()?.destroy()));

    const load = (v: Video) => {
      current = v;
      error = false;
      fit();
      void player?.webContents.loadURL(playerUrl(v), { httpReferrer: REFERRER }).catch(() => undefined);
      send();
    };
    const hide = Effect.sync(() => {
      js(PAUSE);
      alive()?.hide();
    });

    const show = Effect.gen(function* () {
      const w = yield* ensure;
      const link = parseVideo(yield* Effect.promise(() => Promise.resolve(clipboard.readText())));
      if (isNewVideo(link, current)) load(link);
      else js(PLAY);
      send();
      fit();
      w.showInactive();
      // With nothing to play, the link field gets the keys.
      if (!current) w.focus();
    });

    const decode = Schema.decodeUnknownOption(VideoCommand);
    const onCommand = (_event: Electron.IpcMainEvent, raw: unknown) =>
      Option.map(decode(raw), (command) =>
        run(
          VideoCommand.match(command, {
            Open: ({ link }) =>
              Effect.sync(() => {
                const v = parseVideo(link);
                if (v) load(v);
                else {
                  error = true;
                  send();
                }
              }),
            Hide: () => hide,
          }),
        ),
      );
    yield* Effect.acquireRelease(
      Effect.sync(() => ipcMain.on(CHANNELS.command, onCommand)),
      () => Effect.sync(() => ipcMain.off(CHANNELS.command, onCommand)),
    );

    return {
      shortcuts: {
        toggle: Effect.gen(function* () {
          const link = parseVideo(yield* Effect.promise(() => Promise.resolve(clipboard.readText())));
          yield* shortcutAction(alive()?.isVisible() ?? false, link, current) === 'hide' ? hide : show;
        }),
      },
    };
  }),
);
