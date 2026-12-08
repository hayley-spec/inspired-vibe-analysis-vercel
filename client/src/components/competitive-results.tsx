import React, { type ReactNode } from "react";
import { ArrowRight, ArrowUp, ChevronDown, Search } from "lucide-react";
import { VisibilityLogo, VisibilityStar } from "./visibility-brand";
import { FounderFootprintReport } from "./founder-footprint";
import { SupplementaryEvidence } from "./supplementary-evidence";
import type { Pillar, ScoreResult } from "../../../server/analyze";

export type ComparisonResult = ScoreResult & { scanId?: number | null };
type Props = { own: ComparisonResult | null; competitor: ComparisonResult; ownUrl?: string; competitorUrl?: string; reviewUrl: string; onReset?: () => void };
const missing = "No score was returned for this signal.";
const limited = "Only the evidence found in this scan counts; a low provisional score does not prove the channel is absent.";
const descriptions: Record<string, string> = {
  social: "Public social profiles connected to the company. A verified company channel establishes at least 5/10 for presence, not effectiveness.",
  socialEff: "Accessible public audience counts and publishing evidence; not a measure of engagement quality or sales performance.",
  content: "The educational content, publication footprint and on-page search signals found in the reviewed pages.",
  podcast: "Publicly verifiable podcast ownership, distribution and episode evidence.",
  video: "Public video channels, embedded video and visible video publishing evidence.",
  external: "Third-party references, reviews and other public validation found by the scan.",
};

/** Preserve the existing engine’s weighted points, independently of evidence confidence. */
export function signalScore(pillar: Pillar | undefined): number | null {
  if (!pillar || !Number.isFinite(pillar.earned) || !Number.isFinite(pillar.max) || pillar.max <= 0 || pillar.earned < 0 || pillar.earned > pillar.max) return null;
  return pillar.earned;
}
/** Display only: express the existing earned/max ratio out of ten with the approved display floor, without changing weights. */
export function normalizedSignalScore(pillar: Pillar | undefined): number | null {
  const earned = signalScore(pillar);
  if (earned === null || !pillar || earned < 0 || earned > pillar.max) return null;
  const normalized = earned / pillar.max * 10;
  return pillar.status === "unverified" ? normalized : Math.max(1, normalized);
}
function safeUrl(raw: string): string | null {
  try { const u = new URL(raw); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
function Label({ children }: { children: ReactNode }) { return <p className="mb-3 text-xs font-bold uppercase tracking-[.18em] text-brand-navy">{children}</p>; }
function Heading({ children }: { children: ReactNode }) { return <h2 className="mb-4 text-3xl font-bold leading-tight sm:text-4xl" style={{ fontFamily: "Balboa, sans-serif" }}>{children}</h2>; }
function Detail({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <details className="group rounded border border-slate-200 bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">{title}</span>
      <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 group-open:rotate-180" />
    </summary>
    <div className="border-t border-slate-200 p-4 sm:p-5">{children}</div>
  </details>;
}
function ReviewCTA({ url }: { url: string }) { return <a href={safeUrl(url) ?? "#"} className="visibility-cta max-w-full">Book My Competitive Presence Review <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" /></a>; }
function scoreText(p: Pillar | undefined) {
  const score = normalizedSignalScore(p);
  return score === null ? "Not scored" : `${Number(score.toFixed(1))} / 10`;
}
function ProvisionalLabel({ pillar }: { pillar?: Pillar }) {
  return pillar?.status === "unverified" && normalizedSignalScore(pillar) !== null
    ? <span className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">Limited evidence</span>
    : null;
}
function PublicSources({ result, signal }: { result: ComparisonResult | null; signal: string }) {
  if (!result) return <p>No sources available for this company in this run.</p>;
  const specific = signal === "social" || signal === "socialEff" ? result.socialMetrics.map(x => ({ url: x.url, label: `${x.platform} profile — ${x.status === "public-metrics" ? "public metrics found" : "metrics unavailable"}` })) : signal === "podcast" && result.podcastEvidence ? [{ url: result.podcastEvidence.url, label: "Podcast source" }] : [];
  if (signal === "video") {
    for (const profile of result.companySocialProfiles ?? []) {
      if (profile.platform !== "youtube") continue;
      specific.push({ url: profile.url, label: "Verified company YouTube channel" });
      specific.push({ url: profile.sourceUrl, label: profile.sourceType === "profile-backlink" ? "Profile linking back to the company" : "Publisher notes confirming the link" });
    }
  }
  const reviewed = result.sources.filter(x => x.status === "read").slice(0, 4).map(x => ({ url: x.url, label: `Reviewed ${x.kind} page` }));
  const links = [...new Map([...specific, ...reviewed].filter(x => safeUrl(x.url)).map(x => [x.url, x])).values()];
  return <><p className="mb-2 text-xs text-slate-600">{specific.length ? "Profile evidence and reviewed source pages" : "Reviewed source pages; the scanner does not map each observation to an individual page."}</p>{links.length ? <ul className="space-y-2">{links.map(x => <li key={x.url}><a className="break-all text-brand-red underline underline-offset-2" href={safeUrl(x.url)!} target="_blank" rel="noopener noreferrer">{x.label}: {new URL(x.url).hostname}{new URL(x.url).pathname}</a></li>)}</ul> : <p>No accessible source links were returned.</p>}</>;
}
export function EvidenceQuality({ result, label }: { result: ComparisonResult | null; label: string }) {
  if (!result) return <article className="min-w-0 border-t border-slate-300 py-5"><h3 className="font-bold">{label}</h3><p className="mt-3 text-sm">Assessment unavailable; evidence quality cannot be determined.</p></article>;
  const supported = result.pillars.filter(p => p.status !== "unverified").length;
  const unavailableSources = result.sources.filter(p => p.status === "unavailable").length;
  const missingMetrics = result.socialMetrics.filter(p => !p.metrics.length).length;
  const unlinkedProfiles = result.socialMetrics.filter(p => p.supplied && !p.linkedFromWebsite).length;
  const limits = [
    supported < result.pillars.length ? `${result.pillars.length - supported} signal(s) have limited evidence; any calculated scores are provisional.` : null,
    unavailableSources ? `${unavailableSources} source(s) could not be read.` : null,
    result.companySocialSearchStatus === "unavailable" ? "Public social search was unavailable for this scan; site and corroborating sources were still checked." : result.companySocialSearchStatus === "partial" ? "Some public social searches were unavailable; discovery may be incomplete." : null,
    !result.socialMetrics.length ? "No social-profile metrics were returned in this scan." : missingMetrics ? `Public metrics were unavailable for ${missingMetrics} social profile(s).` : null,
    unlinkedProfiles ? `${unlinkedProfiles} supplied social profile(s) were not linked from the company website.` : null,
    result.podcastEvidence && !result.podcastEvidence.verified ? "The supplied podcast could not be verified." : null,
    result.podcastEvidence && !result.podcastEvidence.linkedFromWebsite ? "The supplied podcast was not linked from the company website." : null,
    result.founderEvidence && (!result.founderEvidence.companyMentionsName || result.founderEvidence.status !== "sources-found") ? "The founder lookup lacks a confirmed company-associated match." : null,
  ].filter((x): x is string => !!x);
  return <article className="min-w-0 border-t border-slate-300 py-5"><h3 className="font-bold">{label}</h3><p className="mt-1 break-all text-xs">{result.url}</p><dl className="mt-4 space-y-2 text-sm"><div><dt className="inline font-semibold">Evidence quality: </dt><dd className="inline">{result.confidence ?? "Unavailable"}</dd></div><div><dt className="inline font-semibold">Assessment status: </dt><dd className="inline">{typeof result.provisional === "boolean" ? result.provisional ? "Provisional" : "Evidence supported" : "Unavailable"}</dd></div><div><dt className="inline font-semibold">Signal coverage: </dt><dd className="inline">{supported} of {result.pillars.length} signals supported</dd></div><div><dt className="inline font-semibold">Website pages read: </dt><dd className="inline">{Number.isInteger(result.pagesScanned) && result.pagesScanned >= 0 ? result.pagesScanned : "Unavailable"}</dd></div></dl>{limits.length > 0 && <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">{limits.map(x => <li key={x}>{x}</li>)}</ul>}<p className="mt-4 text-xs leading-relaxed">{result.confidenceNote}</p></article>;
}
function Observation({ pillar, firstPartyPodcast }: { pillar?: Pillar; firstPartyPodcast?: ComparisonResult["firstPartyPodcast"] }) {
  const showUrl = firstPartyPodcast ? safeUrl(firstPartyPodcast.url) : null;
  if (firstPartyPodcast && showUrl) return <div className="space-y-2">
    <p><a className="text-brand-red underline underline-offset-2" href={showUrl} target="_blank" rel="noopener noreferrer">{firstPartyPodcast.title}</a></p>
    {firstPartyPodcast.hosts.length > 0 && <p>Hosted by {firstPartyPodcast.hosts.join(" and ")}.</p>}
    <p className="text-xs text-slate-600">Verified on the company website. This finding does not change the score shown above.</p>
  </div>;
  return <><p>{!pillar ? missing : pillar.status === "unverified" ? limited : pillar.summary}</p>{pillar?.evidence.length ? <ul className="mt-3 list-disc space-y-2 pl-4">{pillar.evidence.map((x, i) => <li key={i}>{x}</li>)}</ul> : null}</>;
}

function CompanyProfiles({ profiles }: { profiles?: ComparisonResult["companySocialProfiles"] }) {
  const labels = {instagram:"Instagram", youtube:"YouTube", linkedin:"LinkedIn (company)", tiktok:"TikTok", facebook:"Facebook", x:"X"};
  const rows = profiles?.filter(row => safeUrl(row.url) && safeUrl(row.sourceUrl)) ?? [];
  if (!rows.length) return null;
  const sources = [...new Map(rows.map(row => [safeUrl(row.sourceUrl)!, row.sourceType])).entries()];
  return <div className="mb-4 space-y-2">
    <p className="font-semibold">Company profiles found</p>
    <ul className="flex flex-wrap gap-x-3 gap-y-1">{rows.map(row => <li key={row.url}>
      <a className="text-brand-red underline underline-offset-2" href={safeUrl(row.url)!} target="_blank" rel="noopener noreferrer">{labels[row.platform]}</a>
    </li>)}</ul>
    <p className="text-xs text-slate-600">{sources.map(([source,type], i) => <React.Fragment key={source}>{i > 0 && ", "}
      <a className="underline underline-offset-2" href={source} target="_blank" rel="noopener noreferrer">{type === "profile-backlink" ? "Profile linking back to the company" : "Publisher’s show notes"}{sources.length > 1 ? " " + (i + 1) : ""}</a>
    </React.Fragment>)} link these accounts to the company. This does not verify recent activity. Verified profiles count toward Social Presence, and YouTube channels also count toward Video. Social Effectiveness uses available metrics and publishing signals, not the links alone.</p>
  </div>;
}

function OwnerActivityCard({ activity, label }: { activity: ComparisonResult["ownerActivity"]; label: string }) {
  return <article className="min-w-0 rounded border border-slate-200 bg-white p-5">
    <h3 className="font-bold">{label}</h3>
    {activity?.sources.length ? <ul className="mt-3 space-y-3 text-sm">{activity.sources.map(source => {
      const url = safeUrl(source.url);
      return url ? <li key={url + ":" + (source.person ?? "")}><span className="block text-xs font-semibold">{source.person ? source.person + " · " : ""}{source.signal}</span><a className="break-words text-brand-red underline underline-offset-2" href={url} target="_blank" rel="noopener noreferrer">{source.title}</a></li> : null;
    })}</ul> : <p className="mt-3 text-sm">{!activity ? "No owner activity was available for this report." : activity.status === "unavailable" ? "Public sources could not be checked for the submitted names." : "No professional activity could be reliably matched to a submitted name and the company."}</p>}
  </article>;
}

export function CompetitiveResults({ own, competitor, ownUrl, reviewUrl, onReset }: Props) {
  const rows = competitor.pillars.map(p => ({ key: p.key, label: p.label, theirs: p, ours: own?.pillars.find(o => o.key === p.key) }));
  const comparable = rows.filter(r => normalizedSignalScore(r.ours) !== null && normalizedSignalScore(r.theirs) !== null && r.ours?.status !== "unverified" && r.theirs.status !== "unverified");
  const ownHigher = comparable.filter(r => signalScore(r.ours)! > signalScore(r.theirs)!);
  const competitorHigher = comparable.filter(r => signalScore(r.theirs)! > signalScore(r.ours)!);
  const uncertain = rows.filter(r => !comparable.includes(r));
  const ownSite = own?.url ?? ownUrl ?? "Your website";
  const cards = [
    { title: "Where your company scores higher", items: ownHigher, own: true, icon: ArrowUp },
    { title: "Where your competitor scores higher", items: competitorHigher, own: false, icon: ArrowUp },
  ];
  return <div className="competitive-brand competitive-results-brand bg-[#faf8f6] text-brand-navy" data-testid="competitive-results">
    <header className="bg-brand-navy text-white"><div className="visibility-header flex-wrap justify-between"><div className="visibility-brand-lockup"><a className="min-w-0" href="https://inspiredvibe.com/"><VisibilityLogo /></a></div><span className="text-[10px] uppercase tracking-[.2em]">More than marketing. Momentum.</span></div></header>
    <main className="competitive-frame mx-auto max-w-6xl px-5 sm:px-8">
      <section className="py-8 sm:py-10">
        <p className="competitive-eyebrow"><VisibilityStar /><span>Your Competitive Presence Results</span></p><h1 className="max-w-3xl text-4xl font-bold leading-tight sm:text-6xl" style={{ fontFamily: "Balboa, sans-serif" }}>How your company <span className="text-brand-red">compares</span></h1>
        <div className="mt-5 max-w-3xl space-y-3 text-sm leading-relaxed sm:text-base"><p>{own ? "A side-by-side look at what buyers can find publicly about each company." : "Your selected competitor has been evaluated. Your company’s assessment was unavailable, so a complete side-by-side comparison could not be made in this run."}</p></div>
        <div className="mt-7 grid gap-px overflow-hidden rounded border border-slate-200 bg-slate-200 sm:grid-cols-2">{[["Your company", ownSite], ["Your selected competitor", competitor.url]].map(([label, url]) => <div className="min-w-0 bg-white p-5" key={label}><p className="text-xs font-bold uppercase tracking-wider">{label}</p><p className="mt-2 break-all text-sm">{url}</p></div>)}</div>
        
        {!own && <p className="mt-4 rounded border border-amber-300 bg-amber-50 p-4 text-sm" role="status">Your company could not be assessed in this run. Its signals are not scored; retry the comparison to assess both companies.</p>}
      </section>
      <section className="border-t border-slate-200 py-10" aria-labelledby="comparison-chart-heading">
        <h2 id="comparison-chart-heading" className="mb-3 text-3xl font-bold" style={{ fontFamily: "Balboa, sans-serif" }}>Scores at a glance</h2>
        <p className="text-sm leading-relaxed">Scores reflect public evidence only. Scores marked Limited evidence are provisional.</p>
        <div className="comparison-table mt-6 overflow-hidden rounded border border-slate-200 bg-white"><table className="w-full text-left text-sm" role="table"><caption className="sr-only">Public signal comparison: your company {ownSite}, selected competitor {competitor.url}. Signal scores normalized out of 10; underlying weights are unchanged and provisional scores are labeled.</caption><thead className="text-xs uppercase" role="rowgroup"><tr role="row"><th scope="col" className="p-4">Signal</th><th scope="col" className="p-4">Your company</th><th scope="col" className="p-4">Selected competitor</th></tr></thead><tbody role="rowgroup">{rows.map(r => <tr role="row" key={r.key} className="border-t border-slate-100"><th scope="row" role="rowheader" className="p-4 font-semibold">{r.label}</th>{[r.ours, r.theirs].map((p, i) => <td role="cell" key={i} className="p-4"><span aria-hidden="true" className="comparison-mobile-label">{i === 0 ? "Your company" : "Selected competitor"}</span><span className="font-bold">{scoreText(p)}</span><ProvisionalLabel pillar={p} />{normalizedSignalScore(p) !== null && <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded bg-slate-100"><div className={i === 0 ? "h-full bg-brand-teal" : "h-full bg-[#8c9ca5]"} style={{ width: `${normalizedSignalScore(p)! * 10}%` }} /></div>}</td>)}</tr>)}</tbody></table></div>
        
      </section>
      <section className="border-t border-slate-200 py-10">
        <Heading>Key takeaways</Heading>
        <div className="mt-6 grid gap-4 lg:grid-cols-3">{cards.map(c => <article className="min-w-0 border-t-2 border-brand-red py-5" key={c.title}><c.icon className="mb-3 h-7 w-7 text-brand-navy" /><h3 className="font-bold">{c.title}</h3>{c.items.length ? <ul className="mt-4 space-y-4 text-sm">{c.items.map(r => <li key={r.key}><strong>{r.label}</strong><span className="ml-2 whitespace-nowrap text-slate-600">{scoreText(c.own ? r.ours : r.theirs)}</span><div className="mt-2"><Detail title="What we found"><p className="leading-relaxed">{r.key === "podcast" && (c.own ? own : competitor)?.firstPartyPodcast ? "A company-linked show was verified. See Podcast findings for the source and hosts." : (c.own ? r.ours : r.theirs)?.summary}</p></Detail></div></li>)}</ul> : <p className="mt-4 text-sm leading-relaxed">No higher score is established from the available evidence.</p>}</article>)}<article className="min-w-0 border-t-2 border-brand-red py-5"><Search className="mb-3 h-7 w-7 text-brand-red" /><h3 className="font-bold">What deserves a closer look</h3><p className="mt-4 text-sm leading-relaxed">{uncertain.length ? `Not enough evidence for a side-by-side score on: ${uncertain.map(r => r.label).join(", ")}.` : "Open any signal below to see the evidence behind its score."}</p></article></div>
        
        <div className="mt-6 text-center"><ReviewCTA url={reviewUrl} /></div>

      </section>
      <section className="border-t border-slate-200 py-10">
        <Heading>Findings by signal</Heading><p className="text-sm">Open a signal for observations and source links.</p>
        <div className="mt-4 space-y-3">{rows.map(r => <Detail key={r.key} title={r.label}><div className="grid gap-4 border-b border-slate-200 p-5 sm:grid-cols-[2fr_1fr_1fr]"><div><h3 className="font-bold">{r.label}</h3><p className="mt-2 text-sm leading-relaxed">{descriptions[r.key] ?? r.label}</p></div><div><p className="text-xs font-bold uppercase">Your company</p><p className="mt-2 font-bold text-brand-navy">{scoreText(r.ours)}<ProvisionalLabel pillar={r.ours} /></p></div><div><p className="text-xs font-bold uppercase">Selected competitor</p><p className="mt-2 font-bold text-slate-500">{scoreText(r.theirs)}<ProvisionalLabel pillar={r.theirs} /></p></div></div><div className="grid gap-5 p-5 text-sm leading-relaxed lg:grid-cols-3"><div><h4 className="mb-3 font-bold">Your company</h4>{r.key === "social" && <CompanyProfiles profiles={own?.companySocialProfiles} />}<Observation pillar={r.ours} firstPartyPodcast={r.key === "podcast" ? own?.firstPartyPodcast : undefined} /></div><div><h4 className="mb-3 font-bold">Competitor</h4>{r.key === "social" && <CompanyProfiles profiles={competitor.companySocialProfiles} />}<Observation pillar={r.theirs} firstPartyPodcast={r.key === "podcast" ? competitor.firstPartyPodcast : undefined} /></div><div><h4 className="mb-3 font-bold">How to interpret this</h4><p>{uncertain.includes(r) ? "Incomplete evidence prevents a reliable comparison of this signal." : "This scan does not measure trust or purchase decisions."}</p></div></div><div className="grid gap-5 border-t border-slate-200 bg-[#f7fbfb] p-5 text-sm lg:grid-cols-2"><div><h4 className="mb-3 font-bold">Public evidence</h4><p className="mb-2 font-semibold">Your company</p><PublicSources result={own} signal={r.key} /><p className="mb-2 mt-4 font-semibold">Selected competitor</p><PublicSources result={competitor} signal={r.key} /></div><div><h4 className="mb-3 font-bold">Information limits</h4><p>{own?.confidenceNote ?? "Your company’s scan was unavailable."}</p><p className="mt-3">Competitor: {competitor.confidenceNote}</p><p className="mt-3">Matching names or linked profiles do not independently prove identity, activity, content quality or commercial performance.</p></div></div></Detail>)}</div>
      </section>
      <section className="border-t border-slate-200 py-10"><Heading>Evidence and methodology</Heading><div className="space-y-3">
      <div id="evidence-quality-heading"><Detail title="Evidence quality for this comparison"><p className="text-sm leading-relaxed">These labels describe the accessible evidence returned by the scan, not a probability of accuracy or a judgment of business quality. Missing evidence is not proof of absence.</p><div className="mt-6 grid gap-5 md:grid-cols-2"><EvidenceQuality result={own} label="Your company" /><EvidenceQuality result={competitor} label="Selected competitor" /></div></Detail></div>
      <div id="founder-footprint-heading"><Detail title="Founder and leadership footprint"><p className="mt-3 text-sm">These findings use company-attributed roles and person-specific links. Personal channels do not establish company ownership.</p><div className="mt-5 grid gap-8 md:grid-cols-2"><FounderFootprintReport value={own?.founderFootprint} label="Your company"/><FounderFootprintReport value={competitor.founderFootprint} label="Selected competitor"/></div></Detail></div>
      {(own?.evidenceTraceStatus || competitor.evidenceTraceStatus) && <div id="supplementary-evidence-heading"><Detail title="Additional evidence to review"><p className="text-sm leading-relaxed">These observations do not affect scores. A mention or link does not establish ownership or performance.</p><div className="mt-5 grid gap-5 md:grid-cols-2"><SupplementaryEvidence trace={own?.evidenceTrace} status={own?.evidenceTraceStatus} label="Your company" /><SupplementaryEvidence trace={competitor.evidenceTrace} status={competitor.evidenceTraceStatus} label="Selected competitor" /></div></Detail></div>}
      {(own?.ownerActivity || competitor.ownerActivity) && <div id="owner-activity-heading"><Detail title="Public owner activity">
        <p className="text-sm leading-relaxed">These public sources connect the supplied name to the company. They do not establish legal ownership and do not affect the scores.</p>
        <div className="mt-5 grid gap-5 md:grid-cols-2"><OwnerActivityCard activity={own?.ownerActivity} label="Your company" /><OwnerActivityCard activity={competitor.ownerActivity} label="Selected competitor" /></div>
      </Detail></div>}
      <div id="score-method-heading"><Detail title="How to read the scores">
        <p className="text-sm leading-relaxed">Each score shows the share of available points earned out of 10. Provisional scores show calculated points without the display minimum. This display does not change the underlying criteria, weights or overall score. The 1/10 minimum is not evidence of activity. Rounded scores can look equal even when the underlying scores differ.</p>
      </Detail></div>
      </div></section>
      <section className="border-t border-slate-200 py-10"><Label>Understand your results</Label><Heading>Before you decide <span className="text-brand-red">what to change.</span></Heading><div className="grid items-center gap-8 lg:grid-cols-[1.2fr_1fr] lg:gap-12"><div className="relative aspect-video min-w-0 overflow-hidden rounded-lg bg-brand-navy"><iframe title="Competitive Presence Analysis interpretation video" src="https://player.vimeo.com/video/1246418242?h=446ae10bdc" width="640" height="360" className="absolute inset-0 h-full w-full border-0" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share" allowFullScreen /></div><p className="text-sm leading-relaxed">Watch how to read the scores and decide which differences are worth acting on.</p></div></section>
      <section className="border-t border-slate-200 py-12"><Label>Your next step</Label><Heading>See what deserves <span className="text-brand-red">your attention first.</span></Heading><p className="max-w-3xl text-sm leading-relaxed">Bring this comparison to your review. We’ll discuss which findings matter to your buyers and what to address first.</p><div className="mt-7"><ReviewCTA url={reviewUrl} />{onReset && <button onClick={onReset} type="button" className="mt-5 block min-h-11 text-sm font-semibold underline underline-offset-4">Compare another company</button>}</div></section>
    </main><footer className="border-t-4 border-brand-red bg-brand-navy px-5 py-10 text-center text-white"><p className="font-serif text-xl italic">They arrive warmer.</p><p className="mt-2 text-xs uppercase tracking-[.2em]">With context. Not a blank slate.</p><a className="mt-6 inline-block max-w-full" href="https://inspiredvibe.com/"><VisibilityLogo /></a></footer>
  </div>;
}

