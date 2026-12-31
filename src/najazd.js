// MROKHELM: ranking Najazdu na zamek. Ile fal ktoś wytrzymał na moście, osobno w pojedynkę i w drużynie. Zostaje tylko najlepszy wynik gracza.
//   POST /n   {i, p, t, n: imię, k: klasa, f: fale, d: ilu graczy, c: czas w sekundach, s: podpis}   → {ok, m: miejsce, ...lista}
//   GET  /n   {S: najlepsi w pojedynkę, D: najlepsi w drużynie, ns, nd: ilu graczy}   wiersz: [id, imię, klasa, fale, ilu graczy, czas]
import { SEZON } from './sezon.js';
const KL = ['berserker', 'paladyn', 'alchemik', 'cien', 'lowczyni', 'nekromanta', 'kaplanka'], TOP = 50, sek = () => Math.floor(Date.now() / 1000);
let gotowe = false, pam = null;
async function baza(env) { if (gotowe) return; await env.DB.batch([env.DB.prepare('CREATE TABLE IF NOT EXISTS najazd (id TEXT NOT NULL, w INTEGER NOT NULL, n TEXT NOT NULL, k TEXT NOT NULL, f INTEGER NOT NULL, d INTEGER NOT NULL, c INTEGER NOT NULL, t INTEGER NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (id, w)) WITHOUT ROWID'), env.DB.prepare('CREATE INDEX IF NOT EXISTS najazd_f ON najazd (w, f DESC, c)')]); gotowe = true; }
// kolejność: więcej fal, potem krótszy czas, potem kto pierwszy
export async function najazdy(env, swieza) {
  const now = sek(); if (pam && !swieza && now - pam.t < 30) return pam; await baza(env); const L = w => env.DB.prepare('SELECT id, n, k, f, d, c FROM najazd WHERE w = ? ORDER BY f DESC, c, t LIMIT ' + TOP).bind(w), I = w => env.DB.prepare('SELECT COUNT(*) AS n FROM najazd WHERE w = ?').bind(w);
  const [a, b, c, d] = await env.DB.batch([L(0), L(1), I(0), I(1)]), z = q => q.results.map(o => [o.id, o.n, o.k, o.f, o.d, o.c]); return pam = {t: now, S: z(a), D: z(b), ns: c.results[0].n, nd: d.results[0].n};
}
export async function wpisN(req, env, odp, podpis, imie) {
  const s = await req.text(); if (s.length > 1000) return odp({err: 'za długie'}, 413); let m; try { m = JSON.parse(s); } catch (e) { return odp({err: 'zły zapis'}, 400); }
  if (!m || typeof m.i !== 'string' || typeof m.p !== 'string' || m.p.length > 120 || typeof m.s !== 'string' || m.s.length > 120 || typeof m.n !== 'string' || m.n.length > 40 || !KL.includes(m.k) || ![m.t, m.f, m.d, m.c].every(Number.isSafeInteger)) return odp({err: 'zły zapis'}, 400);
  if (m.f < 1 || m.f > 300 || m.d < 1 || m.d > 8 || m.c < 1 || m.c > 86400) return odp({err: 'złe liczby'}, 400); if (m.c < m.f * 5) return odp({err: 'niemożliwy wynik'}, 422); // fala nie trwa krócej niż 5 sekund
  if (!await podpis(m, `mrokhelm-najazd|${SEZON}|${m.i}|${m.t}|${m.n}|${m.k}|${m.f}|${m.d}|${m.c}`)) return odp({err: 'zły podpis'}, 403);
  await baza(env); const w = m.d > 1 ? 1 : 0, now = sek(), o = await env.DB.prepare('SELECT f, c, t, ts FROM najazd WHERE id = ? AND w = ?').bind(m.i, w).first(); if (o && m.t <= o.ts) return odp({err: 'stary wpis', ts: o.ts}, 409); if (o && now - o.t < 10) return odp({err: 'za szybko'}, 429);
  const lepszy = !o || m.f > o.f || m.f === o.f && m.c < o.c; if (lepszy) await env.DB.prepare('INSERT INTO najazd (id, w, n, k, f, d, c, t, ts) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT (id, w) DO UPDATE SET n = ?3, k = ?4, f = ?5, d = ?6, c = ?7, t = ?8, ts = ?9').bind(m.i, w, imie(m.n), m.k, m.f, m.d, m.c, now, m.t).run();
  const f = lepszy ? m.f : o.f, c = lepszy ? m.c : o.c, q = await env.DB.prepare('SELECT COUNT(*) AS n FROM najazd WHERE w = ?1 AND id <> ?4 AND (f > ?2 OR f = ?2 AND c < ?3)').bind(w, f, c, m.i).first();
  return odp({ok: 1, m: q.n + 1, ...await najazdy(env, lepszy)});
}
