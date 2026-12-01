// What the main process and the window say to each other. Every message is checked against its schema.
import { Schema } from 'effect';

export const CHANNELS = { state: 'video:state', command: 'video:command' } as const;

/** `playing`: a video is loaded (the bar shrinks to a handle); `error`: the last link wasn't a video. */
export const VideoState = Schema.Struct({ playing: Schema.Boolean, error: Schema.Boolean });
export type VideoState = typeof VideoState.Type;

export const VideoCommand = Schema.TaggedUnion({
  Open: { link: Schema.String },
  Hide: {},
});
export type VideoCommand = typeof VideoCommand.Type;

export interface VideoBridge {
  readonly onState: (listener: (state: VideoState) => void) => () => void;
  readonly send: (command: VideoCommand) => void;
}
