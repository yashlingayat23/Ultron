import { XMLParser } from "fast-xml-parser";
import type { WatchlistStock } from "../types";

type Source = { title: string; uri: string; excerpt: string; date: number };
const xml = new XMLParser({ parseTagValue: false, processEntities: false });
const clean = (text: unknown) => typeof text === "string" ? text
  .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/<[^>]*>/g," ")
  .replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&amp;/g,"&")
  .replace(/\s+/g," ").trim().slice(0,500) : "";

export function parseFeed(body: string): Source[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) return [];
  const items = xml.parse(body)?.rss?.channel?.item ?? [];
  const results: Source[] = [];
  for (const item of Array.isArray(items) ? items : [items]) {
    const title = clean(item?.title);
    if (!title || typeof item?.link !== "string") continue;
    try {
      let url = new URL(item.link.replace(/&amp;/g,"&"));
      if (url.hostname === "www.bing.com" && url.pathname === "/news/apiclick.aspx")
        url = new URL(url.searchParams.get("url") ?? "");
      if (url.protocol !== "https:" || url.username || url.password) continue;
      results.push({title,uri:url.href,excerpt:clean(item.description),date:Date.parse(item.pubDate)});
    } catch { continue; }
  }
  return results;
}

async function read(url: string) {
  const response = await fetch(url, {cache:"no-store", redirect:"error",
    signal:AbortSignal.timeout(5500), headers:{"User-Agent":"Ultron/1.0 (https://ultron-vert-psi.vercel.app)"}});
  if (!response.ok || !response.body) throw new Error("Source unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let body = "", bytes = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) return body + decoder.decode();
    bytes += value.length;
    if (bytes > 1_000_000) {
      await reader.cancel();
      throw new Error("Source too large");
    }
    body += decoder.decode(value,{stream:true});
  }
}

const feed = (url:string) => read(url).then(parseFeed).catch(():Source[]=>[]);
const news = (q:string) => feed("https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q="+encodeURIComponent(q));
const bingNews = (q:string) => feed("https://www.bing.com/news/search?format=rss&setlang=en-US&q="+encodeURIComponent(q));

export const recent = (s:Source) => {
  const now = Date.now();
  if (!(s.date <= now + 300000 && s.date >= now - 7*86400000)) return false;
  const year = new Date(now - 7*86400000).getUTCFullYear();
  return !Array.from(s.title.matchAll(/\b(20\d{2})\b/g)).some(match=>Number(match[1])<year);
};
const terms = (q:string) => q.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter(
  word=>!["what","the","and","for","give","please","latest","today","news","search","web","with","from","source","one","sentence","cite","title","page","only","answer","sources"].includes(word)
) ?? [];

async function reference(q:string):Promise<Source[]> {
  const url = "https://en.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=4&srsearch=";
  const data = JSON.parse(await read(url+encodeURIComponent(q)));
  return data.query.search.map((item:{title:string;snippet:string;pageid:number})=>({
    title:clean(item.title),excerpt:clean(item.snippet),uri:"https://en.wikipedia.org/?curid="+Number(item.pageid),date:0
  }));
}

export async function searchSources(prompt:string) {
  const q = prompt.trim().slice(0,300);
  if (/\b(?:apod|astronomy picture of the day)\b/i.test(q) && !/\b(?:19|20)\d\d\b/.test(q)) {
    const uri = "https://science.nasa.gov/apod/";
    const html = await read(uri).catch(()=>"");
    const title = clean(html.split("</h1>").at(-1)?.match(/<h2[^>]*>([\s\S]+?)<\/h2>/i)?.[1]);
    if (title && /Astronomy Picture of the Day/i.test(html))
      return [{title, uri, excerpt:"NASA Astronomy Picture of the Day", date:0}];
  }
  const words = [...new Set(terms(q))];
  const spaceNews = words.length === 1 && words[0] === "space";
  const query = spaceNews ? "space NASA" : words.slice(0,10).join(" ") || q;
  const fresh = /\b(latest|today|current|news|recent)\b/i.test(q);
  const [articles, secondary, pages, wiki] = await Promise.all([
    news(query), bingNews(query),
    fresh ? [] : feed("https://www.bing.com/search?format=rss&setlang=en-US&cc=US&q="+encodeURIComponent(query)),
    fresh ? [] : reference(query).catch(():Source[]=>[])
  ]);
  const score = (s:Source) => words.filter(w=>(s.title+" "+s.excerpt).toLowerCase().includes(w)).length;
  const candidates = fresh ? [...articles,...secondary].filter(recent) : [...wiki,...pages,...articles,...secondary];
  const seen = new Set<string>();
  return candidates.filter(s=>score(s)>=Math.ceil(words.length*0.65))
    .filter(s=>!spaceNews || /\b(nasa|astronauts?|rocket|orbit|lunar|spacecraft|satellite|telescope)\b/i.test(s.title))
    .sort((a,b)=>score(b)-score(a) || (fresh ? b.date-a.date : 0))
    .filter(item=>!seen.has(item.uri) && !!seen.add(item.uri)).slice(0,5);
}

const companies: Record<string,string> = {
  NVDA:"Nvidia", TCS:"Tata Consultancy Services", RELIANCE:"Reliance Industries",
  HDFCBANK:"HDFC Bank", "NIFTY 50":"Nifty 50"
};
function companyName(symbol:string) {
  return Object.hasOwn(companies,symbol) ? companies[symbol] : symbol;
}

export function matchesStock(symbol:string, source:Source) {
  if (!recent(source) || /market cap\s*[\u2013-]|TradingView|forecast to grow from/i.test(source.title)) return false;
  const normalize = (s:string) => " "+s.toLowerCase().replace(/[^a-z0-9]+/g," ").trim()+" ";
  const title = normalize(source.title);
  const name = companyName(symbol);
  return title.includes(normalize(name)) || (symbol!=="RELIANCE" && title.includes(normalize(symbol)));
}

export async function marketSources(stocks:WatchlistStock[]) {
  const selected = stocks.filter(s=>typeof s?.symbol==="string" && /^[\w .&^-]{1,30}$/.test(s.symbol)).slice(0,8);
  const results = await Promise.all(selected.map(async stock=>{
    const symbol = stock.symbol.toUpperCase();
    const ticker = symbol==="NIFTY 50" ? "^NSEI" : symbol + (stock.exchange==="NSE"?".NS":stock.exchange==="BSE"?".BO":"");
    const query = companyName(symbol)+" stock";
    const [articles, headlines] = await Promise.all([
      feed("https://feeds.finance.yahoo.com/rss/2.0/headline?region=US&lang=en-US&s="+encodeURIComponent(ticker)),
      news('"'+companyName(symbol)+'" stock when:7d')
    ]);
    const best = (items:Source[]) => items.filter(s=>matchesStock(symbol,s))
      .sort((a,b)=>Number(b.title.toLowerCase().startsWith(companyName(symbol).toLowerCase())) -
        Number(a.title.toLowerCase().startsWith(companyName(symbol).toLowerCase())) || b.date-a.date)[0];
    const match = best([...headlines,...articles]) ?? best(await bingNews(query));
    return match ? {symbol,...match} : null;
  }));
  return results.filter(s=>s!==null);
}
