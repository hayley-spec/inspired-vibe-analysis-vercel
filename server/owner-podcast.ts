/** Directory fallback for already verified company leaders. Never scores company ownership. */
import { readableText } from "./discovery";

type Read = (url: string, timeout: number) => Promise<{ ok: boolean; body: string; finalUrl: string }>;
type Row = { kind?: unknown; collectionId?: unknown; collectionName?: unknown; artistName?: unknown; collectionViewUrl?: unknown };
export type OwnerPodcast = { id: string; title: string; url: string; role: "host" | "co-host" };

export const personKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[’']/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const decode = (s: string) => readableText(s.replace(/&(?:amp|#38);/gi,"&").replace(/&(?:apos|#39|#x27);/gi,"'").replace(/&quot;/gi,'"').replace(/&nbsp;/gi," "));
const creditNames = (s: string) => decode(s).split(/\s*(?:&|\band\b|,)\s*/i).map(x=>x.trim()).filter(Boolean);
const fullName = /^[\p{L}][\p{L}.'’-]*(?:\s+[\p{L}][\p{L}.'’-]*){1,5}$/u;

function appleShow(raw: unknown, id: string): URL | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    if (u.origin !== "https://podcasts.apple.com" || u.username || u.password ||
        !new RegExp(`^/[a-z]{2}/podcast/(?:[^/]+/)?id${id}/?$`, "i").test(u.pathname) ||
        u.searchParams.has("i")) return null;
    u.search = ""; u.hash = "";
    return u;
  } catch { return null; }
}

export function verifyOwnerPodcast(name: string, row: Row, page: { body: string; finalUrl: string }): OwnerPodcast | null {
  const id = String(row.collectionId ?? "");
  if (row.kind !== "podcast" || !/^\d{5,16}$/.test(id) || !appleShow(row.collectionViewUrl,id) || !appleShow(page.finalUrl,id)) return null;
  if (typeof row.collectionName !== "string" || typeof row.artistName !== "string") return null;
  const names = creditNames(row.artistName);
  if (!names.length || names.length > 5 || !names.every(n=>fullName.test(n)) || !names.some(n=>personKey(n)===personKey(name))) return null;
  // Only the publisher's distribution-level show metadata is eligible.
  // Do not search episode bodies, guest bios, recommendations or reviews for role keywords.
  const json = page.body.match(/<script\b(?=[^>]*\bid=["']?schema:show(?:["']|\s|>))(?=[^>]*\btype=["']application\/ld\+json["'])[^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!json) return null;
  let s: { "@type"?: unknown; name?: unknown; description?: unknown; url?: unknown };
  try { s=JSON.parse(json); } catch { return null; }
  if (!s || !["CreativeWorkSeries","PodcastSeries"].includes(String(s["@type"])) ||
      typeof s.name!=="string" || !personKey(s.name) || personKey(s.name)!==personKey(row.collectionName) ||
      !appleShow(s.url,id) || typeof s.description!=="string") return null;
  // The show byline must independently match the catalog credits. Apple uses this
  // publisher-provided byline for the show; do not infer authorship from a name elsewhere.
  const header = page.body.match(/<meta\s+name=["']description["']\s+content=["']([^"]*?)["']\s*\/?\s*>/i)?.[1];
  if (!header) return null;
  const expected = personKey(`${row.artistName} ${s.name}`);
  if (!personKey(decode(header).replace(/[’']s\b/gi,"")).includes(expected)) return null;
  const summary = decode(s.description);
  const collective = names.length > 1 && /\b(?:your|our|the) (?:co[- ]?)?hosts (?:are|have|will|bring|share|discuss)\b/i.test(summary);
  const individual = names.length === 1 && /\b(?:your|our|the) host (?:is|has|will|brings|shares|discusses)\b/i.test(summary);
  const byline = summary.match(/(?:^|[.!?]\s+)(?:(?:this|the) (?:podcast|show) is )?hosted by ([^.?!]{3,180})(?:[.!?]|$)/i)?.[1];
  const ordered = (values: string[]) => values.map(personKey).sort().join("|");
  const namedForThisShow = !!byline && ordered(creditNames(byline)) === ordered(names);
  const guestLabels = summary.match(/\b(?:guest|interview with|featuring)\s+[^.!?;]{1,100}/gi) ?? [];
  if ((!collective && !individual && !namedForThisShow) ||
      names.some(n => guestLabels.some(g => (" "+personKey(g)+" ").includes(" "+personKey(n)+" ")))) return null;
  return {id,title:decode(s.name),url:appleShow(s.url,id)!.href,role:names.length>1?"co-host":"host"};
}

export async function discoverOwnerPodcasts(name: string, read: Read): Promise<OwnerPodcast[]> {
  if (!fullName.test(name) || name.length>80) return [];
  const q=new URL("https://itunes.apple.com/search");
  q.search=new URLSearchParams({term:name,media:"podcast",entity:"podcast",country:"US",limit:"8"}).toString();
  const r=await read(q.href,5500).catch(()=>null);
  if (!r?.ok) return [];
  const searchUrl=new URL(r.finalUrl);
  if (searchUrl.origin!==q.origin || searchUrl.pathname!==q.pathname) return [];
  let rows: Row[];
  try { const parsed=JSON.parse(r.body); rows=Array.isArray(parsed.results)?parsed.results.filter((row:unknown)=>!!row&&typeof row==="object"):[]; } catch { return []; }
  const candidates = new Map<string, Row>();
  for (const row of rows.slice(0,8)) {
    const id=String(row.collectionId??"");
    if (row.kind==="podcast" && /^\d{5,16}$/.test(id) && appleShow(row.collectionViewUrl,id) &&
      typeof row.artistName==="string" && creditNames(row.artistName).some(n=>personKey(n)===personKey(name))) {
      if (!candidates.has(id)) candidates.set(id,row);
    }
    if (candidates.size>=3) break;
  }
  const results=await Promise.all([...candidates].map(async ([id,row])=>{
    const page=await read(appleShow(row.collectionViewUrl,id)!.href,4500).catch(()=>null);
    return page?.ok ? verifyOwnerPodcast(name,row,page) : null;
  }));
  return results.filter((p):p is OwnerPodcast=>p!==null);
}
