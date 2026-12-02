// Which video a link points to, and the page that plays it alone. Pure: no Electron, so it's tested.

export interface Video {
  readonly id: string;
  /** Where to start, in seconds (from `t=` or `start=`). */
  readonly start: number;
}

const ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/** `90`, `90s`, `1m30s`, `1h2m3s` → seconds; anything else → 0. */
const seconds = (t: string | null): number => {
  if (!t) return 0;
  if (/^\d+s?$/.test(t)) return Number.parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || !t) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
};

/** The video in a YouTube link (watch, youtu.be, shorts, live, embed), or undefined. */
export const parseVideo = (text: string): Video | undefined => {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  const host = url.hostname.toLowerCase();
  let id: string | undefined;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (HOSTS.has(host)) {
    const [, first, second] = url.pathname.split('/');
    if (first === 'watch') id = url.searchParams.get('v') ?? undefined;
    else if (first === 'shorts' || first === 'live' || first === 'embed') id = second;
  }
  if (!id || !ID.test(id)) return undefined;
  return { id, start: seconds(url.searchParams.get('t') ?? url.searchParams.get('start')) };
};

/** The player alone. YouTube refuses an embed with no referrer, so it's loaded with this one. */
export const REFERRER = 'https://machete.com.ar/';
export const playerUrl = (v: Video): string =>
  `https://www.youtube.com/embed/${v.id}?autoplay=1&playsinline=1&rel=0${v.start > 0 ? `&start=${v.start}` : ''}`;

/** True when `link` is a video and not the one already loaded (another id, or another start). */
export const isNewVideo = (link: Video | undefined, current: Video | undefined): link is Video =>
  link !== undefined && (link.id !== current?.id || link.start !== current.start);

/** What ⇧⌘R does: a new link in the clipboard always plays, even with the window up; otherwise it toggles. */
export const shortcutAction = (
  visible: boolean,
  link: Video | undefined,
  current: Video | undefined,
): 'load' | 'resume' | 'hide' => (isNewVideo(link, current) ? 'load' : visible ? 'hide' : 'resume');
