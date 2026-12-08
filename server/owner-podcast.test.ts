import test from "node:test";
import assert from "node:assert/strict";
import { discoverOwnerPodcasts, verifyOwnerPodcast } from "./owner-podcast";
import { extractLeaders, ownerHostedPodcastPoints } from "./founder-footprint";

const name="Aaron Parkinson";
const id=1541259176;
const uri="https://podcasts.apple.com/us/podcast/the-a2-show/id1541259176";
const row={kind:"podcast",collectionId:id,collectionName:"The A2 Show",artistName:"Andrew J. Cass & Aaron Parkinson",collectionViewUrl:uri+"?uo=4"};
const expected={id:String(id),title:"The A2 Show",url:uri,role:"co-host"};
const apple=(description: string, title=row.collectionName, author=row.artistName, url=uri, extra="")=>
  `<meta name="description" content="Listen to ${author.replace(/&/g,"&amp;")}'s ${title} podcast on Apple Podcasts."><script id=schema:show type="application/ld+json">${JSON.stringify({"@type":"CreativeWorkSeries",name:title,description,url})}</script>${extra}`;
const a2=apple("Your hosts have a unique gift for seeing ahead. (Formerly Sales Velocity TV & Radio)");

test("company staff heading verifies the leadership identity before a directory lookup",()=>{
 const tmpl='<h2>Aaron Parkinson <span>|</span> <span>CEO</span></h2><p>Aaron Parkinson leads the company.</p>';
 const p=extractLeaders({url:"https://7milemedia.com/team/",html:tmpl});
 assert.deepEqual(p.map(x=>[x.name,x.role]),[[name,"CEO"]]);
 assert.equal(extractLeaders({url:"https://example.com/blog/interview",html:tmpl}).length,0);
});
test("Apple show-level credit returns A2 once as co-host, including alternate catalog paths",async()=>{
 let calls=0;
 const value=await discoverOwnerPodcasts(name, async url=>{
  calls++;
  if (url.startsWith("https://itunes.apple.com/search?")) return {ok:true,finalUrl:url,body:JSON.stringify({results:[row,{...row,collectionViewUrl:uri+"?mt=2"},{...row,kind:"podcast-episode",collectionViewUrl:uri+"?i=12"}]})};
  assert.equal(url,uri); return {ok:true,finalUrl:url,body:a2};
 });
 assert.equal(calls,2);
 assert.deepEqual(value,[expected]);
});
test("same person is a Do Good Work guest; hosting Sales Velocity in the episode bio does not credit the enclosing show",()=>{
 const guestUri="https://podcasts.apple.com/us/podcast/do-good-work/id1462010294";
 const guestRow={...row,collectionId:1462010294,collectionName:"Do Good Work",artistName:"Raúl Hernández Ochoa",collectionViewUrl:guestUri};
 const guest=apple("Interviews with business leaders.","Do Good Work","Raúl Hernández Ochoa",guestUri,
   "<article><h2>Who's the guest?</h2><p>Aaron Parkinson is our guest, and hosts a separate show called Sales Velocity.</p></article>");
 assert.equal(verifyOwnerPodcast(name,guestRow,{body:guest,finalUrl:guestUri}),null);
 const misleading=apple("Our hosts share conversations with upcoming founders. Featuring Aaron Parkinson this week.");
 assert.equal(verifyOwnerPodcast(name,row,{body:misleading,finalUrl:uri}),null);
});
test("rejects wrong names, episode links, mismatched show IDs and unrelated redirects",()=>{
 for (const [r,final] of [
   [{...row,artistName:"Andrew J. Cass & Aaron Parkinson Jr"},uri],
   [{...row,collectionViewUrl:uri+"?i=77"},uri],
   [row,uri+"?i=77"],
   [row,uri.replace(String(id),"1555555555")],
   [row,"https://elsewhere.example/us/podcast/the-a2-show/id1541259176"],
 ] as const) assert.equal(verifyOwnerPodcast(name,r,{body:a2,finalUrl:final}),null);
});
test("no credit from an episode, search text without show metadata, or inaccessible directory",async()=>{
 assert.equal(verifyOwnerPodcast(name,row,{body:'<article>Aaron Parkinson hosts a different podcast.</article>',finalUrl:uri}),null);
 assert.deepEqual(await discoverOwnerPodcasts(name,async()=>{throw new Error("not available");}),[]);
});

test("a verified off-brand co-hosted show earns 3/10 presence once, without sponsorship or stacking",()=>{
 const verified=verifyOwnerPodcast(name,row,{body:a2,finalUrl:uri});
 assert.ok(verified);
 assert.equal(ownerHostedPodcastPoints([verified])/1.5*10,3);
 assert.equal(ownerHostedPodcastPoints([verified,verified]),0.45);
 assert.equal(ownerHostedPodcastPoints([]),0);
 const wrong=verifyOwnerPodcast("Different Person",row,{body:a2,finalUrl:uri});
 assert.equal(wrong,null);
});
