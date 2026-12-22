// Proxy: home di macchinazero.com (ordine, titolo, autore, data) + estratto dall'RSS -> JSON da far leggere al TRMNL.
import http from "node:http";
import * as cheerio from "cheerio";

const PORT = Number(process.env.PORT ?? 8080);
const LIMIT = Number(process.env.LIMIT ?? 20);
const CACHE_MS = Number(process.env.CACHE_MS ?? 5 * 60_000);
const EXCERPT_LEN = Number(process.env.EXCERPT_LEN ?? 220);
const INCLUDE_PINNED = process.env.INCLUDE_PINNED === "1";
const TZ = process.env.TZ_DISPLAY ?? "Europe/Rome";
const BASE = "https://macchinazero.com";
const UA = "trmnl-mz-top/1.0.0 (TRMNL e-ink display)";

let cache = { at: 0, data: null };

async function get(path) {
  const res = await fetch(BASE + path, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
// "19 Dec 2026, 17:49 UTC" -> Date
function parsePosted(s) {
  const m = /^(\d{1,2}) (\w{3}) (\d{4}), (\d{2}):(\d{2}) UTC$/.exec(s ?? "");
  if (!m || !(m[2] in MONTHS)) return null;
  return new Date(Date.UTC(+m[3], MONTHS[m[2]], +m[1], +m[4], +m[5]));
}
const fmtLocal = (d) =>
  new Intl.DateTimeFormat("it-IT", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(d).replace(",", "");

// RSS: id -> estratto in testo semplice
export function parseRssExcerpts(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const map = new Map();
  $("item").each((_, el) => {
    const it = $(el);
    const id = Number(/\/item\/(\d+)/.exec(it.find("guid").text())?.[1]);
    if (!id) return;
    const body = cheerio.load(it.find("description").text()); // description contiene HTML escapato
    body("br").replaceWith(" ");
    body("p, div, li, h1, h2, h3, h4, blockquote, pre").append(" ");
    body("a").filter((_, a) => /discussion on macchina zero/i.test(body(a).text())).remove();
    const text = body.root().text().replace(/\s+/g, " ").trim();
    if (text) map.set(id, text.length > EXCERPT_LEN ? text.slice(0, EXCERPT_LEN).replace(/\s+\S*$/, "") + "…" : text);
  });
  return map;
}

export function parseHome(html) {
  const $ = cheerio.load(html);
  const stories = [];
  $("main article.story").each((_, el) => {
    const s = $(el);
    const pinned = s.hasClass("pinned");
    if (pinned && !INCLUDE_PINNED) return;
    const head = s.find("a.headline").first();
    const ageLink = s.find(".meta a[title]").first();
    const posted = parsePosted(ageLink.attr("title"));
    stories.push({
      rank: stories.length + 1,
      id: Number((s.attr("id") ?? "").replace(/^i/, "")) || null,
      title: head.text().replace(/\s+/g, " ").trim(),
      author: s.find(".meta a.author span").first().text().trim(),
      posted: posted?.toISOString() ?? null,   // ISO UTC
      posted_local: posted ? fmtLocal(posted) : null, // es. "20/12 09:53" ora italiana
      age: ageLink.text().trim(),              // es. "6h ago"
      score: Number(s.find(".score b").first().text()) || 0,
      comments: Number(s.find("a.discussion span").first().text()) || 0,
      excerpt: null,
    });
  });
  if (stories.length === 0) throw new Error("Nessun article.story trovato: markup cambiato?");
  return stories;
}

async function scrape() {
  const html = await get("/");
  const stories = parseHome(html).slice(0, LIMIT);

  // Estratti: prima Top RSS, poi New RSS per i post che mancano. Un feed che fallisce non blocca il resto.
  for (const feed of ["/top/rss", "/rss"]) {
    if (stories.every((s) => s.excerpt)) break;
    try {
      const map = parseRssExcerpts(await get(feed));
      for (const s of stories) if (!s.excerpt && map.has(s.id)) s.excerpt = map.get(s.id);
    } catch (e) { console.warn(`feed ${feed}: ${e.message}`); }
  }
  const now = new Date();
  return { updated_at: now.toISOString(), updated_local: fmtLocal(now), stories };
}

const send = (res, code, obj) => {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
};

if (process.env.NO_SERVER !== "1") {
  http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname !== "/top.json") return void res.writeHead(404).end();
    try {
      if (!cache.data || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), data: await scrape() };
      send(res, 200, cache.data);
    } catch (err) {
      if (cache.data) send(res, 200, { ...cache.data, stale: true, error: String(err.message) });
      else send(res, 502, { error: String(err.message) });
    }
  }).listen(PORT, () => console.log(`mz-trmnl su :${PORT}/top.json`));
}
