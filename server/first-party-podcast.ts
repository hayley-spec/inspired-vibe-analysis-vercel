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

/** Verify a dedicated show linked from the company’s own website. */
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

/** Read only show-level listing metadata and dated records explicitly typed as episodes. */
export function podcastListingStats(html:string, now=Date.now()): {episodes:number|null;latestEpisode:string|null} {
 const schema=html.match(/<script\b(?=[^>]*\bid=["']?schema:show(?:["']|\s|>))[^>]*>([\s\S]*?)<\/script>/i)?.[1];
 let total:number|null=null;
 const trusted=(n:unknown)=>{const k=typeof n==="number"?n:typeof n==="string"&&/^\d{1,5}$/.test(n)?Number(n):NaN; return Number.isSafeInteger(k)&&k>0&&k<=50000?k:null;};
 const dates:number[]=[];
 const add=(d:unknown)=>{if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}/.test(d))return;const t=Date.parse(d);if(Number.isFinite(t)&&t<=now)dates.push(t);};
 if(schema)try{
  const m=JSON.parse(schema);
  if(["PodcastSeries","CreativeWorkSeries"].includes(m["@type"])){
   total=trusted(m.numberOfEpisodes);
   for (const e of [m.episode,m.hasPart].flat().filter(Boolean).slice(0,150))
     if(e["@type"]==="PodcastEpisode")add(e.datePublished);
  }
 }catch{}
 // Apple show information can be exposed in labeled rows instead of schema.
 const visible=cleanText(html);
 const info=visible.match(/\b(?:Years Active|Years active)\s+(?:19|20)\d\d(?:\s*[-–—]\s*(?:19|20)\d\d)?\s+Episodes\s+([0-9]{1,5})\s+(?:Rating|Copyright|Show Website)\b/);
 if(total===null&&info)total=trusted(info[1]);
 // Some Apple show pages expose dates as time tags adjacent to episode content.
 for (const card of html.matchAll(/<article\b[^>]*>([\s\S]{1,20000}?)<\/article>/gi)){
  if(!/data-testid=["']episode-content__summary["']/i.test(card[1])||!/\/podcast\/[^"']+\?i=\d+/i.test(card[1]))continue;
  const date=card[1].match(/<time\b[^>]*\bdatetime=["']([^"']+)["']/i)?.[1];add(date);
 }
 return {episodes:total,latestEpisode:dates.length?new Date(Math.max(...dates)).toISOString():null};
}

export function companyPodcastPoints(show:FirstPartyPodcast|null, metrics:ReturnType<typeof podcastListingStats>,now=Date.now()):number{
 if(!show)return 0;
 const eps=metrics.episodes??0;
 const inventory=eps>=25?0.3:eps>=5?0.15:0;
 const age=metrics.latestEpisode?(now-Date.parse(metrics.latestEpisode))/86400000:Infinity;
 // Unknown cadence adds no bonus; it is not a reason to erase a verified archive.
 const recent=age>=0&&age<=90?0.3:age>90&&age<=365?0.15:0;
 return Math.min(1.5,0.9+inventory+recent);
}
