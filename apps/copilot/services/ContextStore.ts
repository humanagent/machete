// Copilot's context in <support>/context.md: whatever was pasted (Markdown or plain text), sent with every request.
import { Context, Effect, FileSystem, Layer, Path, Semaphore } from 'effect';
import { StorageError } from '../../../core/errors';
import { AppPaths } from '../../../core/services/AppPaths';

export interface ContextStoreShape {
  /** Empty when there is no file yet. */
  readonly load: Effect.Effect<string>;
  readonly save: (context: string) => Effect.Effect<void, StorageError>;
}

export class ContextStore extends Context.Service<ContextStore, ContextStoreShape>()('machete/ContextStore') {
  static readonly layer = Layer.effect(
    ContextStore,
    Effect.gen(function* () {
      const { contextFile } = yield* AppPaths;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      // Saved as you type: one write at a time, the last one wins.
      const turn = yield* Semaphore.make(1);
      return {
        load: fs.readFileString(contextFile).pipe(Effect.orElseSucceed(() => '')),
        save: (context) =>
          Effect.gen(function* () {
            yield* fs.makeDirectory(path.dirname(contextFile), { recursive: true });
            const tmp = `${contextFile}.tmp`;
            yield* fs.writeFileString(tmp, context);
            yield* fs.rename(tmp, contextFile);
          }).pipe(
            turn.withPermits(1),
            Effect.mapError(
              (e) => new StorageError({ message: `Could not save ${contextFile}: ${String(e)}` }),
            ),
          ),
      } satisfies ContextStoreShape;
    }),
  );
}
