// MROKHELM: zapis gry w chmurze. Zapis przychodzi już zaszyfrowany kluczem wyliczonym z kodu gracza, więc serwer nie zna ani kodu, ani treści.
//   POST /z   {a: 'stan' | 'wez' | 'daj' | 'usun', i: id zapisu, k: klucz dostępu, ...}
//     stan → {rev, ts, n, W: [[rev, ts], …]}          jest / nie ma i jakie są starsze wersje
//     wez  {r?: rev} → {rev, ts, n, d}                treść (najnowsza albo wskazana starsza)
//     daj  {b: rev, na którym gracz pracował (0 = nowy), n: znacznik wysyłki, d: treść, z?: 1 = poprzednią wersję zachowaj} → {ok, rev} albo 409, gdy w chmurze jest już coś nowszego
//     usun → {ok}                                     kasuje zapis i wszystkie wersje
const ZAP = {max: 900000, ile: 6, odstep: 900, nowych: 12, lat: 2}; // wielkość, ile wersji, co ile sekund osobna wersja, ile nowych zapisów na dobę z jednego miejsca, po ilu latach bez gry kasować
const sek = () => Math.floor(Date.now() / 1000), hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
let gotowe = false; const nowe = new Map(); // pamięć tej kopii programu, nie zapisywana
async function baza(env) { if (gotowe) return; await env.DB.batch([env.DB.prepare('CREATE TABLE IF NOT EXISTS zapisy (id TEXT PRIMARY KEY, kh TEXT NOT NULL, rev INTEGER NOT NULL, ts INTEGER NOT NULL, n TEXT NOT NULL) WITHOUT ROWID'), env.DB.prepare('CREATE TABLE IF NOT EXISTS wersje (id TEXT NOT NULL, rev INTEGER NOT NULL, ts INTEGER NOT NULL, n TEXT NOT NULL, z INTEGER NOT NULL DEFAULT 0, d TEXT NOT NULL, PRIMARY KEY (id, rev))')]); gotowe = true; }
// które starsze wersje wyrzucić: poprzednia odpada, gdy jest za blisko jeszcze starszej (chyba że ma być zachowana), a gdy jest ich za dużo, zostają coraz rzadsze
export function doKosza(W, now) { // W: [[rev, ts, z], …] od najnowszej; najnowsza zostaje zawsze
  const L = W.map(q => [...q]), K = []; if (L.length > 2 && !L[1][2] && L[1][1] - L[2][1] < ZAP.odstep) K.push(...L.splice(1, 1));
  while (L.length > ZAP.ile) { let m = 1, best = Infinity; for (let i = 1; i < L.length; i++) { const nast = L[i + 1] ? L[i + 1][1] : L[i][1] - 86400 * 7, v = (L[i - 1][1] - nast) / (now - L[i][1] + 600) * (L[i][2] ? 3 : 1); if (v < best) { best = v; m = i; } } K.push(...L.splice(m, 1)); }
  return K.map(q => q[0]); }
export async function chmura(req, env, odp, ip) {
  const s = await req.text(); if (s.length > ZAP.max + 2000) return odp({err: 'za długie'}, 413); let m; try { m = JSON.parse(s); } catch (e) { return odp({err: 'zły zapis'}, 400); }
  if (!m || !/^[A-Z2-9]{20}$/.test(m.i) || !/^[A-Za-z0-9+/]{43}=$/.test(m.k) || !['stan', 'wez', 'daj', 'usun'].includes(m.a)) return odp({err: 'zły zapis'}, 400);
  await baza(env); const kh = await hex('mrokhelm-chmura|' + m.k), o = await env.DB.prepare('SELECT kh, rev, ts, n FROM zapisy WHERE id = ?').bind(m.i).first(); if (o && o.kh !== kh) return odp({err: 'zły klucz'}, 403);
  if (m.a === 'daj') {
    if (!Number.isSafeInteger(m.b) || m.b < 0 || typeof m.n !== 'string' || !/^[A-Za-z0-9]{8,24}$/.test(m.n) || typeof m.d !== 'string' || m.d.length < 40 || m.d.length > ZAP.max || !/^[A-Za-z0-9+/=]+$/.test(m.d)) return odp({err: 'zły zapis'}, 400);
    const now = sek(), rev = m.b + 1;
    if (!o) { if (m.b) return odp({err: 'brak'}, 404); const d = Math.floor(now / 86400), q = ip + '|' + d, n = nowe.get(q) || 0; if (n >= ZAP.nowych) return odp({err: 'za dużo nowych'}, 429); if (nowe.size > 5000) nowe.clear(); nowe.set(q, n + 1);
      try { await env.DB.batch([env.DB.prepare('INSERT INTO zapisy (id, kh, rev, ts, n) VALUES (?1, ?2, 1, ?3, ?4)').bind(m.i, kh, now, m.n), env.DB.prepare('INSERT INTO wersje (id, rev, ts, n, z, d) VALUES (?1, 1, ?2, ?3, 0, ?4)').bind(m.i, now, m.n, m.d)]); } catch (e) { return odp({err: 'nowsze'}, 409); } return odp({ok: 1, rev: 1, ts: now}); }
    if (o.n === m.n) return odp({ok: 1, rev: o.rev, ts: o.ts}); // ta sama wysyłka doszła drugi raz
    if (o.rev !== m.b) return odp({err: 'nowsze', rev: o.rev, ts: o.ts, n: o.n}, 409); if (now - o.ts < 4) return odp({err: 'za szybko'}, 429);
    const w = await env.DB.batch([env.DB.prepare('UPDATE zapisy SET rev = ?2, ts = ?3, n = ?4 WHERE id = ?1 AND rev = ?5').bind(m.i, rev, now, m.n, m.b), env.DB.prepare('INSERT INTO wersje (id, rev, ts, n, z, d) SELECT ?1, ?2, ?3, ?4, 0, ?5 WHERE EXISTS (SELECT 1 FROM zapisy WHERE id = ?1 AND rev = ?2 AND n = ?4)').bind(m.i, rev, now, m.n, m.d), ...(m.z ? [env.DB.prepare('UPDATE wersje SET z = 1 WHERE id = ?1 AND rev = ?2').bind(m.i, m.b)] : [])]);
    if (!w[0].meta.changes) return odp({err: 'nowsze'}, 409);
    const {results: W} = await env.DB.prepare('SELECT rev, ts, z FROM wersje WHERE id = ? ORDER BY rev DESC').bind(m.i).all(), K = doKosza(W.map(q => [q.rev, q.ts, q.z]), now); if (K.length) await env.DB.batch(K.map(r => env.DB.prepare('DELETE FROM wersje WHERE id = ?1 AND rev = ?2').bind(m.i, r)));
    if (Math.random() < .003) { const g = now - ZAP.lat * 31536000; await env.DB.batch([env.DB.prepare('DELETE FROM wersje WHERE id IN (SELECT id FROM zapisy WHERE ts < ?)').bind(g), env.DB.prepare('DELETE FROM zapisy WHERE ts < ?').bind(g)]); }
    return odp({ok: 1, rev, ts: now}); }
  if (!o) return odp({err: 'brak'}, 404);
  if (m.a === 'usun') { await env.DB.batch([env.DB.prepare('DELETE FROM wersje WHERE id = ?').bind(m.i), env.DB.prepare('DELETE FROM zapisy WHERE id = ?').bind(m.i)]); return odp({ok: 1}); }
  if (m.a === 'wez') { const r = m.r === undefined ? o.rev : m.r; if (!Number.isSafeInteger(r)) return odp({err: 'zły zapis'}, 400); const w = await env.DB.prepare('SELECT rev, ts, n, d FROM wersje WHERE id = ?1 AND rev = ?2').bind(m.i, r).first(); return w ? odp({ok: 1, ...w, akt: o.rev}) : odp({err: 'brak wersji'}, 404); }
  const {results: W} = await env.DB.prepare('SELECT rev, ts FROM wersje WHERE id = ? ORDER BY rev DESC').bind(m.i).all(); return odp({ok: 1, rev: o.rev, ts: o.ts, n: o.n, W: W.map(q => [q.rev, q.ts])});
}
