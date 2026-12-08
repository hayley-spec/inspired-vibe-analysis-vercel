import { extractMetrics, pageLinks, readableText, type SocialEvidence } from "./discovery";
import type { FirstPartyPodcast } from "./first-party-podcast";
import { searchLinks } from "./supplemental";
import { normalizeSocialLink } from "../shared/social-input";

const platforms = ["instagram", "youtube", "linkedin", "tiktok", "facebook", "x"] as const;
type Platform = typeof platforms[number];
export type CompanySocialProfile = { platform: Platform; url: string; sourceUrl: string; sourceType?: "profile-backlink" };
type Page = { url: string; html: string };
type Read = (url: string, timeout: number) => Promise<{ ok: boolean; body: string; finalUrl: string }>;

const key = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const visible = (html: string) => readableText(html
  .replace(/<!--[^]*?-->/g, " ")
  .replace(/&(?:#x202f|#8239|nbsp|#160);/gi, " ")
  .replace(/&(?:amp|#38);/gi, "&"));

function appleShowId(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.hostname !== "podcasts.apple.com" || u.port || u.username || u.password || u.searchParams.has("i")) return null;
    return u.pathname.match(/^\/(?:[a-z]{2}\/)?podcast\/(?:[^/]+\/)?id(\d+)\/?$/i)?.[1] ?? null;
  } catch { return null; }
}

function companyProfile(platform: Platform, url: string): string | null {
  if (platform === "youtube") {
    try {
      const u = new URL(url);
      // Publisher notes may link to a channel's Videos, Shorts, or Streams tab.
      // Keep the channel identity, without accepting a video or playlist URL.
      u.pathname = u.pathname.replace(/^(\/@[^/]+|\/(?:channel|c|user)\/[^/]+)\/(?:videos|shorts|streams)\/?$/i, "$1");
      return normalizeSocialLink("youtube", u.href);
    } catch { return null; }
  }
  if (platform === "facebook" || platform === "x") {
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^www\./i,"").toLowerCase();
      const path = u.pathname.replace(/\/$/,"");
      const expected = platform === "facebook" ? host === "facebook.com" : host === "x.com" || host === "twitter.com";
      if (!expected || !/^https?:$/.test(u.protocol) || u.port || u.username || u.password ||
          !/^\/[a-z0-9_.-]{2,100}$/i.test(path) ||
          /^\/(?:home|share|sharer|sharer\.php|profile\.php|intent|search|login|about|help|watch|reels?|marketplace|groups|events|settings|privacy|terms|explore|i|compose|notifications|messages)$/i.test(path)) return null;
      return platform === "facebook" ? "https://www.facebook.com" + path : "https://x.com" + path;
    } catch { return null; }
  }
  if (platform !== "linkedin") return normalizeSocialLink(platform, url);
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/$/, "");
    if (u.protocol !== "https:" || !/^(?:www\.)?linkedin\.com$/i.test(u.hostname) || u.port || u.username || u.password || !/^\/company\/[\w-]+$/i.test(path)) return null;
    return "https://www.linkedin.com" + path;
  } catch { return null; }
}

/** Only publisher-written episode summaries, explicitly labeled for the scanned company.
 * Never collect the host/guest link block. The scorer decides how to use these profiles. */
export function extractCompanySocial(html: string, sourceUrl: string, brandAliases: string[]): CompanySocialProfile[] {
  const brands = new Set(brandAliases.map(key).filter(b => b.length >= 4));
  const candidates = new Map<Platform, Map<string, number>>();
  const summaries = html.matchAll(/<div\b[^>]*data-testid\s*=\s*["']episode-content__summary["'][^>]*>([\s\S]{1,12000}?)<\/div>/gi);
  for (const [, summary] of summaries) {
    // Links are frequently plain text on Apple; preserve hrefs when the publisher renders anchors.
    const text = visible(summary.replace(/<a\b[^>]*href\s*=\s*["'](https?:\/\/[^"'<>\s]+)["'][^>]*>[\s\S]*?<\/a>/gi, " $1 "));
    const heading = /\b(?:follow|connect with)\s+([\p{L}\p{N} &.'’_-]{2,85}?)(?=\s*:?\s+(?:IG|Instagram|TikTok|YouTube|LinkedIn)\s*:|\s*:\s*https?:\/\/)/giu;
    const seen = new Set<string>();
    for (const match of text.matchAll(heading)) {
      if (!brands.has(key(match[1]))) continue;
      const block = text.slice(match.index + match[0].length, match.index + match[0].length + 900)
        .split(/\b(?:follow|connect with|about|meet|subscribe)\s+/i, 1)[0];
      for (const link of block.matchAll(/\b(IG|Instagram|TikTok|YouTube|LinkedIn)\s*:\s*(https?:\/\/[^\s<>]+)/gi)) {
        const label = link[1].toLowerCase();
        const platform = (label === "ig" ? "instagram" : label) as Platform;
        const url = companyProfile(platform, link[2].replace(/[.,;)]+$/, ""));
        if (!url || seen.has(url)) continue;
        seen.add(url);
        if (!candidates.has(platform)) candidates.set(platform, new Map());
        const counts = candidates.get(platform)!;
        counts.set(url, (counts.get(url) ?? 0) + 1);
      }
    }
  }
  return platforms.flatMap(platform => {
    const options = [...(candidates.get(platform) ?? [])].sort((a, b) => b[1] - a[1]);
    // Conflicting publisher links with no clear leading candidate are not verified.
    const best = options[0];
    return best && (!options[1] || best[1] > options[1][1]) ? [{ platform, url: best[0], sourceUrl }] : [];
  });
}

export type VerifiedPodcastListing = {url:string;html:string};

export async function discoverPodcastListing(show: FirstPartyPodcast | null, companyUrl: string, pages: Page[], read: Read): Promise<VerifiedPodcastListing | null> {
  if (!show) return null;
  const page = pages.find(p => p.url.replace(/\/$/, "") === show.url.replace(/\/$/, ""));
  const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
  if (hostOf(show.url) !== hostOf(companyUrl)) return null;
  const showResponse = page ? null : await read(show.url, 4500);
  if (!page && (!showResponse?.ok || hostOf(showResponse.finalUrl) !== hostOf(companyUrl))) return null;
  const showHtml = page?.html ?? showResponse!.body;
  const main = showHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? showHtml;
  const listing = pageLinks(main, show.url).find(url => appleShowId(url));
  if (!listing) return null;
  const response = await read(listing, 5000);
  if (!response.ok || appleShowId(response.finalUrl) !== appleShowId(listing)) return null;
  const title = visible(response.body.match(/<h1\b[^>]*>([\s\S]{1,350}?)<\/h1>/i)?.[1] ?? "");
  if (!title || key(title) !== key(show.title)) return null;
  return { url: response.finalUrl, html: response.body };
}

export async function discoverCompanySocial(show: FirstPartyPodcast | null, companyUrl: string, companyName: string, pages: Page[], read: Read): Promise<CompanySocialProfile[]> {
  const listing=await discoverPodcastListing(show,companyUrl,pages,read);
  return listing ? extractCompanySocial(listing.html,listing.url,[companyName,new URL(companyUrl).hostname.replace(/^www\./,"").split(".")[0]]) : [];
}

/** Only count public metrics from the same verified company profile; missing counts remain unknown. */
export async function readVerifiedCompanyMetrics(profiles: CompanySocialProfile[], existing: SocialEvidence[], read: Read): Promise<SocialEvidence[]> {
  const known = new Set(existing.map(profile => profile.url.toLowerCase()));
  const supported = profiles.filter((p): p is CompanySocialProfile & { platform: "instagram" | "tiktok" | "youtube" } =>
    (p.platform === "instagram" || p.platform === "tiktok" || p.platform === "youtube") && !known.has(p.url.toLowerCase()));
  return Promise.all(supported.slice(0, 3).map(async profile => {
    const r = await read(profile.url, 3500).catch(() => null);
    const sameProfile = r?.ok && companyProfile(profile.platform, r.finalUrl)?.toLowerCase() === profile.url.toLowerCase();
    const metrics = sameProfile && r ? extractMetrics(profile.platform, r.body, profile.url) : [];
    return { platform: profile.platform, url: profile.url, supplied: false, linkedFromWebsite: false,
      status: metrics.length ? "public-metrics" : "metrics-unavailable", metrics,
      note: metrics.length ? "Counts from the company profile corroborated by the publisher; not authenticated analytics."
        : "The company profile was verified, but its public counts were unavailable." };
  }));
}

/** A corroborated company channel establishes half of the presence credit, not performance. */
export function socialPresencePoints(points: number, hasVerifiedCompanyProfile: boolean): number {
  return Math.min(1.25, Math.max(points, hasVerifiedCompanyProfile ? 1.25 / 2 : 0));
}

const plainKey = (value:string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const host = (raw:string) => { try { return new URL(raw).hostname.toLowerCase().replace(/^www\./,""); } catch { return ""; } };
const searchable = (value:string) => value.replace(/["<>\r\n]/g," ").trim();
const platformHosts = ["instagram.com", "youtube.com", "linkedin.com/company", "tiktok.com", "facebook.com", "x.com"];
export type CompanySocialSearch = { status:"checked"|"partial"|"unavailable"; profiles:CompanySocialProfile[] };

/** A matching search result alone is never company evidence. Verify the profile header and a link to the exact company host. */
export function verifySearchedCompanyProfile(platform:Platform, url:string, html:string, companyName:string, companyUrl:string, founderNames:string[]):CompanySocialProfile | null {
  const brand = plainKey(companyName);
  const companyHost = host(companyUrl);
  if (!companyHost || brand.length < 3 || /(?:checkpoint|\/login|captcha)/i.test(url)) return null;
  const cap = html.slice(0,400_000);
  const title = visible(cap.match(/<title\b[^>]*>([\s\S]{1,350}?)<\/title>/i)?.[1] ?? "");
  const heading = visible(cap.match(/<h1\b[^>]*>([\s\S]{1,350}?)<\/h1>/i)?.[1] ?? "");
  const names = founderNames.map(plainKey).filter(n => n.length >= 4 && n !== brand);
  const matchingHeader = [title,heading].map(plainKey).some(label =>
    !!label && (label === brand || label.startsWith(brand + " ")) &&
    !names.some(n => (" " + label + " ").includes(" " + n + " ")) &&
    !/\b(?:fan page|unofficial|parody|fan account|reviews of|former)\b/i.test(label));
  if (!matchingHeader || !pageLinks(cap,url).some(link=>host(link)===companyHost)) return null;
  const canonical = companyProfile(platform,url);
  return canonical ? {platform,url:canonical,sourceUrl:canonical,sourceType:"profile-backlink"} : null;
}

/** Optional authenticated fallback. An unconfigured provider makes no requests. */
export async function searchBrave(query:string, key = process.env.BRAVE_SEARCH_API_KEY, request:typeof fetch = fetch):Promise<string[] | null> {
  if (!key?.trim()) return null;
  const endpoint = new URL("https://api.search.brave.com/res/v1/web/search");
  endpoint.search = new URLSearchParams({ q:query, count:"8", safesearch:"moderate" }).toString();
  try {
    const r = await request(endpoint,{redirect:"error",signal:AbortSignal.timeout(4200),headers:{Accept:"application/json","X-Subscription-Token":key}});
    if (!r.ok) return null;
    const data = await r.json() as {web?:{results?:{url?:unknown}[]}};
    if (!data || typeof data !== "object") return null;
    if (data.web?.results === undefined) return [];
    return Array.isArray(data.web.results) ? data.web.results.flatMap(x => typeof x?.url === "string" ? [x.url] : []).slice(0,8) : null;
  } catch { return null; }
}

export async function searchCompanySocial(companyName:string, companyUrl:string, founderNames:string[], known:CompanySocialProfile[], read:Read):Promise<CompanySocialSearch> {
  const name = searchable(companyName);
  const site = host(companyUrl);
  if (!name || !site) return {status:"unavailable",profiles:[]};
  const scopes = "(" + platformHosts.map(p=>"site:"+p).join(" OR ") + ")";
  const queries = ['"'+name+'" '+scopes,...[...new Set(founderNames.map(searchable).filter(Boolean))].slice(0,4)
    .map(person=>'"'+person+'" "'+name+'" '+scopes)];
  const reads = await Promise.all(queries.map(async q=>{
    const r = await read("https://html.duckduckgo.com/html/?q="+encodeURIComponent(q),4200).catch(()=>null);
    if (r?.ok && host(r.finalUrl)==="html.duckduckgo.com" && !/challenge-form|anomaly-modal|captcha/i.test(r.body))
      return searchLinks(r.body,8);
    return searchBrave(q);
  }));
  const available = reads.filter((r):r is string[]=>r!==null);
  if (!available.length) return {status:"unavailable",profiles:[]};
  const knownPlatforms = new Set(known.map(p=>p.platform));
  const unique = new Map<string,{platform:Platform,url:string}>();
  // Interleave query results so a founder-specific query is not crowded out by the company-only query.
  for(let i=0;i<8;i++) for(const group of available){
    const raw=group[i]; if(!raw) continue;
    for(const platform of platforms){
      if(knownPlatforms.has(platform)) continue;
      const url=companyProfile(platform,raw);
      if(url && unique.size<8) unique.set(url.toLowerCase(),{platform,url});
    }
  }
  const profiles = await Promise.all([...unique.values()].map(async ({platform,url})=>{
    const r=await read(url,3800).catch(()=>null);
    if(!r?.ok || companyProfile(platform,r.finalUrl)?.toLowerCase()!==url.toLowerCase()) return null;
    return verifySearchedCompanyProfile(platform,url,r.body,companyName,companyUrl,founderNames);
  }));
  const valid=profiles.filter((p):p is CompanySocialProfile=>p!==null);
  return {status:available.length===reads.length?"checked":"partial",profiles:platforms.flatMap(platform=>{
    const matches=valid.filter(p=>p.platform===platform);
    return matches.length===1?matches:[];
  })};
}
