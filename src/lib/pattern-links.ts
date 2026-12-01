// A pattern's links: pages (e.g. video tutorials) to open alongside it.

/**
 * The web address typed in `input`, as stored: https:// is added when no
 * scheme is typed, as phones often share addresses without one. Undefined
 * unless it is an http or https address of a named site, so a link can
 * never run a script.
 */
export function linkUrl(input: string): string | undefined {
  const typed = input.trim();
  if (!typed) return undefined;
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(typed)
    ? typed
    : `https://${typed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (!url.hostname.includes(".")) return undefined;
  return url.href;
}

const youtubeHosts = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
]);
const videoId = /^[\w-]{11}$/;

/**
 * Where a stored link (see `linkUrl`) plays inside the app, beside the
 * pattern: for a YouTube video, its privacy-enhanced player, starting where
 * the link points. Undefined for links that only open in their own tab.
 */
export function embedUrl(link: string): string | undefined {
  const url = new URL(link);
  const id =
    url.hostname === "youtu.be"
      ? url.pathname.slice(1)
      : !youtubeHosts.has(url.hostname)
        ? undefined
        : url.pathname === "/watch"
          ? url.searchParams.get("v")
          : /^\/shorts\/([^/]+)$/.exec(url.pathname)?.[1];
  if (!id || !videoId.test(id)) return undefined;
  const embed = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
  const start = seconds(url.searchParams.get("t"));
  if (start) embed.searchParams.set("start", String(start));
  return embed.href;
}

/** A YouTube time like 95, 95s or 1m35s, in seconds. */
function seconds(time: string | null): number | undefined {
  const match = time && /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time);
  if (!match) return undefined;
  const [, hours = "0", minutes = "0", secs = "0"] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(secs);
}

/** The site a stored link is on, for a link without a label. */
export function linkSite(link: string): string {
  return new URL(link).hostname.replace(/^www\./, "");
}
