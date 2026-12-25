// MROKHELM: nowy start (sezon 2). Wszyscy zaczynają od zera, zostają tylko konta z listy ZOSTAJA, rozpoznane po kluczu z rankingu.
//   POST /s {i, p, t, s: podpis}  → {ok, zostaje: true/false} albo {err: 'czekaj'}, dopóki przegląd rankingu się nie udał
// Przegląd robi się raz, przy pierwszym zapytaniu po wdrożeniu: zapamiętuje identyfikatory kont o tych nickach, a potem czyści ranking i cegły całej reszty.
// Gdy w rankingu brakuje któregoś z nicków, nic nie jest kasowane.
export const SEZON = 2, ZOSTAJA = ['zefiryn', 'spankus'];
const sek = () => Math.floor(Date.now() / 1000); let stan = null;
export async function przeglad(env) {
  if (stan && stan.ok) return stan; const D = env.DB; await D.batch([D.prepare('CREATE TABLE IF NOT EXISTS zostaja (id TEXT PRIMARY KEY, n TEXT NOT NULL) WITHOUT ROWID'), D.prepare('CREATE TABLE IF NOT EXISTS sezon (k INTEGER PRIMARY KEY, ts INTEGER NOT NULL)'), D.prepare('CREATE TABLE IF NOT EXISTS stare_wyniki (sezon INTEGER NOT NULL, co TEXT NOT NULL, v TEXT NOT NULL)')]);
  const z = await D.prepare('SELECT ts FROM sezon WHERE k = ?').bind(SEZON).first(); if (z) { const {results: L} = await D.prepare('SELECT id, n FROM zostaja').all(); return stan = {ok: true, ts: z.ts, L, S: new Set(L.map(q => q.id))}; }
  const ph = ZOSTAJA.map(() => '?').join(','), {results: G} = await D.prepare(`SELECT id, n FROM gracze WHERE lower(trim(n)) IN (${ph})`).bind(...ZOSTAJA).all(), brak = ZOSTAJA.filter(n => !G.some(g => g.n.trim().toLowerCase() === n)); if (brak.length) return {ok: false, brak, L: G};
  const g = await D.prepare('SELECT * FROM gracze').all(), b = await D.prepare('SELECT * FROM budowa').all(); // stare wyniki zostają w osobnej tabeli, gdyby coś trzeba było przywrócić
  await D.batch([D.prepare('INSERT INTO sezon (k, ts) VALUES (?, ?)').bind(SEZON, sek()), D.prepare("INSERT INTO stare_wyniki (sezon, co, v) VALUES (?1, 'gracze', ?2), (?1, 'budowa', ?3)").bind(SEZON - 1, JSON.stringify(g.results), JSON.stringify(b.results)), ...G.map(q => D.prepare('INSERT INTO zostaja (id, n) VALUES (?, ?)').bind(q.id, q.n)), D.prepare('DELETE FROM gracze WHERE id NOT IN (SELECT id FROM zostaja)'), D.prepare('DELETE FROM budowa WHERE id NOT IN (SELECT id FROM zostaja)'), D.prepare('DELETE FROM lista')]);
  return przeglad(env); // numer sezonu jest kluczem, więc drugi równoległy przegląd się wycofa w całości
}
export async function pytanie(req, env, odp, podpis) {
  const s = await req.text(); let m; try { m = s.length < 1000 ? JSON.parse(s) : null; } catch (e) {} if (!m || typeof m.i !== 'string' || typeof m.p !== 'string' || m.p.length > 120 || typeof m.s !== 'string' || m.s.length > 120 || !Number.isSafeInteger(m.t)) return odp({err: 'zły zapis'}, 400);
  if (!await podpis(m, `mrokhelm-sezon|${SEZON}|${m.i}|${m.t}`)) return odp({err: 'zły podpis'}, 403); const S = await przeglad(env); return S.ok ? odp({ok: 1, zostaje: S.S.has(m.i)}) : odp({err: 'czekaj'}, 503);
}
export const opis = S => S.ok ? `Nowy start: gotowy. Zostały konta: ${S.L.map(q => q.n).join(', ')} (${S.L.length})` : `Nowy start: czeka, w rankingu nie ma: ${S.brak.join(', ')}`;
