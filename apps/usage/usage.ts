// How much of its week each Claude and Codex plan has used: what the CLIs answer, and how the menu says it.
import { Option, Schema } from 'effect';

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly kind: 'claude' | 'codex';
  /** CLAUDE_CONFIG_DIR. The default account has none: naming its folder makes Claude Code look for another login. */
  readonly configDir?: string;
}

export interface Week {
  /** Of the week, used: 0 to 100. */
  readonly percent: number;
  readonly resets?: Date;
  /** "Max 20x", "Team", "Pro Lite" */
  readonly plan?: string;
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

/** The week with its plan, when we know it. */
export const withPlan = (answer: Answer, plan: string | undefined): Answer =>
  answer._tag === 'Week' && plan !== undefined ? { _tag: 'Week', week: { ...answer.week, plan } } : answer;

/** A plan as its CLI writes it, for people: max_20x is "Max 20x". One we don't know yet is still readable. */
export const planName = (id: string | null | undefined): string | undefined => {
  if (!id || id === 'unknown' || id === 'other') return undefined;
  if (id === 'prolite') return 'Pro Lite';
  if (id === 'promax') return 'Pro Max';
  // How a company pays for it is of no use here.
  if (id.startsWith('self_serve_business')) return 'Business';
  if (id.startsWith('enterprise') || id === 'ent26') return 'Enterprise';
  return id
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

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
  ...(found.claude ? [{ id: 'claude', name: 'Claude', kind: 'claude' } as const] : []),
  ...[...found.folders].sort().map((folder): Account => {
    const name = named(folder);
    return {
      id: folder,
      name,
      kind: 'claude',
      configDir: `${found.home}/${folder}`,
    };
  }),
  ...(found.codex ? [{ id: 'codex', name: 'Codex', kind: 'codex' } as const] : []),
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

const ClaudeStatus = Schema.fromJsonString(
  Schema.Struct({
    subscriptionType: Schema.optional(Schema.NullOr(Schema.String)),
    planTier: Schema.optional(Schema.NullOr(Schema.String)),
  }),
);

/** The plan in what `claude auth status --json` printed. Only the tier tells Max 5x from 20x; a team's is "other". */
export const claudePlan = (stdout: string): string | undefined => {
  const status = Option.getOrUndefined(Schema.decodeUnknownOption(ClaudeStatus)(stdout));
  const tier = status?.planTier;
  return planName(tier && tier !== 'other' ? tier : status?.subscriptionType);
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
          planType: Schema.optional(Schema.NullOr(Schema.String)),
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
  const resets = found.resetsAt === null ? undefined : new Date(found.resetsAt * 1000);
  return withPlan(week(found.usedPercent, resets), planName(result?.rateLimits.planType));
};

// MARK: Shown

/** A failure keeps the last number; without one, there is none to show. A week without its plan keeps the last plan. */
export const learn = (row: Row, answer: Answer, at: Date): Row => {
  const { account, last } = row;
  if (answer._tag === 'Week')
    return { account, last: { ...(last?.plan ? { plan: last.plan } : {}), ...answer.week, at } };
  if (answer._tag === 'SignedOut') return { account, problem: 'signed-out' };
  return { account, ...(last ? { last } : {}), problem: 'failed' };
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 6am, 5:50pm */
export const clock = (d: Date): string => {
  const minutes = d.getMinutes() === 0 ? '' : `:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getHours() % 12 || 12}${minutes}${d.getHours() < 12 ? 'am' : 'pm'}`;
};

/** "Work · Max 20x   36%   resets Sun 6am" */
export const lineOf = ({ account, last, problem }: Row): string =>
  [
    last?.plan ? `${account.name} · ${last.plan}` : account.name,
    ...(problem === 'signed-out' ? ['sign in'] : [last ? `${last.percent}%` : '–']),
    ...(problem === 'failed' && last ? [`at ${DAYS[last.at.getDay()]} ${clock(last.at)}`] : []),
    ...(problem === undefined && last?.resets
      ? [`resets ${DAYS[last.resets.getDay()]} ${clock(last.resets)}`]
      : []),
  ].join('   ');
