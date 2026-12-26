# Machete

A suite of small Mac tools in one menu bar app, built with Electron; macOS today, Windows next. Why it exists: [Personal software thesis](https://medium.com/@humanagent/personal-software-thesis-31aa475246c7).

There's no download: your coding agent builds it on your Mac ([Install with an agent](#install-with-an-agent)). Or try every program in the browser, without an account, at [machetetools.com](https://machetetools.com/).

![Machete's panels on a desktop; when the screen is shared, only the ones shown stay](https://machetetools.com/img/machete.gif)

- **Copilot**: a minimal, translucent panel that sees your screen, listens to your conversation, and answers using **your ChatGPT plan** via [Sign in with ChatGPT](https://developers.openai.com/siwc/quickstart).
- **Dictation**: speak, and the words are typed into the app you're in.
- **Windows**: snap the focused window left, right or full screen.
- **Clipboard**: a searchable history of what you copied.
- **Snippets**: abbreviations that become text as you type, in any app.
- **Rewrite**: fixes or rewrites the text you selected, in any app.
- **Screenshots**: the screen or an area, with a frame around it if you want.
- **Video**: copy a YouTube link and press ⇧⌘R: the video plays alone in a small window that floats over everything, on the external screen if there is one. ⇧⌘R always loads the last link you copied, even with a video showing; with the same link (or none), it pauses and hides the video (Esc too), and again brings it back where it was. ⌘V over the video plays the copied link too. Drag it from its top edge, resize it from the corners; a double click on the left half goes back 20 s, on the right half forward 20 s. The link goes to YouTube, nothing else leaves the Mac.
- **Calculator**: a notepad that calculates as you type (`$20 in eur - 5%`, `20 inches in cm`).
- **Usage**: how much of the week each of your Claude and Codex plans has used, at the top of the menu.

## Features

- **Plain-text answers**: short, direct text you can read at a glance, with code rendered as a code block when needed.
- **Context**: one text area (the grid button) where you paste whatever Copilot should know in your meetings, Markdown or plain text. It goes with every question, and the names in it get spelled right in saved recordings.
- **Follow mode**: watches the screen and the conversation and only speaks up when you make a mistake, without reopening a hidden panel.
- **Recording**: on-device transcription of your mic ("Me") and system audio ("Them"); the transcript is sent as context with every question. Each recording is saved as its own session, named automatically; open any of them from Sessions to read the full transcript. Optional auto-answer when the other side asks a question.
- **Uses your ChatGPT subscription**: Sign in with ChatGPT (OAuth with PKCE, loopback redirect), streaming Responses API requests billed to your Plus/Pro plan. Copilot and Rewrite need it; Dictation works without it, and with it the text is cleaned up. The rest never asks.
- **Windows**: ⌃A, ⌃D and ⌃W put the focused window on the left half, the right half or the whole screen; ⌃A on a window already on the left half moves it to the screen on the left, ⌃D likewise to the right (needs Accessibility).
- **Clipboard history**: ⇧⌘V lists the last 200 texts you copied; type to filter, ↩, ⌘1–9 or a double click copies it for your next ⌘V (it never pastes by itself), ⌥⌫ deletes. Text only; what password managers mark as concealed is never kept.
- **Snippets**: type an abbreviation in any app and it becomes its text (at the start of a word, or anywhere if it starts with a symbol like `;`). ⇧⌘C searches and edits them; ↩ or a double click copies one for your next ⌘V. Needs Input Monitoring and Accessibility.
- **Rewrite**: select text in any app and press ⇧⌘G: ChatGPT fixes spelling and grammar in place. ⌥⇧⌘G opens a panel with more (improve, shorter, formal, friendlier, translate) or any instruction you type. ⌘Z brings the original back. The selected text is sent to ChatGPT only when you press it; needs Accessibility and being signed in. In terminals the result is copied instead of pasted.
- **Screenshots**: ⇧⌘3 takes the screen with the pointer, ⇧⌘4 an area (Space picks a window, Esc cancels). Each one floats at the bottom left until you copy it, save it to the Desktop, drag it into an app (Duplicate first, to drag it more than once) or close it. The pencil opens the editor, which adds a frame: your wallpaper or a color behind it, rounded corners and a shadow. Needs Screen Recording.
- **Calculator**: ⇧⌘D opens a sheet where every line shows its result: arithmetic, percentages (`15% of 200`, `200 + 10%`), units (`5 kg in lb`, `100 °F in °C`), currencies with daily rates (`100 usd in ars`), variables (`rent = 1200`), `prev`, `sum`, `# headings`, `Label: 3 * 4`. Click a result to copy it.
- **Usage**: the menu starts with a line per plan (`Work · Max 20x   36%   resets Sun 6am`): which plan it is, how much of the week it has used and when it resets. It finds the accounts of Claude Code (`~/.claude` and any `~/.claude-*`) and Codex, and asks their own CLIs every 10 minutes: it never reads a token, and the question uses none of the plan. Settings turns it off.
- **Ghosts**: every panel stays out of screenshots and screen shares. The ghost in each shows that one, until you click it again or quit. Only the screenshots' floating previews always stay hidden.
- **Private Copilot**: stays out of sight until you call it. No Dock icon, resizable by dragging its edges.

## Install with an agent

Paste this into Claude Code, Codex or any coding agent:

> Build and install Machete on my Mac from https://github.com/humanagent/machete, following its README's "Install with an agent" section.

What the agent does (or you, by hand):

1. Checks the requirements: macOS 14+ on Apple Silicon, Xcode command-line tools (`xcode-select --install`), [Bun](https://bun.com) 1.4+ (`curl -fsSL https://bun.com/install | bash`).
2. Clones and builds: `git clone https://github.com/humanagent/machete && cd machete && bun install && bun run pack`. The app is `dist/mac-arm64/Machete.app`, signed ad hoc on this Mac.
3. Installs and opens it: `pkill -x Machete; rm -rf /Applications/Machete.app; ditto dist/mac-arm64/Machete.app /Applications/Machete.app && open /Applications/Machete.app`.
4. Tells you what to grant in System Settings → Privacy & Security, as each program asks: **Accessibility** (Windows, Snippets, Rewrite, Dictation), **Input Monitoring** (Snippets, right-hand modifier shortcuts), **Screen & System Audio Recording** (Copilot, Screenshots), **Microphone** and **Speech Recognition** (Copilot, Dictation). Copilot and Rewrite also need Sign in with ChatGPT, from Settings.

To update, `git pull` and steps 2 and 3 again. An ad-hoc build is a new app to macOS, so it asks for the permissions again after each rebuild.

## Settings

The menu bar item has one line per program (Windows' turns its shortcuts on and off) and **Settings**: General (the ChatGPT account and model, permissions), Programs (each one's settings) and Shortcuts (all of them). Click a shortcut and press the new keys: a combination, or a right-hand modifier on its own (right ⌘). The arrow brings the default back.

## Shortcuts

The defaults:

| Keys          | Action                          |
| ------------- | ------------------------------- |
| ⌥↩            | Ask about the screen            |
| ⌥S            | What should I say?              |
| ⌥Space        | Type a question                 |
| ⌥M            | Start / stop recording          |
| ⌘[ or ⌥\      | Show / hide                     |
| ⌥R            | New chat                        |
| right ⌥ or ⌥D | Dictate into the app you're in  |
| ⌃A / ⌃D       | Window to the left / right half |
| ⌃W            | Window full screen              |
| ⇧⌘G / ⌥⇧⌘G    | Fix / rewrite the selected text |
| ⇧⌘3 / ⇧⌘4     | Screenshot: screen / area       |
| ⇧⌘V           | Clipboard history               |
| ⇧⌘C           | Snippets                        |
| ⇧⌘D           | Calculator                      |

## Make your own

Machete is a monorepo of mini apps, and you can add one: `bun run new-app color-picker "Color picker"` makes one that already works. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## Develop

Requires macOS 14+, Xcode command-line tools and [Bun](https://bun.com) 1.4+. Bun is the whole toolchain: package manager, bundler, type checker, formatter and test runner.

```sh
bun install
bun start              # builds the macOS helper and the app, launches Electron
bun run lint           # bun check (strict TypeScript) + bun fmt --check
bun run format         # bun fmt
bun test               # unit and integration tests
bun test --coverage    # with the coverage report (thresholds in bunfig.toml)
bun run pack           # dist/mac-arm64/Machete.app
bun run dist           # DMG
```

Grant **Screen & System Audio Recording**, **Microphone**, **Speech Recognition** and, for dictation, **Accessibility** to Machete (or to your terminal when running `bun start`).

## Release

`bun run pack` builds a local, ad-hoc signed app (hardened runtime) to try on this Mac. Ad-hoc builds lose macOS permissions every time they are rebuilt.

A real release is signed with a **Developer ID Application** certificate and **notarized** by Apple: push a `v*` tag and `.github/workflows/release.yml` builds, signs, notarizes, verifies (`codesign`, `spctl`, `stapler`) and publishes the DMG. It needs an Apple Developer Program membership and five repository secrets, listed at the top of the workflow. Locally, `bun run dist` does the same when the certificate is in the keychain and `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` are set.

## Architecture

100% TypeScript on [Effect](https://effect.website): every service is a `Context.Service` built by a `Layer`, every failure is a typed error, every value that crosses a boundary (disk, IPC, the helper) is a `Schema`.

```
apps/          one folder per mini app (see CONTRIBUTING.md): its manifest (app.ts), services, Electron side, preloads
               and renderers. index.ts lists the manifests, main.ts what they do
  copilot/       the Copilot panel and the Context window: AppState (asks, Follow, auto-answer), ContextStore,
                 domain.ts / ipc.ts / logic.ts / strings.ts / markdown.ts
  dictation/     Dictation (speak → typed into the focused app) and its pill
  rewrite/       presets.ts (the instructions), Rewrite (read, ask, replace), the panel
  windows/       window snapping
  clipboard/     ClipboardHistory (clipboard.json) and the picker; history.ts is the pure part
  screenshot/    Screenshots (macOS's screencapture), frame.ts (the frame, pure), the floating previews and the editor
  snippets/      Snippets (snippets.json, synced to the helper's keyboard watch) and the panel
  calculator/    evaluate.ts (the parser, pure), Calculator (calculator.json: the sheet and daily rates), the panel
core/          what every app stands on
  main.ts        the layer graph and Electron's lifecycle (quit interrupts the program, finalizers run)
  app.ts         what a manifest is
  hotkeys.ts, settings.ts   every shortcut as data (pure), and the Settings window's contract
  domain.ts, ipc.ts, channels.ts, permissions.ts   shared schemas and the permissions guide's contract
  services/      NativeHelper (the macOS helper: JSON lines, events on a PubSub), ModifierTaps, Auth (Sign in with
                 ChatGPT), ChatGpt (Responses API, streamed), Settings, AppPaths, JsonFile, FileLogger, PermissionsGuide
  electron/      Apps (the running apps), Hotkeys, the menu bar, the Settings and permissions windows, Panel, Runner
  preload/, renderer/   Settings, the permissions guide and the renderer runtime
native/        machete-native, Swift, one folder per app plus Core/ and Speech/; main.swift is the JSON-lines server
scripts/       build.ts (Bun.build; the windows come from the manifests), new-app.ts and native.ts
test/          bun test: core/, apps/<id>/, every app's manifest, the generator, the real helper and the bundle
```

Data lives in `~/Library/Application Support/Machete/` (`context.md`, `siwc.json`, `settings.json`, `clipboard.json`, `snippets.json`, `calculator.json`, recorded sessions in `sessions/`; Chromium's data in `electron/`). Logs go to `~/Library/Logs/Machete.log` (diagnostics only, never audio or transcript text).

## Windows (next)

Everything in `src/` is cross-platform except what `machete-native` provides:

- Screen capture: `desktopCapturer`, excluding Machete's windows (content protection already hides them).
- Hidden from screen share: `setContentProtection(true)` maps to `WDA_EXCLUDEFROMCAPTURE`.
- Transcription: whisper.cpp (on-device) or a cloud model, microphone + WASAPI loopback for system audio.
- Context files: a PDF/Word parser.
- Icons: SF Symbols can't ship on Windows; swap `assets/icons` for an equivalent set.
- Hotkeys already map ⌥ to Alt and ⌘ to Ctrl.

## License

[MIT](LICENSE). The Inter typeface has [its own](assets/Inter-LICENSE.txt).
