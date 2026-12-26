// Asks each plan's own CLI how much of the week it has used, every few minutes while it's shown. The CLIs do the
// signing in: no token is read here. Never logged: who the accounts are, or what the CLIs printed.
import { homedir, userInfo } from 'node:os';
import {
  Context,
  Duration,
  Effect,
  FiberHandle,
  FileSystem,
  Layer,
  Option,
  Ref,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { AppPaths } from '../../../core/services/AppPaths';
import { readJson } from '../../../core/services/JsonFile';
import { Settings } from '../../../core/services/Settings';
import {
  type Account,
  accountsOf,
  type Answer,
  claudePlan,
  CODEX_ASKS,
  isCodexReply,
  learn,
  parseClaude,
  parseCodex,
  type Row,
  withPlan,
} from '../usage';

export interface UsageOptions {
  readonly home: string;
  /** Where the CLIs may be: an app opened from Finder doesn't get the terminal's PATH. */
  readonly bins: ReadonlyArray<string>;
  readonly every: Duration.Input;
  /** After a first failure, sooner. */
  readonly retry: Duration.Input;
  readonly timeout: Duration.Input;
  /** For the plan's name, asked apart: without it there is still a number to show. */
  readonly planTimeout: Duration.Input;
}
export const defaultOptions = (home = homedir()): UsageOptions => ({
  home,
  bins: [
    `${home}/.local/bin`,
    `${home}/.claude/local`,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    `${home}/.bun/bin`,
    `${home}/.volta/bin`,
    `${home}/.npm-global/bin`,
  ],
  every: '10 minutes',
  retry: '1 minute',
  timeout: '30 seconds',
  planTimeout: '5 seconds',
});

export interface UsageShape {
  readonly rows: Effect.Effect<ReadonlyArray<Row>>;
  readonly changes: Stream.Stream<ReadonlyArray<Row>>;
  readonly shown: Effect.Effect<boolean>;
  readonly show: (on: boolean) => Effect.Effect<void>;
  /** Asks again now, unless it's already asking, it's off, or it asked less than `olderThan` ago. */
  readonly refresh: (olderThan?: Duration.Input) => Effect.Effect<void>;
}

/** The only part of Claude Code's own file we look at: whether it has an account. */
const ClaudeFile = Schema.Struct({ oauthAccount: Schema.Struct({}) });

export class Usage extends Context.Service<Usage, UsageShape>()('machete/Usage') {
  static readonly layerWith = (options: UsageOptions) =>
    Layer.effect(
      Usage,
      Effect.gen(function* () {
        const { home, bins } = options;
        const settings = yield* Settings;
        const { supportDir } = yield* AppPaths;
        const fs = yield* FileSystem.FileSystem;
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const rows = yield* SubscriptionRef.make<ReadonlyArray<Row>>([]);
        const asking = yield* Ref.make(false);
        const askedAt = yield* Ref.make(0);
        const work = yield* FiberHandle.make<void, never>();

        const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));
        const hasAccount = (file: string) =>
          readJson(ClaudeFile, file).pipe(
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.map(Option.isSome),
          );
        const find = Effect.gen(function* () {
          const all = yield* fs
            .readDirectory(home)
            .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
          const folders = yield* Effect.filter(
            all.filter((f) => f.startsWith('.claude-')),
            (f) => hasAccount(`${home}/${f}/.claude.json`),
          );
          return accountsOf({
            home,
            claude: yield* hasAccount(`${home}/.claude.json`),
            folders,
            codex: yield* exists(`${home}/.codex/auth.json`),
          });
        });

        /** Its whole environment. Not ours: a CLAUDE_* or ANTHROPIC_* in it would change whose usage it tells. */
        const run = (account: Account) =>
          ({
            cwd: supportDir,
            env: {
              HOME: home,
              USER: userInfo().username,
              PATH: [...bins, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
              DISABLE_AUTOUPDATER: '1',
              ...(account.configDir === undefined ? {} : { CLAUDE_CONFIG_DIR: account.configDir }),
            },
            stderr: 'ignore',
            forceKillAfter: '1 second',
          }) as const;

        const ask = (account: Account) =>
          Effect.gen(function* () {
            const bin = yield* Effect.findFirst(
              bins.map((dir) => `${dir}/${account.kind}`),
              exists,
            );
            if (Option.isNone(bin)) return { _tag: 'Failed', reason: 'CLI not found' } satisfies Answer;
            if (account.kind === 'claude') {
              // Safe mode: no hooks, plugins or MCP servers of theirs run for this. No session is saved either.
              const args = [
                '-p',
                '/usage',
                '--output-format',
                'json',
                '--safe-mode',
                '--no-session-persistence',
              ];
              const out = yield* spawner.string(
                ChildProcess.make(bin.value, args, { ...run(account), stdin: 'ignore' }),
              );
              const answer = parseClaude(out, new Date());
              if (answer._tag !== 'Week') return answer;
              const status = yield* spawner
                .string(
                  ChildProcess.make(bin.value, ['auth', 'status', '--json'], {
                    ...run(account),
                    stdin: 'ignore',
                  }),
                )
                .pipe(
                  Effect.scoped,
                  Effect.timeout(options.planTimeout),
                  Effect.orElseSucceed(() => ''),
                );
              return withPlan(answer, claudePlan(status));
            }
            const server = yield* spawner.spawn(
              ChildProcess.make(bin.value, ['app-server'], {
                ...run(account),
                // Left open: it leaves when its input ends, answered or not.
                stdin: {
                  stream: Stream.fromIterable(CODEX_ASKS.map((l) => `${l}\n`)).pipe(
                    Stream.concat(Stream.never),
                    Stream.encodeText,
                  ),
                },
              }),
            );
            const reply = yield* server.stdout.pipe(
              Stream.decodeText(),
              Stream.splitLines,
              Stream.filter(isCodexReply),
              Stream.runHead,
            );
            return Option.match(reply, {
              onNone: (): Answer => ({ _tag: 'Failed', reason: 'no answer' }),
              onSome: parseCodex,
            });
          }).pipe(
            // Closing the scope kills the process and whatever it started.
            Effect.scoped,
            Effect.timeoutOrElse({
              duration: options.timeout,
              orElse: () => Effect.succeed<Answer>({ _tag: 'Failed', reason: 'timed out' }),
            }),
            Effect.catch(() => Effect.succeed<Answer>({ _tag: 'Failed', reason: 'could not run' })),
          );

        /** Every account, two at a time (each Claude Code takes 200 MB while it answers). True if all answered. */
        const askAll = Effect.gen(function* () {
          yield* Ref.set(askedAt, Date.now());
          const accounts = yield* find;
          yield* SubscriptionRef.update(rows, (before) =>
            accounts.map((account) => ({ ...before.find((r) => r.account.id === account.id), account })),
          );
          const answers = yield* Effect.forEach(
            accounts,
            (account) =>
              Effect.gen(function* () {
                const answer = yield* ask(account);
                if (answer._tag === 'Failed')
                  yield* Effect.logWarning(`usage: ${account.kind}: ${answer.reason}`);
                yield* SubscriptionRef.update(rows, (all) =>
                  all.map((r) => (r.account.id === account.id ? learn(r, answer, new Date()) : r)),
                );
                return answer._tag !== 'Failed';
              }),
            { concurrency: 2 },
          );
          return answers.every(Boolean);
        }).pipe((all) =>
          Ref.set(asking, true).pipe(Effect.andThen(all), Effect.ensuring(Ref.set(asking, false))),
        );

        const loop = Effect.gen(function* () {
          let failures = 0;
          while (true) {
            failures = (yield* askAll) ? 0 : failures + 1;
            yield* Effect.sleep(failures === 1 ? options.retry : options.every);
          }
        });
        // One fiber does all the asking, so no account is ever asked twice at once; starting it again resets its wait.
        const start = FiberHandle.run(work, loop).pipe(Effect.asVoid);
        const shown = Effect.map(settings.get, (s) => s.showUsage);
        if (yield* shown) yield* start;

        return {
          rows: SubscriptionRef.get(rows),
          changes: SubscriptionRef.changes(rows),
          shown,
          show: (on) =>
            settings.update({ showUsage: on }).pipe(
              Effect.catch((e) => Effect.logWarning(`usage: ${e.message}`)),
              Effect.andThen(
                on ? start : FiberHandle.clear(work).pipe(Effect.andThen(SubscriptionRef.set(rows, []))),
              ),
            ),
          refresh: (olderThan = 0) =>
            Effect.gen(function* () {
              if (!(yield* shown) || (yield* Ref.get(asking))) return;
              if (Date.now() - (yield* Ref.get(askedAt)) < Duration.toMillis(olderThan)) return;
              yield* start;
            }),
        } satisfies UsageShape;
      }),
    );
  static readonly layer = Layer.unwrap(Effect.sync(() => Usage.layerWith(defaultOptions())));
}
