import { expect, test } from 'bun:test';
import { lateBy, rendererName, STALL_MS, stallLine } from '../../../apps/trace/stall';

test('a wake-up on time or early is 0 late', () => {
  expect(lateBy(1_000, 1_000)).toBe(0);
  expect(lateBy(1_000, 900)).toBe(0);
});

test('a wake-up after a 109 s freeze is 109 s late, past the stall threshold', () => {
  const late = lateBy(1_000, 110_000);
  expect(late).toBe(109_000);
  expect(late >= STALL_MS).toBe(true);
});

test('the stall line says how long and from when', () => {
  const from = new Date(2026, 11, 8, 10, 33, 8).getTime();
  expect(stallLine(from, from + 109_000)).toBe('trace: MAIN STALLED 109.0s, from 10:33:08');
});

test('names a renderer by its folder, or its file, or its id', () => {
  expect(rendererName('file:///A/Machete.app/renderer/copilot/index.html', 3)).toBe('copilot');
  expect(rendererName('file:///A/renderer/copilot/index.html?x=1#y', 3)).toBe('copilot');
  expect(rendererName('file:///A/renderer/clipboard.html', 4)).toBe('clipboard');
  expect(rendererName('file:///A/renderer/index.html', 5)).toBe('#5');
  expect(rendererName('', 6)).toBe('#6');
});
