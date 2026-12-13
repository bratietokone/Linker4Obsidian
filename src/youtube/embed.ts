export function youtubeEmbed(text: string): string | null {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  const youtubeHost = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host);
  const shortHost = ['youtu.be', 'www.youtu.be'].includes(host);
  if (!youtubeHost && !shortHost) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;
  if (shortHost) videoId = parts[0] || null;
  else if (parts[0] === 'watch') videoId = url.searchParams.get('v');
  else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) videoId = parts[1] || null;
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return null;
  const normalized = new URL('https://www.youtube.com/watch');
  normalized.searchParams.set('v', videoId);
  const timestamp = url.searchParams.get('t') || url.searchParams.get('start');
  if (timestamp && /^[\dhms]+$/i.test(timestamp)) normalized.searchParams.set('t', timestamp);
  return `![](${normalized.toString()})`;
}
