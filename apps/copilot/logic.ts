// Pure rules of the assistant: prompt building, follow-mode silence, question detection.
// No I/O, so everything here is unit tested directly.
import { Option, Schema } from 'effect';
import type { Speaker } from '../../core/domain';
import type { Exchange, Profile, TranscriptLine } from './domain';
import { Strings } from './strings';

export const speakerLabel = (s: Speaker): 'Me' | 'Them' => (s === 'me' ? 'Me' : 'Them');

const TAG_EDGES = /^[\s*`.[\]<>]+|[\s*`.[\]<>]+$/g;

/** Whether a Follow answer still on its way can be shown: far enough in that it isn't going to be just SILENT. */
export const showsWhileStreaming = (partial: string): boolean => {
  const t = partial
    .trim()
    .replace(/^[^A-Za-z0-9]+/, '')
    .toUpperCase();
  return t.length > 8 && !t.startsWith('SILENT') && !t.startsWith('NOTHING');
};

/** Follow mode's "nothing to say" tag, only when it stands on a line of its own. */
export const isSilent = (text: string): boolean =>
  text.split('\n').some((line) => {
    const t = line.replace(TAG_EDGES, '').toUpperCase();
    return t === 'SILENT' || t === 'NOTHING';
  });

/** Whether someone just asked something: a question mark, or a sentence that starts like a question. */
export const looksLikeQuestion = (text: string): boolean => {
  const t = text.toLowerCase().trim();
  if (t.includes('?') || t.includes('¿')) return true;
  const parts = t.split(/[.!]/).filter((p) => p.length > 0);
  const last = (parts.at(-1) ?? t).replace(/^ +| +$/g, '');
  return Strings.questionStarters.some((starter) => last.startsWith(starter));
};

/** Instructions sent with every request: the bot's prompt plus the shared rules. */
export const systemPrompt = (profile: Pick<Profile, 'instructions'>): string =>
  `${profile.instructions}\n\n${Strings.baseRules}`;

export interface PromptInput {
  readonly lines?: ReadonlyArray<Pick<TranscriptLine, 'speaker' | 'text'>>;
  readonly partialMe?: string;
  readonly partialThem?: string;
  /** Earlier exchanges, not including the one being asked. */
  readonly exchanges?: ReadonlyArray<Pick<Exchange, 'answer' | 'isFollow' | 'typed'>>;
  readonly context?: string;
}

/** The user turn: context, live transcript, recent history and the task. */
export const buildPrompt = (question: string, input: PromptInput = {}): string => {
  const { lines = [], partialMe = '', partialThem = '', exchanges = [], context = '' } = input;
  const transcript = lines.slice(-300).map((l) => `${speakerLabel(l.speaker)}: ${l.text}`);
  if (partialThem) transcript.push(`Them: ${partialThem}`);
  if (partialMe) transcript.push(`Me: ${partialMe}`);

  const task = question === '' ? Strings.defaultTask : question;
  const history = exchanges.slice(-4).flatMap((e) => {
    if (e.answer == null) return [];
    if (e.isFollow) return [`You (follow-mode suggestion): ${e.answer}`];
    return [`Me: ${e.typed === '' ? '(asked for help with the screen)' : e.typed}\nYou: ${e.answer}`];
  });
  const ctx = context.trim();

  const c = ctx === '' ? '' : `Context about me / this session:\n<context>\n${ctx}\n</context>\n`;
  const t =
    transcript.length === 0
      ? ''
      : `Live transcript of the current conversation ("Me" = my microphone, "Them" = the other people / computer audio):\n<transcript>\n${transcript.join('\n')}\n</transcript>\n`;
  const h =
    history.length === 0 ? '' : `Earlier in this chat:\n<history>\n${history.join('\n\n')}\n</history>\n`;
  return `${c}\nAttached is a screenshot of my screen right now.\n${t}\n${h}\nTask: ${task}`;
};

/** Mean absolute difference (0-255) between two screen fingerprints; 255 when they can't be compared. */
export const fingerprintDifference = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
  if (a.length !== b.length || a.length === 0) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return sum / a.length;
};

/** Whether something was said since `lastLine`. By id: the count stops growing at the cap, and starts over on New chat. */
export const newSpeech = (
  lines: ReadonlyArray<Pick<TranscriptLine, 'id'>>,
  lastLine: string | undefined,
): boolean => {
  const last = lines.at(-1)?.id;
  return last !== undefined && last !== lastLine;
};

/** m:ss */
export const clock = (secs: number): string =>
  `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

/** Whole seconds recorded, across pauses. */
export const recordedSeconds = (
  s: { readonly isPaused: boolean; readonly listenStart: number | null; readonly recordedBefore: number },
  now: number,
): number => {
  const current = s.isPaused || s.listenStart == null ? 0 : (now - s.listenStart) / 1000;
  return Math.max(0, Math.floor(s.recordedBefore + current));
};

/** The recorded second at which audio heard at `at` (epoch ms) began. The transcript commits a line seconds after it
 * started, so `now` would place it late, after what the other side said meanwhile. Audio from before the last resume,
 * or while paused, has no place on this clock: it gets `now`'s second, as before. */
export const offsetAt = (
  s: { readonly isPaused: boolean; readonly listenStart: number | null; readonly recordedBefore: number },
  at: number | undefined,
  now: number,
): number => {
  const latest = recordedSeconds(s, now);
  if (at === undefined || s.isPaused || s.listenStart == null || at < s.listenStart) return latest;
  return Math.min(latest, Math.max(0, Math.floor(s.recordedBefore + (at - s.listenStart) / 1000)));
};

/** Lines in the order they were said: by when they began, ties kept in the order they came. */
export const bySaid = <L extends Pick<TranscriptLine, 'offset'>>(lines: ReadonlyArray<L>): Array<L> =>
  [...lines].sort((a, b) => a.offset - b.offset);

/** Text of a transcript for the clipboard. */
export const transcriptText = (lines: ReadonlyArray<TranscriptLine>): string =>
  lines.map((l) => `${clock(l.offset)} ${speakerLabel(l.speaker)}: ${l.text}`).join('\n');

/** Whether the answer card below the bar shows. */
export const cardVisible = (s: {
  readonly collapsed: boolean;
  readonly cardOpen: boolean;
  readonly loggedIn: boolean | null;
  readonly isThinking: boolean;
  readonly exchanges: ReadonlyArray<unknown>;
  readonly errorText: string | null;
  readonly page: 'chat' | 'sessions' | 'session';
}): boolean =>
  !s.collapsed &&
  (s.cardOpen ||
    s.loggedIn === false ||
    s.isThinking ||
    s.exchanges.length > 0 ||
    s.errorText != null ||
    s.page !== 'chat');

/** A model's title, cleaned: one line, no quotes or trailing period, at most 80 characters. */
export const cleanTitle = (raw: string): string =>
  (raw.trim().split('\n')[0] ?? '')
    .replace(/^["'“”‘’*#\s]*title:[*\s]*/i, '')
    .replace(/^["'“”‘’*#\s]+|["'“”‘’*.\s]+$/g, '')
    .slice(0, 80);

/** "Thu, Nov 26, 2026" */
export const dayLabel = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

/** "3:01 PM" */
export const timeLabel = (ms: number): string =>
  new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "45s", "36m", "1h 9m" */
export const durationLabel = (secs: number): string => {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

// MARK: Spelling a saved transcript right

/** A bot's names and terms: one per line (commas work too), each once. */
export const termsOf = (words: string): Array<string> => [
  ...new Set(
    words
      .split(/[\n,]/)
      .map((w) => w.trim())
      .filter((w) => w !== ''),
  ),
];

/** Lines sent to the model at once. */
export const CORRECTION_CHUNK = 150;

/** What the model is given: the terms, and the lines numbered from `from`. */
export const correctionText = (
  terms: ReadonlyArray<string>,
  lines: ReadonlyArray<Pick<TranscriptLine, 'speaker' | 'text'>>,
  from: number,
): string =>
  `<terms>\n${terms.join('\n')}\n</terms>\n<transcript>\n${lines
    .map((l, i) => `${from + i} ${speakerLabel(l.speaker)}: ${l.text}`)
    .join('\n')}\n</transcript>`;

const Corrections = Schema.Array(Schema.Struct({ n: Schema.Number, text: Schema.String }));
export type Corrections = typeof Corrections.Type;

/** The model's reply, parsed: a JSON list of { n, text }, maybe fenced. Anything else is no corrections. */
export const parseCorrections = (raw: string): Corrections => {
  const json = raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  return Schema.decodeUnknownOption(Schema.fromJsonString(Corrections))(json).pipe(
    Option.getOrElse(() => []),
  );
};

/** How much a corrected line may differ in length: a name respelled, not a sentence rewritten. */
const fixesOnlyWords = (before: string, after: string): boolean =>
  Math.abs(after.length - before.length) <= Math.max(16, before.length * 0.3);

/** The lines with the corrections that fit applied; each changed line keeps what was heard. */
export const applyCorrections = <L extends TranscriptLine>(
  lines: ReadonlyArray<L>,
  corrections: Corrections,
): { readonly lines: Array<L>; readonly changed: number; readonly refused: Array<string> } => {
  const byLine = new Map(corrections.map((c) => [c.n, c.text.trim()]));
  const refused: Array<string> = [];
  let changed = 0;
  const out = lines.map((l, i) => {
    const text = byLine.get(i);
    if (text === undefined || text === '' || text === l.text) return l;
    if (!fixesOnlyWords(l.text, text)) {
      refused.push(`line ${i}: rewritten, not respelled`);
      return l;
    }
    changed++;
    return { ...l, text, heard: l.heard ?? l.text };
  });
  for (const n of byLine.keys())
    if (!Number.isInteger(n) || n < 0 || n >= lines.length) refused.push(`line ${n}: no such line`);
  return { lines: out, changed, refused };
};
