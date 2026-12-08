import { pageLinks, readableText } from "./discovery";

type Page = { url: string; html: string };
type Read = (url: string, timeout: number) => Promise<{ ok: boolean; body: string; finalUrl: string }>;
export type FirstPartyPodcast = { title: string; hosts: string[]; url: string };

function siteKey(url: string, base?: string) {
  try {
    const u = new URL(url, base);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search) return null;
    return { host: u.hostname.replace(/^www\./, ""), path: u.pathname.replace(/\/$/, "") || "/", url: u.origin + u.pathname };
  } catch { return null; }
}

function cleanText(html: string) {
  return readableText(html.replace(/&(?:rsquo|#39|#8217);/gi, "’").replace(/&(?:amp|#38);/gi, " and ").replace(/&nbsp;|&#160;/gi, " "));
}

function verifiedShow(page: Page): FirstPartyPodcast | null {
  const main = page.html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? page.html;
  const title = cleanText(main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  if (title.length < 3 || title.length > 150 || /^(our show|podcasts?|episodes?|listen|home)$/i.test(title)) return null;
  const linkedShow = pageLinks(main, page.url).some(link => {
    const u = new URL(link);
    return (u.hostname === "open.spotify.com" && /^\/show\/[\da-z]+\/?$/i.test(u.pathname)) ||
      (u.hostname === "podcasts.apple.com" && /\/podcast\/.+\/id\d+\/?$/i.test(u.pathname) && !u.searchParams.has("i"));
  });
  if (!linkedShow || !/\bepisodes?\b/i.test(cleanText(main))) return null;

  // Accept a dedicated “Your hosts” label followed by its heading, not
  // interview bylines, guest names, or unordered names from the full page.
  const label = /<([\w-]+)\b[^>]*>\s*(?:(?:meet|your|our|the)\s+)?(?:your\s+|our\s+|the\s+)?hosts?\s*:?\s*<\/\1>\s*<h[2-4]\b[^>]*>([\s\S]{1,240}?)<\/h[2-4]>/i.exec(main);
  const hosts = label ? cleanText(label[2]).replace(/[.!]$/, "").split(/\s+and\s+|\s*&\s*|\s*,\s*/i).map(n => n.trim()) : [];
  const names = hosts.length <= 4 && hosts.every(n => /^[\p{Lu}][\p{L}.'’\-]*(?:\s+[\p{Lu}][\p{L}.'’\-]*){1,4}$/u.test(n)) ? [...new Set(hosts)] : [];
  return { title, hosts: names, url: page.url };
}

/** Independently verified report evidence. Never feeds the existing scoring rubric. */
export async function discoverFirstPartyPodcast(home: Page, pages: Page[], read: Read): Promise<FirstPartyPodcast | null> {
  const site = siteKey(home.url);
  if (!site) return null;
  const candidates = new Map<string, string>();
  const markup = home.html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, "");
  for (const match of markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = match[1].match(/(?:^|\s)href\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    const u = siteKey(href, home.url);
    if (!u || u.host !== site.host || u.path === site.path || u.path === "/") continue;
    const label = cleanText(match[2]);
    if (!/^(?:(?:our|the)\s+)?(?:show|podcast|podcasts)\s*[.!]?$/i.test(label) && !/^\/(?:podcasts?|show)\/?$/i.test(u.path)) continue;
    candidates.set(u.path, u.url);
    if (candidates.size === 3) break;
  }
  const checks = await Promise.all([...candidates].map(async ([path, url]) => {
    const cached = pages.find(p => {
      const u = siteKey(p.url); return u?.host === site.host && u.path === path;
    });
    if (cached) return verifiedShow(cached);
    const r = await read(url, 4800).catch(() => null);
    const u = r?.ok ? siteKey(r.finalUrl) : null;
    if (!r || !u || u.host !== site.host || u.path === "/" || u.path === site.path) return null;
    return verifiedShow({ url: u.url, html: r.body });
  }));
  return checks.find(show => show?.hosts.length) ?? checks.find(show => show !== null) ?? null;
}
