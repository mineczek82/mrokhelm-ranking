// MROKHELM: tablica wspierających w Przystani. Trafia na nią tylko gracz, który użył kodu premium i sam poprosił o wpis; w każdej chwili może go zdjąć.
//   POST /t  {i, p, t, n: imię, a: 1 = wpisz, 0 = usuń, s: podpis}  → {ok, na: true/false, n, L}
//   GET  /t  {n: ilu, L: [[imię, staż w miesiącach, id]]}, od najdłuższego stażu
const sek = () => Math.floor(Date.now() / 1000), ILE = 120; let gotowe = false, pam = null;
export async function bazaT(env) { if (gotowe) return; await env.DB.prepare('CREATE TABLE IF NOT EXISTS tablica (id TEXT PRIMARY KEY, n TEXT NOT NULL, st INTEGER NOT NULL, od INTEGER NOT NULL, ts INTEGER NOT NULL) WITHOUT ROWID').run(); gotowe = true; }
export async function tablica(env, swieza) { const now = sek(); if (pam && !swieza && now - pam.t < 60) return pam; await bazaT(env); const [a, b] = await env.DB.batch([env.DB.prepare('SELECT COUNT(*) AS n FROM tablica WHERE n <> ?1').bind(''), env.DB.prepare("SELECT id, n, st FROM tablica WHERE n <> '' ORDER BY st DESC, od LIMIT ?1").bind(ILE)]); return pam = {t: now, n: a.results[0].n, L: b.results.map(q => [q.n, q.st, q.id])}; }
export async function wpisT(req, env, odp, podpis, imie, bazaK) {
  const s = await req.text(); let m; try { m = s.length < 1000 ? JSON.parse(s) : null; } catch (e) {}
  if (!m || typeof m.i !== 'string' || typeof m.p !== 'string' || m.p.length > 120 || typeof m.s !== 'string' || m.s.length > 120 || typeof m.n !== 'string' || m.n.length > 40 || !Number.isSafeInteger(m.t) || (m.a !== 0 && m.a !== 1)) return odp({err: 'zły zapis'}, 400);
  if (!await podpis(m, `mrokhelm-tablica|${m.i}|${m.t}|${m.a}|${m.n}`)) return odp({err: 'zły podpis'}, 403); await bazaK(env); await bazaT(env); const now = sek(), o = await env.DB.prepare('SELECT ts, od FROM tablica WHERE id = ?').bind(m.i).first(); if (o && m.t <= o.ts) return odp({err: 'stary wpis', ts: o.ts}, 409);
  if (!m.a) { if (o) await env.DB.prepare("UPDATE tablica SET n = '', ts = ?2 WHERE id = ?1").bind(m.i, m.t).run(); return odp({ok: 1, na: false, ...await tablica(env, true)}); } // puste imię = zdjęty; zostaje sam czas, żeby nikt nie wysłał starego wpisu drugi raz
  const {results: K} = await env.DB.prepare('SELECT dni FROM kody WHERE kto = ?1 UNION ALL SELECT w.dni AS dni FROM kody_uzycia u JOIN kody_wspolne w ON w.kod = u.kod WHERE u.kto = ?1').bind(m.i).all(); if (!K.length) return odp({err: 'bez kodu'}, 403);
  const n = imie(m.n), st = Math.min(120, Math.floor(K.reduce((q, r) => q + (r.dni | 0), 0) / 30)); await env.DB.prepare('INSERT INTO tablica (id, n, st, od, ts) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (id) DO UPDATE SET n = ?2, st = ?3, ts = ?5 WHERE ts < ?5').bind(m.i, n, st, now, m.t).run();
  return odp({ok: 1, na: true, ja: [n, st], ...await tablica(env, true)});
}
