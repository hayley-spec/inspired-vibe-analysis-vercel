import test from "node:test";
import assert from "node:assert/strict";
import {matchesFounder,searchFounder,searchOwnerActivity,searchLinks,checkPodcast} from "./supplemental";
const page=(body:string,url="https://example.com",ok=true)=>({ok,body,status:ok?200:403,finalUrl:url});
import { discoverFirstPartyPodcast } from "./first-party-podcast";
import { discoverCompanySocial, extractCompanySocial, readVerifiedCompanyMetrics, searchBrave, searchCompanySocial, socialPresencePoints } from "./company-social";
test("founder matches need a full name and nearby company reference",()=>{
  assert.ok(matchesFounder("Alex Smith co-founded Example Labs.","Alex Smith","Example Labs","example.com"));
  assert.equal(matchesFounder("Alex Smith works elsewhere.","Alex Smith","Example Labs","example.com"),false);
  assert.equal(matchesFounder("Alexander Smith founded Example Labs.","Alex Smith","Example Labs","example.com"),false);
});
test("only search-result links are read, with redirect wrappers decoded",()=>{
  assert.deepEqual(searchLinks('<a href="https://ads.test">Advertisement</a><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnews.test%2Fperson">Person</a>'),["https://news.test/person"]);
});
test("search challenges are reported without following result links",async()=>{
  let calls=0;
  const r=await searchFounder("Alex Smith","Example Labs","example.com",[],async()=>{calls++;return page('<form id="challenge-form">');});
  assert.equal(r.status,"search-unavailable"); assert.equal(calls,1); assert.equal(r.sources.length,0);
});
test("search snippets alone never confirm a source",async()=>{
  const r=await searchFounder("Alex Smith","Example Labs","example.com",[{url:"https://example.com",html:"<p>Alex Smith</p>"}],async url=>url.includes("duckduckgo")?page('<a class="result__a" href="https://news.test/person">Alex Smith Example Labs</a>'):page("Other person entirely."));
  assert.equal(r.status,"no-confirmed-match"); assert.equal(r.companyMentionsName,true);
});
test("podcast RSS uses episode dates rather than copyright or feed build dates",async()=>{
  const xml='<rss xmlns:itunes="x"><channel><lastBuildDate>2099-01-01</lastBuildDate><item><enclosure type="audio/mpeg"/><pubDate>2025-01-02</pubDate></item></channel></rss>';
  const r=await checkPodcast("https://pod.test/rss",[],async()=>page(xml));
  assert.equal(r.verified,true); assert.equal(r.episodes,1); assert.equal(r.latestEpisode,"2025-01-02T00:00:00.000Z"); assert.equal(r.linkedFromWebsite,false);
});
test("generic feeds and inaccessible supplied podcasts earn no confirmation",async()=>{
  const r=await checkPodcast("https://pod.test/rss",[],async()=>page('<rss><channel><item><title>News</title></item></channel></rss>'));
  assert.equal(r.verified,false); assert.equal(r.episodes,0);
  const blocked=await checkPodcast("https://pod.test/rss",[],async()=>page("","https://pod.test/rss",false));
  assert.equal(blocked.readable,false); assert.equal(blocked.verified,false);
});
test("show distribution links count as podcast evidence, unrelated footer words do not",async()=>{
  const show=await checkPodcast("https://example.com/show",[],async()=>page('<a href="https://open.spotify.com/show/abc123">Listen</a>'));
  assert.equal(show.verified,true);
  const unrelated=await checkPodcast("https://example.com/",[],async()=>page('<h1>Products</h1><footer>Podcast · Subscribe to our newsletter</footer>'));
  assert.equal(unrelated.verified,false);
});

test("owner activity keeps sourced professional matches and rejects unrelated names", async()=>{
  const results='<a class="result__a" href="https://news.test/podcast">Interview</a><a class="result__a" href="https://news.test/interview">Lookalike</a><a class="result__a" href="https://news.test/other">Unclassified</a>';
  const r=await searchOwnerActivity("Alex Smith","Example Labs","example.com",[],async url=>{
    if(url.includes("duckduckgo"))return page(results,url);
    if(url.endsWith("/podcast"))return page("<title>Podcast interview</title><p>Alex Smith of Example Labs joined the podcast.</p>",url);
    if(url.endsWith("/interview"))return page("<title>Interview</title><p>Alex Smith of Another Company</p>",url);
    return page("<title>Unrelated</title><p>Alex Smith Example Labs</p>",url);
  });
  assert.equal(r.status,"sources-found");
  assert.deepEqual(r.sources,[{url:"https://news.test/podcast",title:"Podcast interview",signal:"Interview or podcast"}]);
});

test("domain-only discovery follows a first-party Our show link and extracts show-level hosts once", async () => {
  const url = "https://inspiredvibe.com/";
  const show = new URL("/the-smartest-person-in-the-room/", url).href;
  const home = {url, html:'<nav><a href="/the-smartest-person-in-the-room/"><span>Our show</span></a></nav><footer><a href="/the-smartest-person-in-the-room">Our show</a></footer>'};
  let reads = 0;
  const result = await discoverFirstPartyPodcast(home, [], async href => {
    reads++;
    assert.equal(new URL(href).pathname.replace(/\/$/, ""), "/the-smartest-person-in-the-room");
    return page('<main><h1>The Smartest Person in the Room</h1><p>Latest episodes</p><a href="https://podcasts.apple.com/us/podcast/the-smartest-person-in-the-room/id1509329582">Listen</a><p>Your hosts</p><h2>Christin Daniels and Amber Halvorson.</h2><p>Episode guest: Jim Riccitelli</p></main>', show);
  });
  assert.equal(reads, 1);
  assert.deepEqual(result, {title:"The Smartest Person in the Room", hosts:["Christin Daniels","Amber Halvorson"],url:show});
});

test("company-linked paths leading offsite, episode-only links and generic pages aren't verified shows", async () => {
  const url = "https://example.com/";
  const home = {url,html:'<a href="/show">Our show</a><a href="https://offsite.test/show">Our show</a>'};
  assert.equal(await discoverFirstPartyPodcast(home, [], async () => page("<h1>A branded Show</h1><p>Latest episodes</p><a href='https://open.spotify.com/show/abc'>Play</a>", "https://elsewhere.test/show")), null);
  assert.equal(await discoverFirstPartyPodcast(home, [], async () => page("<h1>A guest interview</h1><p>Episode 15</p><a href='https://podcasts.apple.com/us/podcast/show/id123?i=456'>Play</a>", "https://example.com/show")), null);
  assert.equal(await discoverFirstPartyPodcast(home, [{url:"https://example.com/show",html:"<h1>Our products</h1><p>Latest episodes</p>"}], async () => { throw Error("Already-read page shouldn't be fetched"); }), null);
});

const directory = "https://podcasts.apple.com/us/podcast/example-show/id927";
const companyHome = "https://examplelabs.com/";
const show = {url:companyHome+"our-show",title:"Example Show",hosts:["Alex Smith"]};
const notes = (t:string) => '<div data-testid="episode-content__summary"><p>'+t+'</p></div>';
test("collects the publisher's explicitly company-scoped profiles, not personal profiles or guests", () => {
  const profiles = extractCompanySocial(notes('Follow Example Labs IG: https://www.instagram.com/examplelabs/ YouTube: https://www.youtube.com/@examplelabs LinkedIn: https://www.linkedin.com/company/examplelabs/ Follow the hosts LinkedIn: https://www.linkedin.com/in/alexsmith/ IG: https://www.instagram.com/alexsmith/') +
    notes('Follow Other Company IG: https://www.instagram.com/othercompany/'), directory, ["Example Labs"]);
  assert.deepEqual(profiles.map(({platform,url})=>[platform,url]),[
    ["instagram","https://www.instagram.com/examplelabs"],["youtube","https://www.youtube.com/@examplelabs"],["linkedin","https://www.linkedin.com/company/examplelabs"]
  ]);
  assert.ok(profiles.every(p=>p.sourceUrl===directory));
});

test("company LinkedIn never accepts people; conflicting notes don't force a selection", () => {
  const html = notes("Follow Example Labs IG: https://www.instagram.com/one/ LinkedIn: https://www.linkedin.com/in/alexsmith/") +
    notes("Follow Example Labs IG: https://www.instagram.com/two/ LinkedIn: https://fake.linkedin.com/company/examplelabs");
  assert.deepEqual(extractCompanySocial(html,directory,["Example Labs"]),[]);
});

test("publisher profiles require the company-linked canonical show and matching title", async()=>{
  const showHtml = '<main><a href="'+directory+'">Apple</a></main>';
  const appleHtml = "<h1>Example Show</h1>"+notes("Follow Example Labs LinkedIn: https://www.linkedin.com/company/examplelabs/");
  const ownPages = [{url:show.url,html:showHtml}];
  const exact = await discoverCompanySocial(show,companyHome,"Example Labs",ownPages,async url=>page(appleHtml,url));
  assert.equal(exact.length,1);
  assert.deepEqual(await discoverCompanySocial(show,companyHome,"Example Labs",ownPages,async url=>page(appleHtml.replace("Example Show","Wrong Show"),url)),[]);
  assert.deepEqual(await discoverCompanySocial(show,companyHome,"Example Labs",ownPages,async ()=>page(appleHtml,directory.replace("id927","id982"))),[]);
  assert.deepEqual(await discoverCompanySocial(null,companyHome,"Example Labs",ownPages,async ()=>{throw Error("No source");}),[]);
});

test("company publisher notes normalize channel tabs and do not count video, guest or lookalike links", () => {
  const publisher = notes("Follow Example Labs YouTube: https://www.youtube.com/@examplelabs/videos?view=0 Follow the hosts YouTube: https://www.youtube.com/@guestchannel/videos");
  assert.deepEqual(extractCompanySocial(publisher,directory,["Example Labs"]), [
    { platform:"youtube", url:"https://www.youtube.com/@examplelabs", sourceUrl:directory }
  ]);
  for (const url of ["https://www.youtube.com/watch?v=1234","https://youtube.com.evil.test/@examplelabs/videos","https://www.youtube.com/@examplelabs/videos/ad"]) {
    assert.deepEqual(extractCompanySocial(notes("Follow Example Labs YouTube: "+url),directory,["Example Labs"]), []);
  }
});

test("publisher profile metrics use only the matching verified account", async () => {
  const profiles = extractCompanySocial(notes("Follow Example Labs YouTube: https://www.youtube.com/@examplelabs/videos"),directory,["Example Labs"]);
  const html = '<script>{"pageHeaderRenderer":{"metadata":{"text":"1.2K subscribers · 24 videos"}}}</script>';
  const verified = await readVerifiedCompanyMetrics(profiles,[],async url=>page(html,url));
  assert.deepEqual(verified[0].metrics.map(m=>[m.name,m.value]), [["subscribers",1200],["videos",24]]);
  const redirected = await readVerifiedCompanyMetrics(profiles,[],async ()=>page(html,"https://www.youtube.com/@unrelated"));
  assert.equal(redirected[0].status,"metrics-unavailable");
  const alreadyRead = await readVerifiedCompanyMetrics(profiles,verified,async ()=>{throw Error("Already checked");});
  assert.deepEqual(alreadyRead,[]);
});

test("one verified company channel establishes 5/10 presence without inflating unrelated signals", () => {
  assert.equal(socialPresencePoints(.2,true) / 1.25 * 10, 5);
  assert.equal(socialPresencePoints(.2,false),.2);
  assert.equal(socialPresencePoints(0,false),0);
  assert.equal(socialPresencePoints(.85,true),.85);
  assert.equal(socialPresencePoints(2,true),1.25);
});

test("company and founder names drive public search; only verified company accounts score", async () => {
  const queries:string[]=[];
  const results = await searchCompanySocial("Example Labs","https://examplelabs.com/",["Alex Smith","Jordan Patel"],[],async url=>{
    const u=new URL(url);
    if (u.hostname==="html.duckduckgo.com") {
      queries.push(u.searchParams.get("q")!);
      if(!u.searchParams.get("q")!.includes("Jordan Patel")) return page("",url);
      return page('<a class="result__a" href="https://www.youtube.com/@examplelabs">Official</a><a class="result__a" href="https://www.linkedin.com/in/jordanpatel/">Founder personal</a><a class="result__a" href="https://www.instagram.com/lookalike">Lookalike</a><a class="result__a" href="https://www.tiktok.com/@personalpart">Personal brand</a>',url);
    }
    if(u.hostname==="www.youtube.com") return page('<title>Example Labs - YouTube</title><a href="https://www.examplelabs.com/about">Website</a>',url);
    if(u.hostname==="www.instagram.com") return page('<title>Example Labs</title><a href="https://examplelabs.com.attacker.test/">Website</a>',url);
    if(u.hostname==="www.tiktok.com") return page('<title>Example Labs - Jordan Patel</title><a href="https://examplelabs.com/">Website</a>',url);
    throw new Error("Only validated candidate profiles should be read");
  });
  assert.ok(queries.some(q=>q.startsWith('"Example Labs"')));
  assert.ok(queries.some(q=>q.startsWith('"Alex Smith" "Example Labs"')));
  assert.ok(queries.some(q=>q.startsWith('"Jordan Patel" "Example Labs"')));
  assert.deepEqual(results,{status:"checked",profiles:[{platform:"youtube",url:"https://www.youtube.com/@examplelabs",sourceUrl:"https://www.youtube.com/@examplelabs",sourceType:"profile-backlink"}]});
});

test("blocked public search reports a coverage gap without reading candidate links", async () => {
  let calls=0;
  const res=await searchCompanySocial("Example Labs","https://examplelabs.com/",["Alex Smith"],[],async url=>{
    calls++;
    assert.equal(new URL(url).hostname,"html.duckduckgo.com");
    return page('<form id="challenge-form"><a class="result__a" href="https://www.youtube.com/@examplelabs">Result</a></form>',url);
  });
  assert.equal(calls,2);
  assert.deepEqual(res,{status:"unavailable",profiles:[]});
});

test("optional Brave fallback uses the official API only when configured", async () => {
  const never:typeof fetch = async () => { throw new Error("No key means no request"); };
  assert.equal(await searchBrave("Example Labs","",never),null);
  const fake:typeof fetch = async (input, init) => {
    assert.equal(new URL(String(input)).origin,"https://api.search.brave.com");
    assert.equal(new URL(String(input)).searchParams.get("q"),"Example Labs");
    assert.equal(new Headers(init?.headers).get("X-Subscription-Token"),"fixture-key");
    assert.equal(init?.redirect,"error");
    return new Response(JSON.stringify({web:{results:[{url:"https://www.youtube.com/@examplelabs"},{url:null}]}}),{status:200});
  };
  assert.deepEqual(await searchBrave("Example Labs","fixture-key",fake),["https://www.youtube.com/@examplelabs"]);
  assert.equal(await searchBrave("Example Labs","fixture-key",async()=>new Response(null,{status:429})),null);
});
