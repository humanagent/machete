import { expect, test } from 'bun:test';
import { parseVideo, playerUrl, shortcutAction } from '../../../apps/video/youtube';

const ID = 'dQw4w9WgXcQ';

test('reads the video from every kind of YouTube link', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PL123&index=2`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `  https://www.youtube.com/watch?v=${ID}\n`,
  ])
    expect(parseVideo(link)).toEqual({ id: ID, start: 0 });
});

test('keeps where it starts', () => {
  expect(parseVideo(`https://youtu.be/${ID}?t=90`)?.start).toBe(90);
  expect(parseVideo(`https://youtu.be/${ID}?t=90s`)?.start).toBe(90);
  expect(parseVideo(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)?.start).toBe(90);
  expect(parseVideo(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`)?.start).toBe(3723);
  expect(parseVideo(`https://www.youtube.com/embed/${ID}?start=42`)?.start).toBe(42);
  expect(parseVideo(`https://youtu.be/${ID}?t=soon`)?.start).toBe(0);
});

test('anything else is not a video', () => {
  for (const text of [
    '',
    'hello',
    ID,
    'https://www.youtube.com/',
    'https://www.youtube.com/@channel',
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/playlist?list=${ID}`,
    `https://evil.com/watch?v=${ID}`,
    `https://youtube.com.evil.com/watch?v=${ID}`,
    `javascript:alert(1)//youtu.be/${ID}`,
    `ftp://youtu.be/${ID}`,
  ])
    expect(parseVideo(text)).toBeUndefined();
});

test('the player plays it alone, from where it starts', () => {
  expect(playerUrl({ id: ID, start: 0 })).toBe(
    `https://www.youtube.com/embed/${ID}?autoplay=1&playsinline=1&rel=0`,
  );
  expect(playerUrl({ id: ID, start: 90 })).toContain('&start=90');
});

test('⇧⌘R with a new link in the clipboard switches the video, even while one is showing', () => {
  const a = { id: ID, start: 0 };
  const b = { id: 'aaaaaaaaaaa', start: 0 };
  expect(shortcutAction(true, b, a)).toBe('load');
  expect(shortcutAction(false, b, a)).toBe('load');
  expect(shortcutAction(true, { id: ID, start: 30 }, a)).toBe('load');
  expect(shortcutAction(true, a, a)).toBe('hide');
  expect(shortcutAction(true, undefined, a)).toBe('hide');
  expect(shortcutAction(false, a, a)).toBe('resume');
  expect(shortcutAction(false, undefined, undefined)).toBe('resume');
});
