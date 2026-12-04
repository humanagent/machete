import { expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Layer } from 'effect';
import { ContextStore } from '../../../apps/copilot/services/ContextStore';
import { filesAt, runInTempDir } from '../../support/fakes';

const layer = (dir: string) => ContextStore.layer.pipe(Layer.provide(filesAt(dir)));
const load = Effect.service(ContextStore).pipe(Effect.flatMap((s) => s.load));
const MARKDOWN = '# Interview\n\n- **Company:** Akash\n- Names: Home Node, Cheng\n';

test('empty when there is no file', async () => {
  expect(await runInTempDir(layer, () => load)).toBe('');
});

test('reads context.md as it was written', async () => {
  const context = await runInTempDir(
    layer,
    () => load,
    (dir) => writeFile(join(dir, 'context.md'), MARKDOWN),
  );
  expect(context).toBe(MARKDOWN);
});

test('save writes the text unchanged, the last save wins', async () => {
  const saved = await runInTempDir(layer, (dir) =>
    Effect.service(ContextStore).pipe(
      Effect.flatMap((s) => Effect.all([s.save('first'), s.save(MARKDOWN)], { concurrency: 'unbounded' })),
      Effect.andThen(Effect.promise(() => readFile(join(dir, 'context.md'), 'utf8'))),
    ),
  );
  expect(saved).toBe(MARKDOWN);
});
