// MROKHELM: pokoje do łączenia graczy przez serwer (lista graczy, wspólna Przystań, a we wspólnej grze zapas, gdy połączenie wprost się nie uda).
//   GET /w/<pokój>?r=h   prowadzący: jeden na pokój (zajęty → zamknięcie z kodem 4001)
//   GET /w/<pokój>?r=g   gość: dostaje połączenie z prowadzącym (nie ma go → 4004)
// Serwer tylko przekazuje teksty między prowadzącym a gośćmi. Niczego nie zapisuje w bazie ani w dzienniku.
//   prowadzący dostaje: „+|5” wszedł gość 5, „-|5” wyszedł, „5|treść”; wysyła: „+|5” gotów na rozmowę z gościem 5, „-|5” rozłącz go, „5,7|treść”
//   obaj mogą dostać „x|kod”: rozłączenie z powodem
//   gość dostaje: „+” połączony, „=treść”; wysyła: „=treść”, a „!” gdy prowadzący nie odpowiada (np. gra zminimalizowana w telefonie): wtedy traci pokój
import { DurableObject } from 'cloudflare:workers';
export const POKOJ = /^(mrokhelm-(przystan|tawerna)-v\d+-\d{1,2}|lochy-otchlani-v\d+-[a-z0-9]{4,8})$/; const LIM = {gosci: 70, znakow: 200000, naSek: 90};
export class Pokoj extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.t = new Map(); this.hs = 0; }
  h() { return this.ctx.getWebSockets('h').find(w => w.readyState === 1) || null; }
  g(n) { return this.ctx.getWebSockets('g' + n)[0] || null; }
  zamknij(w, k, s) { if (k > 4000) try { w.send('x|' + k); } catch (e) {} try { w.close(k, s); } catch (e) {} } // „x|kod” dochodzi od razu, a samo zamknięcie potrafi się spóźnić
  async fetch(req) {
    const r = new URL(req.url).searchParams.get('r') === 'h' ? 'h' : 'g', [a, b] = Object.values(new WebSocketPair()), H = this.h(), odm = (k, s) => { b.accept(); this.zamknij(b, k, s); return new Response(null, {status: 101, webSocket: a}); };
    if (r === 'h') { if (H) return odm(4001, 'zajety'); this.ctx.acceptWebSocket(b, ['h']); b.serializeAttachment({r}); this.hs = Date.now(); b.send('ok'); return new Response(null, {status: 101, webSocket: a}); }
    if (!H) return odm(4004, 'brak'); const G = this.ctx.getWebSockets('g'); if (G.length >= LIM.gosci) return odm(4003, 'pelno');
    const Z = new Set(G.map(w => (w.deserializeAttachment() || {}).n)); let n = 1 + Math.floor(Math.random() * 9000); while (Z.has(n)) n++; this.ctx.acceptWebSocket(b, ['g', 'g' + n]); b.serializeAttachment({r, n, ok: 0}); H.send('+|' + n); return new Response(null, {status: 101, webSocket: a});
  }
  zaDuzo(w) { const s = Math.floor(Date.now() / 1000), q = this.t.get(w); if (!q || q[0] !== s) { this.t.set(w, [s, 1]); return false; } return ++q[1] > (w === this.h() ? LIM.naSek * 6 : LIM.naSek); }
  webSocketMessage(w, m) {
    if (typeof m !== 'string' || m.length > LIM.znakow) return this.zamknij(w, 4009, 'za dlugie'); const A = w.deserializeAttachment() || {};
    if (A.r === 'h') { this.hs = Date.now(); const i = m.indexOf('|'), k = m.slice(0, i), d = m.slice(i + 1); if (i < 1 || i > 600) return; if (k === '+' || k === '-') { const g = this.g(+d); if (!g) return; if (k === '-') return this.zamknij(g, 4002, 'koniec'); const q = g.deserializeAttachment(); if (!q.ok) { g.serializeAttachment({...q, ok: 1}); try { g.send('+'); } catch (e) {} } return; }
      const o = '=' + d; for (const n of k.split(',')) { const g = this.g(+n); if (g) try { g.send(o); } catch (e) {} } return; }
    if (this.zaDuzo(w)) return; const H = this.h(); if (!H) return this.zamknij(w, 4004, 'brak');
    if (m === '!') { if (!A.ok || Date.now() - this.hs > 20000) this.wymien(H); return; } if (A.ok && m[0] === '=') try { H.send(A.n + '|' + m.slice(1)); } catch (e) {}
  }
  wymien(H) { this.zamknij(H, 4010, 'nie odpowiada'); for (const g of this.ctx.getWebSockets('g')) this.zamknij(g, 4004, 'brak'); }
  webSocketClose(w, k) { const A = w.deserializeAttachment() || {}; this.t.delete(w); if (A.r === 'h') { if (!this.ctx.getWebSockets('h').some(q => q !== w && q.readyState === 1)) for (const g of this.ctx.getWebSockets('g')) this.zamknij(g, 4004, 'brak'); } else if (A.r === 'g') { const H = this.h(); if (H) try { H.send('-|' + A.n); } catch (e) {} } try { w.close(k >= 3000 && k < 5000 ? k : 1000, ''); } catch (e) {} }
  webSocketError(w) { this.webSocketClose(w, 1000); }
}
