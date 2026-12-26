// How much of its week each Claude and Codex plan has used: what the CLIs answer, and how the menu bar says it.
import { Option, Schema } from 'effect';

export interface Account {
  readonly id: string;
  readonly name: string;
  /** What stands for it in the menu bar. */
  readonly letter: string;
  readonly kind: 'claude' | 'codex';
  /** CLAUDE_CONFIG_DIR. The default account has none: naming its folder makes Claude Code look for another login. */
  readonly configDir?: string;
}

export interface Week {
  /** Of the week, used: 0 to 100. */
  readonly percent: number;
  readonly resets?: Date;
}
export type Answer =
  | { readonly _tag: 'Week'; readonly week: Week }
  | { readonly _tag: 'SignedOut' }
  | { readonly _tag: 'Failed'; readonly reason: string };

/** An account and the last we know of it. */
export interface Row {
  readonly account: Account;
  readonly last?: Week & { readonly at: Date };
  readonly problem?: 'signed-out' | 'failed';
}

const failed = (reason: string): Answer => ({ _tag: 'Failed', reason });
const week = (percent: number, resets: Date | undefined): Answer => ({
  _tag: 'Week',
  week: { percent: Math.round(percent), ...(resets === undefined ? {} : { resets }) },
});

// MARK: Accounts

const named = (folder: string) => {
  const name = folder.replace(/^\.claude-/, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** The default Claude first, the others by name, Codex last. `folders`: the `.claude-*` ones with an account. */
export const accountsOf = (found: {
  readonly home: string;
  readonly claude: boolean;
  readonly folders: ReadonlyArray<string>;
  readonly codex: boolean;
}): ReadonlyArray<Account> => [
  ...(found.claude ? [{ id: 'claude', name: 'Claude', letter: 'C', kind: 'claude' } as const] : []),
  ...[...found.folders].sort().map((folder): Account => {
    const name = named(folder);
    return {
      id: folder,
      name,
      letter: name.charAt(0),
      kind: 'claude',
      configDir: `${found.home}/${folder}`,
    };
  }),
  ...(found.codex ? [{ id: 'codex', name: 'Codex', letter: 'X', kind: 'codex' } as const] : []),
];

// MARK: Claude

const ClaudeAnswer = Schema.fromJsonString(Schema.Struct({ result: Schema.String }));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 27 at 6am": no year, so the one that leaves it nearest to now. */
const resetOf = (text: string, now: Date): Date | undefined => {
  const m = text.match(/resets ([A-Z][a-z]{2}) (\d{1,2})(?: at|,) (\d{1,2})(?::(\d{2}))?(am|pm)/);
  const month = MONTHS.indexOf(m?.[1] ?? '');
  if (!m || month < 0) return undefined;
  const hour = (Number(m[3]) % 12) + (m[5] === 'pm' ? 12 : 0);
  const away = (d: Date) => Math.abs(d.getTime() - now.getTime());
  return [-1, 0, 1]
    .map((y) => new Date(now.getFullYear() + y, month, Number(m[2]), hour, Number(m[4] ?? 0)))
    .reduce((a, b) => (away(b) < away(a) ? b : a));
};

/** What `claude -p /usage --output-format json` printed. */
export const parseClaude = (stdout: string, now: Date): Answer => {
  const answer = Schema.decodeUnknownOption(ClaudeAnswer)(stdout);
  if (Option.isNone(answer)) return failed('not the JSON we expected');
  const { result } = answer.value;
  const line = result.split('\n').find((l) => l.startsWith('Current week (all models):'));
  const used = line?.match(/: (\d+(?:\.\d+)?)% used/)?.[1];
  if (line !== undefined && used !== undefined) return week(Number(used), resetOf(line, now));
  // Without a plan to report on, /usage tells what the session cost.
  if (result.includes('Estimated cost:') || /not logged in|\/login/i.test(result))
    return { _tag: 'SignedOut' };
  return failed('no weekly line');
};

// MARK: Codex

const WEEK_MINUTES = 7 * 24 * 60;
const Window = Schema.NullOr(
  Schema.Struct({
    usedPercent: Schema.Number,
    windowDurationMins: Schema.NullOr(Schema.Number),
    resetsAt: Schema.NullOr(Schema.Number),
  }),
);
const CodexReply = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.Literal(2),
    result: Schema.optional(
      Schema.Struct({
        rateLimits: Schema.Struct({
          primary: Schema.optional(Window),
          secondary: Schema.optional(Window),
        }),
      }),
    ),
    error: Schema.optional(Schema.Struct({ message: Schema.String })),
  }),
);

/** What `codex app-server` is told, a line each. The reply to the last one is what we want. */
export const CODEX_ASKS: ReadonlyArray<string> = [
  {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { clientInfo: { name: 'machete', version: '1' } },
  },
  { jsonrpc: '2.0', method: 'initialized' },
  { jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read' },
].map((ask) => JSON.stringify(ask));

/** Whether a line answers the last ask: the rest are notifications. */
export const isCodexReply = (line: string): boolean => /"id":\s*2\b/.test(line);

export const parseCodex = (line: string): Answer => {
  const reply = Schema.decodeUnknownOption(CodexReply)(line);
  if (Option.isNone(reply)) return failed('not the JSON we expected');
  const { result, error } = reply.value;
  if (error) return /auth|log ?in/i.test(error.message) ? { _tag: 'SignedOut' } : failed('refused');
  // The week can be either window: the other is the 5-hour one, when there is one.
  const found = [result?.rateLimits.primary, result?.rateLimits.secondary].find(
    (w) => w?.windowDurationMins === WEEK_MINUTES,
  );
  if (!found) return failed('no weekly window');
  return week(found.usedPercent, found.resetsAt === null ? undefined : new Date(found.resetsAt * 1000));
};

// MARK: Shown

/** A failure keeps the last number; without one, there is none to show. */
export const learn = (row: Row, answer: Answer, at: Date): Row => {
  const { account, last } = row;
  if (answer._tag === 'Week') return { account, last: { ...answer.week, at } };
  if (answer._tag === 'SignedOut') return { account, problem: 'signed-out' };
  return { account, ...(last ? { last } : {}), problem: 'failed' };
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 6am, 5:50pm */
export const clock = (d: Date): string => {
  const minutes = d.getMinutes() === 0 ? '' : `:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getHours() % 12 || 12}${minutes}${d.getHours() < 12 ? 'am' : 'pm'}`;
};

/** "C 6  A 36  R 3  X 2" */
export const titleOf = (rows: ReadonlyArray<Row>): string =>
  rows.map(({ account, last }) => `${account.letter} ${last?.percent ?? '–'}`).join('  ');

/** "Work   36%   resets Sun 6am" */
export const lineOf = ({ account, last, problem }: Row): string =>
  [
    account.name,
    ...(problem === 'signed-out' ? ['sign in'] : [last ? `${last.percent}%` : '–']),
    ...(problem === 'failed' && last ? [`at ${DAYS[last.at.getDay()]} ${clock(last.at)}`] : []),
    ...(problem === undefined && last?.resets
      ? [`resets ${DAYS[last.resets.getDay()]} ${clock(last.resets)}`]
      : []),
  ].join('   ');
