import test from "node:test";
import assert from "node:assert/strict";
import {companyPodcastPoints,podcastListingStats} from "./first-party-podcast";
import {discoverPodcastListing} from "./company-social";
const now=Date.parse("2026-12-08");
const company="https://inspiredvibe.com";
const show={title:"The Smartest Person in the Room",url:company+"/the-smartest-person-in-the-room/",hosts:["Christin Daniels","Amber Halvorson"]};
const listing="https://podcasts.apple.com/us/podcast/the-smartest-person-in-the-room/id1509329582";
const page={url:show.url,html:`<main><h1>${show.title}</h1><a href="${listing}">Apple Podcasts</a></main>`};
const publisher=`<h1>${show.title}</h1><dl><dt>Years Active</dt><dd>2020 - 2026</dd><dt>Episodes</dt><dd>69</dd><dt>Rating</dt><dd>Explicit</dd></dl>`;
test("the company-linked Inspired Vibe show and its published archive earn 8/10 without recency speculation",async()=>{
 const record=await discoverPodcastListing(show,company,[page],async()=>({ok:true,finalUrl:listing,body:publisher}));
 assert.ok(record);
 const stats=podcastListingStats(record.html,now);
 assert.deepEqual(stats,{episodes:69,latestEpisode:null});
 assert.equal(Number((companyPodcastPoints(show,stats,now)/1.5*10).toFixed(1)),8);
});
test("matching publisher title and canonical show ID are required; random episode counts do not qualify",async()=>{
 for(const [finalUrl,body] of [[listing,publisher.replace(show.title,"Another Show")],[listing.replace("1509329582","111111111"),publisher]])
 assert.equal(await discoverPodcastListing(show,company,[page],async()=>({ok:true,finalUrl,body})),null);
 assert.equal(podcastListingStats("<p>We watched 95 Episodes and won 70 ratings</p>",now).episodes,null);
 assert.equal(companyPodcastPoints(null,{episodes:90,latestEpisode:"2026-11-01"},now),0);
});
test("show presence, archive size and verified recency are independent",()=>{
 assert.equal(companyPodcastPoints(show,{episodes:null,latestEpisode:null},now),0.9);
 assert.equal(companyPodcastPoints(show,{episodes:70,latestEpisode:"2026-11-01"},now),1.5);
 assert.equal(companyPodcastPoints(show,{episodes:70,latestEpisode:"2022-01-02"},now),1.2);
 assert.equal(podcastListingStats('<script id="schema:show" type="application/ld+json">{"@type":"PodcastSeries","numberOfEpisodes":71,"episode":[{"@type":"PodcastEpisode","datePublished":"2026-11-01"},{"@type":"VideoObject","datePublished":"2026-12-01"}]}</script>',now).latestEpisode,"2026-11-01T00:00:00.000Z");
});
