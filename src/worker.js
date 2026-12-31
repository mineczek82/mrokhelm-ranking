// MROKHELM: ranking graczy. Mały serwer na Cloudflare Workers + baza D1 (darmowy plan wystarcza).
//   POST /r   wynik gracza podpisany jego kluczem: {i: id, p: klucz publiczny, t: czas, r: [imię, klasa, poziom, piętro, bossowie, medale, serca], s: podpis}
//   GET  /r   najlepsi w każdej kategorii, liczba graczy i progi do policzenia własnego miejsca
//   POST /p   cegły na wspólną budowę Przystani: {i, p, t, c: ile cegieł, n: imię, s: podpis}
//   GET  /p   ile cegieł przynieśli wszyscy razem i kto najwięcej
//   POST /k   kod premium, GET /k strona do tworzenia kodów (premium.js)
//   POST /s   czy to konto zostaje po nowym starcie (sezon.js)
//   GET  /w/… łączenie graczy (pokoj.js)
//   POST /t, GET /t  tablica wspierających (tablica.js)
//   POST /n, GET /n  ranking Najazdu na zamek: kto wytrzymał najwięcej fal (najazd.js)
//   POST /z   zapis gry w chmurze, zaszyfrowany kodem gracza (chmura.js)
//   POST /i   zaproszenia: własny kod gracza, wpisanie kodu znajomego, potwierdzenie po pierwszym bossie (zaprosz.js)
// Poza tym niczego nie zapisuje: żadnych adresów IP, e-maili ani haseł. Nikt nie podmieni cudzego wyniku, bo nie ma jego klucza.
import { chmura } from './chmura.js';
import { kodUzyj, panel, strona, bazaK } from './premium.js';
import { tablica, wpisT } from './tablica.js';
import { zaproszenia } from './zaprosz.js';
import { najazdy, wpisN } from './najazd.js';
import { POKOJ } from './pokoj.js';
import { SEZON, przeglad, pytanie, opis } from './sezon.js';
export { Pokoj } from './pokoj.js';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', KL = ['berserker', 'paladyn', 'alchemik', 'cien', 'lowczyni', 'nekromanta', 'kaplanka'];
const KOL = ['lvl', 'pie', 'bos', 'med', 'ser'], MAX = [999, 9999, 1e6, 999, 1e6], MIN = [1, 1, 0, 0, 0], DNI = 60, TOP = 50, CEG = {raz: 200, dzien: 400}; // cegły: ile naraz i ile na dobę od jednego gracza
const BRZYDKIE = /k[u*]rw[a-zęąó]*|chuj[a-zęąó]*|\bhuj[a-zęąó]*|jeb[a-zęąó]*|pierdol[a-zęąó]*|pizd[a-zęąó]*|cip[ay]\b|fuck|shit|bitch|nigg|cunt|https?:|www\.|\.(pl|com|net|ru|gg)\b/gi;
const NAG = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400'};
const odp = (o, kod = 200) => new Response(JSON.stringify(o), {status: kod, headers: {...NAG, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}});
const unb = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), sek = () => Math.floor(Date.now() / 1000);
const imie = s => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/g, '').slice(0, 16).replace(BRZYDKIE, '*').trim() || 'Gracz';
const idOf = async p => { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', p)); return [...h.slice(0, 10)].map(x => ABC[x % 32]).join(''); };
let gotowe = false, pam = null, bud = null, poStarcie = false; const ruch = new Map(); // pamięć tej kopii programu: baza założona, ostatnia lista, ile próśb przyszło z jednego miejsca (nie zapisywane)
async function baza(env) { if (gotowe) return; await env.DB.batch([env.DB.prepare('CREATE TABLE IF NOT EXISTS gracze (id TEXT PRIMARY KEY, n TEXT NOT NULL, k TEXT NOT NULL, lvl INTEGER, pie INTEGER, bos INTEGER, med INTEGER, ser INTEGER, t INTEGER NOT NULL, ts INTEGER NOT NULL) WITHOUT ROWID'), env.DB.prepare('CREATE TABLE IF NOT EXISTS lista (k INTEGER PRIMARY KEY, t INTEGER NOT NULL, v TEXT NOT NULL)'), env.DB.prepare('CREATE TABLE IF NOT EXISTS budowa (id TEXT PRIMARY KEY, n TEXT NOT NULL, c INTEGER NOT NULL, ts INTEGER NOT NULL, d INTEGER NOT NULL, dc INTEGER NOT NULL) WITHOUT ROWID')]); gotowe = true; }
const zaDuzo = (ip, ile) => { const m = Math.floor(Date.now() / 60000); if (ruch.m !== m) { ruch.clear(); ruch.m = m; } const n = (ruch.get(ip) || 0) + 1; ruch.set(ip, n); return n > ile; };
// lista liczona najwyżej raz na minutę (przy wielu tysiącach graczy rzadziej), żeby zmieścić się w darmowym limicie
async function lista(env) {
  const now = sek(), stara = v => now - v.t > Math.max(60, v.n / 15); if (pam && !stara(pam)) return pam;
  const w = await env.DB.prepare('SELECT v FROM lista WHERE k = 1').first(); if (w) { const v = JSON.parse(w.v); if (!stara(v)) return pam = v; }
  const {results: G} = await env.DB.prepare('SELECT * FROM gracze WHERE t > ?').bind(now - DNI * 86400).all(), S = new Map(), P = [];
  KOL.forEach(k => { const L = G.filter(g => g[k] > 0).sort((a, b) => b[k] - a[k] || a.t - b.t); L.slice(0, TOP).forEach(g => S.set(g.id, g)); const p = []; for (let i = 0; i < L.length; i = i < 100 ? i + 1 : Math.ceil(i * 1.06)) p.push([i + 1, L[i][k]]); P.push(p); });
  pam = {t: now, n: G.length, R: [...S.values()].map(g => [g.id, g.n, g.k, g.lvl, g.pie, g.bos, g.med, g.ser, g.t]), P};
  await env.DB.prepare('INSERT INTO lista (k, t, v) VALUES (1, ?1, ?2) ON CONFLICT (k) DO UPDATE SET t = ?1, v = ?2').bind(now, JSON.stringify(pam)).run(); return pam;
}
async function wpis(req, env) {
  const s = await req.text(); if (s.length > 1500) return odp({err: 'za długie'}, 413); let m; try { m = JSON.parse(s); } catch (e) { return odp({err: 'zły zapis'}, 400); }
  if (!m || typeof m.i !== 'string' || typeof m.p !== 'string' || m.p.length > 120 || typeof m.s !== 'string' || m.s.length > 120 || !Array.isArray(m.r) || m.r.length !== 7 || !Number.isSafeInteger(m.t)) return odp({err: 'zły zapis'}, 400);
  const L = m.r.slice(2); if (typeof m.r[0] !== 'string' || !KL.includes(m.r[1]) || L.some((v, i) => !Number.isSafeInteger(v) || v < MIN[i] || v > MAX[i])) return odp({err: 'złe liczby'}, 400);
  if (L[1] > 100 && L[0] < 5) return odp({err: 'niemożliwy wynik'}, 422); // tak głęboko nikt nie zejdzie na tak niskim poziomie
  let ok = false; try { const p = unb(m.p); if (await idOf(p) !== m.i) return odp({err: 'zły klucz'}, 403); const k = await crypto.subtle.importKey('raw', p, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']); ok = await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, k, unb(m.s), new TextEncoder().encode(`mrokhelm-ranking|${SEZON}|${m.i}|${m.t}|${JSON.stringify(m.r)}`)); } catch (e) {} if (!ok) return odp({err: 'zły podpis'}, 403);
  await baza(env); const now = sek(), o = await env.DB.prepare('SELECT t, ts FROM gracze WHERE id = ?').bind(m.i).first(); if (o && m.t <= o.ts) return odp({err: 'stary wpis', ts: o.ts}, 409); if (o && now - o.t < 20) return odp({err: 'za szybko'}, 429);
  await env.DB.prepare('INSERT INTO gracze (id, n, k, lvl, pie, bos, med, ser, t, ts) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10) ON CONFLICT (id) DO UPDATE SET n = ?2, k = ?3, lvl = ?4, pie = ?5, bos = ?6, med = ?7, ser = ?8, t = ?9, ts = ?10').bind(m.i, imie(m.r[0]), m.r[1], ...L, now, m.t).run();
  return odp({ok: 1, ...await lista(env)});
}
const podpis = async (m, tekst) => { try { const p = unb(m.p); if (await idOf(p) !== m.i) return false; const k = await crypto.subtle.importKey('raw', p, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']); return await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, k, unb(m.s), new TextEncoder().encode(tekst)); } catch (e) { return false; } };
// budowa Przystani: suma od wszystkich i dziesięciu najhojniejszych, liczone najwyżej raz na 20 s
async function budowa(env, swieza) { const now = sek(); if (bud && !swieza && now - bud.t < 20) return bud; const [a, b] = await env.DB.batch([env.DB.prepare('SELECT COALESCE(SUM(c), 0) AS s, COUNT(*) AS n FROM budowa'), env.DB.prepare('SELECT id, n, c FROM budowa ORDER BY c DESC, ts LIMIT 10')]); return bud = {t: now, s: a.results[0].s, n: a.results[0].n, L: b.results.map(q => [q.id, q.n, q.c])}; }
async function cegly(req, env) {
  const s = await req.text(); if (s.length > 1000) return odp({err: 'za długie'}, 413); let m; try { m = JSON.parse(s); } catch (e) { return odp({err: 'zły zapis'}, 400); }
  if (!m || typeof m.i !== 'string' || typeof m.p !== 'string' || m.p.length > 120 || typeof m.s !== 'string' || m.s.length > 120 || typeof m.n !== 'string' || m.n.length > 40 || !Number.isSafeInteger(m.t) || !Number.isSafeInteger(m.c) || m.c < 1 || m.c > CEG.raz) return odp({err: 'zły zapis'}, 400);
  if (!await podpis(m, `mrokhelm-budowa|${SEZON}|${m.i}|${m.t}|${m.c}|${m.n}`)) return odp({err: 'zły podpis'}, 403);
  await baza(env); const now = sek(), d = Math.floor(now / 86400), o = await env.DB.prepare('SELECT c, ts, d, dc FROM budowa WHERE id = ?').bind(m.i).first(); if (o && m.t <= o.ts) return odp({err: 'stary wpis', ts: o.ts, moje: o.c, ...await budowa(env)}, 409);
  const dzis = o && o.d === d ? o.dc : 0, c = Math.min(m.c, CEG.dzien - dzis); if (c < 1) return odp({err: 'dosyć na dziś', moje: o.c, ...await budowa(env)}, 429);
  const w = await env.DB.prepare('INSERT INTO budowa (id, n, c, ts, d, dc) VALUES (?1, ?2, ?3, ?4, ?5, ?3) ON CONFLICT (id) DO UPDATE SET n = ?2, c = c + ?3, ts = ?4, d = ?5, dc = ?6 WHERE ts < ?4').bind(m.i, imie(m.n), c, m.t, d, dzis + c).run(); if (!w.meta.changes) return odp({err: 'stary wpis', ts: m.t}, 409);
  return odp({ok: 1, dane: c, moje: (o ? o.c : 0) + c, ...await budowa(env, true)});
}
export default { async fetch(req, env) {
  const u = new URL(req.url), ip = req.headers.get('cf-connecting-ip') || '?'; if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: NAG});
  try {
    if (zaDuzo(ip, 60)) return odp({err: 'za szybko'}, 429);
    if (u.pathname.startsWith('/w/')) { const n = u.pathname.slice(3); if (!POKOJ.test(n) || req.headers.get('upgrade') !== 'websocket') return odp({err: 'zły pokój'}, 400); if (!env.POKOJE) return odp({err: 'wyłączone'}, 503); return await env.POKOJE.get(env.POKOJE.idFromName(n), {locationHint: 'eeur'}).fetch(req); }
    if (u.pathname === '/s' && req.method === 'POST') { await baza(env); return await pytanie(req, env, odp, podpis); }
    if (['/r', '/p', '/'].includes(u.pathname)) { await baza(env); const S = await przeglad(env); if (!S.ok && req.method === 'POST') return odp({err: 'czekaj'}, 503); if (S.ok && !poStarcie) { poStarcie = true; pam = bud = null; } } // najpierw nowy start, dopiero potem nowe wyniki
    if (u.pathname === '/r' && req.method === 'POST') return await wpis(req, env);
    if (u.pathname === '/r' && req.method === 'GET') { await baza(env); return odp(await lista(env)); }
    if (u.pathname === '/p' && req.method === 'POST') return await cegly(req, env);
    if (u.pathname === '/p' && req.method === 'GET') { await baza(env); return odp(await budowa(env)); }
    if (u.pathname === '/n' && req.method === 'POST') return await wpisN(req, env, odp, podpis, imie);
    if (u.pathname === '/n' && req.method === 'GET') return odp(await najazdy(env));
    if (u.pathname === '/z' && req.method === 'POST') return await chmura(req, env, odp, ip);
    if (u.pathname === '/i' && req.method === 'POST') { await baza(env); return await zaproszenia(req, env, odp, ip, podpis); }
    if (u.pathname === '/t' && req.method === 'POST') return await wpisT(req, env, odp, podpis, imie, bazaK);
    if (u.pathname === '/t' && req.method === 'GET') return odp(await tablica(env));
    if (u.pathname === '/k' && req.method === 'POST') return await kodUzyj(req, env, odp, ip, podpis);
    if (u.pathname === '/k/panel' && req.method === 'POST') return await panel(req, env, odp);
    if (u.pathname === '/k' && req.method === 'GET') return strona(env);
    if (u.pathname === '/' && req.method === 'GET') { await baza(env); const l = await lista(env); return new Response(`Ranking MROKHELM działa. Graczy na liście: ${l.n}. ${opis(await przeglad(env))}. Łączenie graczy: ${env.POKOJE ? 'włączone' : 'wyłączone'}. Panel kodów: ${(env.HASLO_PANELU || '').length < 12 ? 'bez hasła' : 'gotowy'}`, {headers: {...NAG, 'content-type': 'text/plain; charset=utf-8'}}); }
    return odp({err: 'nie ma takiej strony'}, 404);
  } catch (e) { console.log('błąd', e && e.message); return odp({err: 'błąd serwera'}, 500); }
} };
