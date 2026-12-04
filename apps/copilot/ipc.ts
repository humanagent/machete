// IPC contract of Copilot's panels: its own and Context's.
import { Schema } from 'effect';
import type { CopilotState, Session, TranscriptLine } from './domain';

// MARK: Copilot

export const CopilotCommand = Schema.TaggedUnion({
  Layout: { width: Schema.Number, height: Schema.Number },
  /** Press-and-move anywhere on the panel moves it: where the drag started, then how far it went. */
  DragStart: {},
  DragMove: { dx: Schema.Number, dy: Schema.Number },
  SetQuestion: { question: Schema.String },
  Ask: { question: Schema.String },
  Collapse: {},
  ToggleFollow: {},
  ToggleListening: {},
  ShowSessions: {},
  OpenSession: { id: Schema.String },
  Reset: {},
  Login: {},
  SetCardHeight: { height: Schema.Number, persist: Schema.Boolean },
  Copy: { text: Schema.String },
  OpenContext: {},
  OpenTrace: {},
});
export type CopilotCommand = typeof CopilotCommand.Type;

export interface CopilotKeys {
  readonly listen: string;
  readonly reset: string;
}

/** A state on its way to the panel: the transcripts, by far the largest parts, only come when they changed. */
export type PanelUpdate = Omit<CopilotState, 'lines' | 'session'> & {
  readonly lines?: ReadonlyArray<TranscriptLine>;
  readonly session?: Session | null;
};

/** What the copilot preload exposes as `window.machete`. */
export interface CopilotBridge {
  readonly onState: (listener: (state: PanelUpdate) => void) => () => void;
  /** The shortcuts shown on the panel, as signs ("⌥↩"). */
  readonly onKeys: (listener: (keys: CopilotKeys) => void) => () => void;
  readonly send: (command: CopilotCommand) => void;
}

// MARK: Context

export const ContextRequest = Schema.TaggedUnion({
  Get: {},
  Set: { context: Schema.String },
  Close: {},
});
export type ContextRequest = typeof ContextRequest.Type;

/** Replies, by request tag. */
export const ContextReply = {
  Get: Schema.String,
  Set: Schema.Void,
  Close: Schema.Void,
} as const;
export type ContextReply<T extends ContextRequest['_tag']> = (typeof ContextReply)[T]['Type'];

/** The panel was opened. */
export interface ContextShown {
  /** Bumped on every open. */
  readonly opened: number;
}

/** What the context preload exposes as `window.context`. */
export interface ContextBridge {
  readonly onState: (listener: (state: ContextShown) => void) => () => void;
  readonly request: (request: ContextRequest) => Promise<unknown>;
}
