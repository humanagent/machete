// The service against CLIs that are real processes: shell scripts that answer like Claude Code and Codex.
import { expect, setDefaultTimeout, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Layer } from 'effect';
import { defaultOptions, Usage, type UsageOptions } from '../../../apps/usage/services/Usage';
import type { Row } from '../../../apps/usage/usage';
import { Settings } from '../../../core/services/Settings';
import { filesAt, withTempDir } from '../../support/fakes';

// A busy Mac takes seconds to start a new script: only what hangs may reach the 5 s limit in `run`.
setDefaultTimeout(30_000);

/** Says its week by account, and leaves in `asked` who asked and with what environment. */
const CLAUDE = `#!/bin/sh
if [ "$1" = auth ]; then
  case "$CLAUDE_CONFIG_DIR" in
    *-mute) echo $$ >> "$HOME/pids"; exec sleep 60 ;;
    *-work) printf '{"email":"someone","subscriptionType":"team","planTier":"other"}' ;;
    *) printf '{"email":"someone","subscriptionType":"max","planTier":"max_20x"}' ;;
  esac
  exit
fi
echo "\${CLAUDE_CONFIG_DIR:-default} \${ANTHROPIC_API_KEY:-clean} $*" >> "$HOME/asked"
case "$CLAUDE_CONFIG_DIR" in
  *-slow) echo $$ >> "$HOME/pids"; sleep 60 & echo $! >> "$HOME/pids"; trap '' TERM; wait; wait ;;
  *-out) printf '{"result":"Estimated cost:        $0.0000"}' ;;
  *-bad) echo 'Segmentation fault'; exit 139 ;;
  *-work) printf '{"result":"Current week (all models): 36%% used · resets Dec 27 at 6am (X)"}' ;;
  *) printf '{"result":"Current week (all models): 6%% used · resets Dec 31 at 9pm (X)"}' ;;
esac
`;
const CODEX = `#!/bin/sh
echo $$ >> "$HOME/pids"
while read -r line; do
  case "$line" in
    *initialize\\"*) echo '{"id":1,"result":{}}'; echo '{"method":"account/updated"}' ;;
    *rateLimits*) echo '{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":2,"windowDurationMins":10080,"resetsAt":1798846135},"planType":"prolite"}}}' ;;
  esac
done
`;

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** "C 6  W 36": each account's initial and its number. */
const said = (rows: ReadonlyArray<Row>) =>
  rows.map((r) => `${r.account.name.charAt(0)} ${r.last?.percent ?? '–'}`).join('  ');
const lines = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : [];

const run = (
  accounts: ReadonlyArray<string>,
  f: (usage: typeof Usage.Service, home: string) => Effect.Effect<unknown, unknown>,
  options: Partial<UsageOptions> = {},
) =>
  Effect.runPromise(
    withTempDir((home) =>
      Effect.gen(function* () {
        yield* Effect.promise(async () => {
          const signedIn = JSON.stringify({ oauthAccount: { emailAddress: 'someone' } });
          await writeFile(join(home, '.claude.json'), signedIn);
          for (const name of accounts) {
            await mkdir(join(home, `.claude-${name}`));
            await writeFile(join(home, `.claude-${name}`, '.claude.json'), signedIn);
          }
          // Folders that aren't accounts.
          await mkdir(join(home, '.claude-empty'));
          await mkdir(join(home, '.claude-never'));
          await writeFile(join(home, '.claude-never', '.claude.json'), '{}');
          await mkdir(join(home, '.codex'));
          await writeFile(join(home, '.codex', 'auth.json'), 'not read');
          await mkdir(join(home, 'bin'));
          for (const [name, script] of [
            ['claude', CLAUDE],
            ['codex', CODEX],
          ] as const) {
            await writeFile(join(home, 'bin', name), script);
            await chmod(join(home, 'bin', name), 0o755);
          }
        });
        const layer = Usage.layerWith({
          ...defaultOptions(home),
          bins: [join(home, 'nowhere'), join(home, 'bin')],
          timeout: '5 seconds',
          ...options,
        }).pipe(Layer.provide(Settings.layer), Layer.provide(filesAt(home)));
        yield* Effect.flatMap(Usage, (usage) => f(usage, home)).pipe(Effect.provide(layer));
      }),
    ).pipe(Effect.orDie),
  );

/** Waits for the rows to be as `ok` wants. */
const until = (usage: typeof Usage.Service, ok: (rows: ReadonlyArray<Row>) => boolean) =>
  Effect.gen(function* () {
    for (let i = 0; i < 1000; i++) {
      const rows = yield* usage.rows;
      if (rows.length > 0 && ok(rows)) return rows;
      yield* Effect.sleep('20 millis');
    }
    throw new Error(`never: ${said(yield* usage.rows)}`);
  });
const answered = (rows: ReadonlyArray<Row>) => rows.every((r) => r.last || r.problem);

test('finds the accounts and asks each its own, with a clean environment', async () => {
  process.env['ANTHROPIC_API_KEY'] = 'ours';
  process.env['CLAUDE_CONFIG_DIR'] = '/ours';
  try {
    await run(['work'], (usage, home) =>
      Effect.gen(function* () {
        expect(said(yield* until(usage, answered))).toBe('C 6  W 36  C 2');
        const asked = lines(join(home, 'asked')).sort();
        expect(asked).toHaveLength(2);
        expect(asked.map((l) => l.split(' ').slice(0, 2))).toEqual([
          [join(home, '.claude-work'), 'clean'],
          ['default', 'clean'],
        ]);
        for (const l of asked) expect(l).toContain('--no-session-persistence');
        yield* Effect.sleep('300 millis');
        expect(lines(join(home, 'pids')).map(Number).filter(alive)).toEqual([]);
      }),
    );
  } finally {
    delete process.env['ANTHROPIC_API_KEY'];
    delete process.env['CLAUDE_CONFIG_DIR'];
  }
});

test('one that hangs is killed with what it started; the others have their numbers', async () => {
  await run(['bad', 'out', 'slow', 'work'], (usage, home) =>
    Effect.gen(function* () {
      const early = yield* until(usage, (rows) => rows.filter((r) => r.last).length === 3);
      expect(said(early)).toBe('C 6  B –  O –  S –  W 36  C 2');
      const rows = yield* until(usage, answered);
      expect(rows.map((r) => r.problem)).toEqual([
        undefined,
        'failed',
        'signed-out',
        'failed',
        undefined,
        undefined,
      ]);
      yield* Effect.sleep('300 millis');
      const pids = lines(join(home, 'pids')).map(Number);
      expect(pids.length).toBeGreaterThanOrEqual(3);
      expect(pids.filter(alive)).toEqual([]);
    }),
  );
});

test('each with its plan; if the plan never comes, the number does', async () => {
  await run(
    ['mute', 'work'],
    (usage, home) =>
      Effect.gen(function* () {
        const rows = yield* until(usage, answered);
        expect(said(rows)).toBe('C 6  M 6  W 36  C 2');
        expect(rows.map((r) => r.last?.plan)).toEqual(['Max 20x', undefined, 'Team', 'Pro Lite']);
        yield* Effect.sleep('300 millis');
        expect(lines(join(home, 'pids')).map(Number).filter(alive)).toEqual([]);
      }),
    { timeout: '20 seconds', planTimeout: '3 seconds' },
  );
});

test('off, it stops, forgets and asks nothing; on, it asks again; the choice is kept', async () => {
  await run([], (usage, home) =>
    Effect.gen(function* () {
      const asked = () => lines(join(home, 'asked')).length;
      yield* until(usage, answered);
      yield* usage.show(false);
      expect(yield* usage.shown).toBe(false);
      expect(yield* usage.rows).toEqual([]);
      yield* usage.refresh();
      yield* Effect.sleep('200 millis');
      expect(asked()).toBe(1);
      expect(JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')).showUsage).toBe(false);
      yield* usage.show(true);
      yield* until(usage, answered);
      expect(asked()).toBe(2);
    }),
  );
});

test('refresh: not while asking, and not if it asked a moment ago', async () => {
  await run(['slow'], (usage, home) =>
    Effect.gen(function* () {
      const asked = () => lines(join(home, 'asked')).length;
      // One has answered and the other hangs until its timeout: it is still asking.
      yield* until(usage, (rows) => rows.some((r) => r.last) && asked() === 2);
      yield* usage.refresh();
      yield* until(usage, answered);
      yield* usage.refresh('1 minute');
      yield* Effect.sleep('200 millis');
      expect(asked()).toBe(2);
    }),
  );
});

test('refresh asks again at once, and it also asks by itself every so often', async () => {
  const times = (home: string, usage: typeof Usage.Service, n: number) =>
    until(usage, () => lines(join(home, 'asked')).length >= n);
  // Only a refresh can be the second time here…
  await run([], (usage, home) =>
    Effect.gen(function* () {
      yield* until(usage, answered);
      yield* usage.refresh();
      yield* times(home, usage, 2);
    }),
  );
  // …and only the clock here.
  await run([], (usage, home) => times(home, usage, 3), { every: '100 millis' });
});

test('without the CLIs there is nothing to say, and a first failure is tried again sooner', async () => {
  await run(
    [],
    (usage, home) =>
      Effect.gen(function* () {
        expect(said(yield* until(usage, answered))).toBe('C –  C –');
        expect((yield* usage.rows).map((r) => r.problem)).toEqual(['failed', 'failed']);
        expect(lines(join(home, 'asked'))).toEqual([]);
        const first = yield* usage.rows;
        yield* Effect.sleep('250 millis');
        expect(yield* usage.rows).not.toBe(first);
      }),
    { bins: ['/nowhere'], retry: '100 millis', every: '100 millis' },
  );
});
