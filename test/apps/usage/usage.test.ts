import { describe, expect, test } from 'bun:test';
import {
  accountsOf,
  type Answer,
  claudePlan,
  clock,
  CODEX_ASKS,
  isCodexReply,
  learn,
  lineOf,
  parseClaude,
  parseCodex,
  planName,
  type Row,
  withPlan,
} from '../../../apps/usage/usage';

const now = new Date(2026, 11, 26, 13, 0);
const claude = (result: string) => JSON.stringify({ type: 'result', is_error: false, result });

// What the CLIs printed on 2026-12-26, with other numbers.
const USAGE = `You are currently using your subscription to power your Claude Code usage

Current session: 2% used · 3h of 5h · resets Dec 26 at 3pm (America/Buenos_Aires)
Current week (all models): 36% used · day 7 of 7 · resets Dec 27 at 6am (America/Buenos_Aires)
Current week (Fable): 9% used · resets Dec 27 at 6am (America/Buenos_Aires)

What's contributing to your usage?
Last 24h · 47 requests · 3 sessions
  44%  Start fresh when you switch tasks · run /clear`;
const WARNING =
  'Warning: this sign-in can end at any time from now until 2026-12-29. Run claude auth login now.\n';
const SIGNED_OUT = `Estimated cost:        $0.0000
Total duration (API):  0s
Usage:                 0 input, 0 output, 0 cache read, 0 cache write`;

const weekOf = (answer: Answer) => (answer._tag === 'Week' ? answer.week : answer);

describe('Claude', () => {
  test('the week of all models, not the session or one model', () => {
    expect(weekOf(parseClaude(claude(USAGE), now))).toEqual({
      percent: 36,
      resets: new Date(2026, 11, 27, 6),
    });
  });

  test('a warning before it changes nothing', () => {
    expect(parseClaude(claude(WARNING + USAGE), now)).toEqual(parseClaude(claude(USAGE), now));
  });

  test('signed out, it tells what the session cost', () => {
    expect(parseClaude(claude(SIGNED_OUT), now)).toEqual({ _tag: 'SignedOut' });
    expect(parseClaude(claude('Not logged in · Please run /login'), now)).toEqual({ _tag: 'SignedOut' });
  });

  test('without the weekly line, or without JSON, it fails: never a 0', () => {
    const without = USAGE.replace(/Current week \(all models\).*\n/, '');
    expect(parseClaude(claude(without), now)._tag).toBe('Failed');
    for (const broken of ['', '{"result": "Curr', '{}', 'Current week (all models): 36% used'])
      expect(parseClaude(broken, now)._tag).toBe('Failed');
  });

  test('a week not started has no reset; minutes and midnight are read', () => {
    const line = (text: string) => weekOf(parseClaude(claude(`Current week (all models): ${text}`), now));
    expect(line('0% used')).toEqual({ percent: 0 });
    expect(line('100% used · resets Dec 28 at 5:50pm (X)')).toEqual({
      percent: 100,
      resets: new Date(2026, 11, 28, 17, 50),
    });
    expect(line('1% used · resets Dec 28 at 12am (X)')).toMatchObject({ resets: new Date(2026, 11, 28, 0) });
    expect(line('1% used · resets Dec 28 at 12pm (X)')).toMatchObject({ resets: new Date(2026, 11, 28, 12) });
  });

  test('a reset in January, seen in December, is next year’s', () => {
    expect(
      weekOf(parseClaude(claude('Current week (all models): 4% used · resets Jan 2 at 6am (X)'), now)),
    ).toEqual({ percent: 4, resets: new Date(2027, 0, 2, 6) });
  });
});

describe('plans', () => {
  test('Claude: the tier when it says more, else the subscription', () => {
    const plan = (status: unknown) => claudePlan(JSON.stringify(status));
    expect(plan({ email: 'someone', subscriptionType: 'max', planTier: 'max_20x' })).toBe('Max 20x');
    expect(plan({ subscriptionType: 'team', planTier: 'other' })).toBe('Team');
    expect(plan({ subscriptionType: 'pro' })).toBe('Pro');
    expect(plan({ loggedIn: false, subscriptionType: null, planTier: null })).toBeUndefined();
    expect(claudePlan('')).toBeUndefined();
  });

  test('Codex: names for people, and one we don’t know is still readable', () => {
    expect(
      [
        'prolite',
        'promax',
        'plus',
        'self_serve_business_prolite',
        'enterprise_cbp_automation',
        'edu_plus',
      ].map(planName),
    ).toEqual(['Pro Lite', 'Pro Max', 'Plus', 'Business', 'Enterprise', 'Edu Plus']);
    expect(planName('unknown')).toBeUndefined();
  });
});

describe('Codex', () => {
  const week = { usedPercent: 2, windowDurationMins: 10080, resetsAt: 1798846135 };
  const session = { usedPercent: 71, windowDurationMins: 300, resetsAt: 1798300000 };
  const reply = (rateLimits: unknown) =>
    JSON.stringify({ id: 2, result: { rateLimits, accountId: 'someone' } });
  const expected = { percent: 2, resets: new Date(1798846135000) };

  test('the weekly window, whichever of the two it is', () => {
    expect(weekOf(parseCodex(reply({ primary: week, secondary: null })))).toEqual(expected);
    expect(weekOf(parseCodex(reply({ primary: session, secondary: week })))).toEqual(expected);
  });

  test('its plan comes with it', () => {
    expect(weekOf(parseCodex(reply({ primary: week, planType: 'prolite' })))).toEqual({
      ...expected,
      plan: 'Pro Lite',
    });
  });

  test('without one, or with broken JSON, it fails', () => {
    expect(parseCodex(reply({ primary: session, secondary: null }))._tag).toBe('Failed');
    expect(parseCodex('{"id":2,"result":{"rateLim')._tag).toBe('Failed');
    expect(parseCodex('{"id":2,"error":{"message":"overloaded"}}')._tag).toBe('Failed');
  });

  test('signed out', () => {
    const line =
      '{"id":2,"error":{"code":-32600,"message":"codex account authentication required to read rate limits"}}';
    expect(parseCodex(line)).toEqual({ _tag: 'SignedOut' });
  });

  test('its answer is told from the notifications and the first reply', () => {
    expect(isCodexReply(reply({ primary: week }))).toBe(true);
    for (const other of ['{"id":1,"result":{}}', '{"method":"account/updated","params":{}}', ''])
      expect(isCodexReply(other)).toBe(false);
    expect(CODEX_ASKS.filter(isCodexReply)).toHaveLength(1);
  });
});

test('accounts: the default first, the others by name, Codex last', () => {
  const found = accountsOf({
    home: '/h',
    claude: true,
    folders: ['.claude-work', '.claude-home'],
    codex: true,
  });
  expect(found.map((a) => [a.name, a.configDir])).toEqual([
    ['Claude', undefined],
    ['Home', '/h/.claude-home'],
    ['Work', '/h/.claude-work'],
    ['Codex', undefined],
  ]);
  expect(accountsOf({ home: '/h', claude: false, folders: [], codex: false })).toEqual([]);
});

describe('what the menu says', () => {
  const [account] = accountsOf({ home: '/h', claude: true, folders: [], codex: false });
  const fresh: Row = { account: account! };
  const known = learn(fresh, { _tag: 'Week', week: { percent: 36, resets: new Date(2026, 11, 27, 6) } }, now);

  test('a number, or a dash when there is none', () => {
    expect(lineOf(known)).toBe('Claude   36%   resets Sun 6am');
    expect(lineOf(fresh)).toBe('Claude   –');
  });

  test('0% is a number', () => {
    expect(lineOf(learn(fresh, { _tag: 'Week', week: { percent: 0 } }, now))).toBe('Claude   0%');
  });

  test('after a failure: the last number and when it was', () => {
    const later = new Date(2026, 11, 26, 14, 5);
    const old = learn(known, { _tag: 'Failed', reason: 'timed out' }, later);
    expect(lineOf(old)).toBe('Claude   36%   at Sat 1pm');
    expect(lineOf(learn(fresh, { _tag: 'Failed', reason: 'x' }, later))).toBe('Claude   –');
    expect(lineOf(learn(old, { _tag: 'Week', week: { percent: 40 } }, later))).toBe('Claude   40%');
  });

  test('the plan by the name; it stays when only the plan, or everything, fails', () => {
    const week: Answer = { _tag: 'Week', week: { percent: 36 } };
    const row = learn(fresh, withPlan(week, 'Max 20x'), now);
    expect(lineOf(row)).toBe('Claude · Max 20x   36%');
    expect(lineOf(learn(row, withPlan(week, undefined), now))).toBe('Claude · Max 20x   36%');
    expect(lineOf(learn(row, withPlan(week, 'Pro'), now))).toBe('Claude · Pro   36%');
    expect(lineOf(learn(row, { _tag: 'Failed', reason: 'x' }, now))).toBe(
      'Claude · Max 20x   36%   at Sat 1pm',
    );
  });

  test('signed out', () => {
    const out = learn(known, { _tag: 'SignedOut' }, now);
    expect(lineOf(out)).toBe('Claude   sign in');
  });

  test('hours', () => {
    expect([0, 6, 12, 21].map((h) => clock(new Date(2026, 0, 1, h)))).toEqual(['12am', '6am', '12pm', '9pm']);
    expect(clock(new Date(2026, 0, 1, 17, 5))).toBe('5:05pm');
  });
});
