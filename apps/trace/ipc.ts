// What the main process and the Trace panel say to each other. Every message is checked against its schema.
import { Schema } from 'effect';

export const CHANNELS = { state: 'trace:state', command: 'trace:command' } as const;

const Usage = { mb: Schema.Number, cpu: Schema.Number };

export const SampleSchema = Schema.Struct({
  at: Schema.Number,
  lagMs: Schema.Number,
  freeMB: Schema.Number,
  totalMB: Schema.Number,
  machete: Schema.Array(Schema.Struct({ kind: Schema.String, pid: Schema.Number, ...Usage })),
  chrome: Schema.Struct(Usage),
  windowServer: Schema.Struct(Usage),
  top: Schema.Array(Schema.Struct({ name: Schema.String, ...Usage })),
});

export const TraceState = Schema.Struct({
  /** The last samples, oldest first: enough for the panel's lines. */
  recent: Schema.Array(SampleSchema),
  /** How many samples are kept for a saved trace. */
  kept: Schema.Number,
  everyMs: Schema.Number,
  /** The last trace saved, if any. */
  saved: Schema.NullOr(Schema.String),
});
export type TraceState = typeof TraceState.Type;

export const TraceCommand = Schema.TaggedUnion({ Save: {}, Reveal: {}, Close: {} });
export type TraceCommand = typeof TraceCommand.Type;

export interface TraceBridge {
  readonly onState: (listener: (state: TraceState) => void) => () => void;
  readonly send: (command: TraceCommand) => void;
}
