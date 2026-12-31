// Avisos con la página cerrada. La base llama a ronda() cada 5 minutos.
import webpush from "npm:web-push@3.6.7";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";

// deno-lint-ignore no-explicit-any
type J = any;
export type Vela = { t: number; h: number; l: number; c: number };
export type Aviso = { titulo: string; texto: string; url: string; tag: string };
const PAR: Record<string, string> = { BTCUSDT: "XBTUSD", ETHUSDT: "ETHUSD", SOLUSDT: "SOLUSD", XRPUSDT: "XRPUSD", EURUSD: "EURUSD", GBPUSD: "GBPUSD" };
// Cuánto tiene que moverse un par en una hora para avisar, en %
const FUERTE: Record<string, number> = { BTCUSDT: 2, ETHUSDT: 2.5, SOLUSDT: 3, XRPUSDT: 3, EURUSD: .4, GBPUSD: .4 };
const N = (x: number, d = 0) => x.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: "always" } as Intl.NumberFormatOptions);
export const hasta = (o: J, a: J) => Date.parse(o.hasta ?? "") || Date.parse(a.fecha) + (a.caducaHoras ?? 24) * 36e5;

export async function velas(sim: string): Promise<Vela[]> {
  const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${PAR[sim]}&interval=5&since=${Math.floor(Date.now() / 1000) - 4500}`, { signal: AbortSignal.timeout(8000) });
  const j = await r.json(), l = Object.entries(j.result ?? {}).find(([k]) => k !== "last")?.[1] as J[] | undefined;
  if (!l?.length) throw new Error("kraken " + sim + " " + (j.error ?? ""));
  return l.map((v) => ({ t: v[0] * 1000, h: +v[2], l: +v[3], c: +v[4] }));
}

// Avisos de una orden copiada. `v` son solo las velas posteriores a la última revisión y a la entrada
export function deOrden(f: J, v: Vela[], p: number, o: J, a: J, ult: J, ahora: number): (Aviso & { tipo: string })[] {
  const d = f.datos, corto = d.lado === "Short", s = corto ? -1 : 1, e = +(f.entrada_real ?? d.entrada), dec = d.dec ?? 0, sl = +d.sl;
  if (!(e > 0) || !(sl > 0) || e === sl || !Array.isArray(d.tps)) return [];
  const mejor = s * (corto ? Math.min(p, ...v.map((x) => x.l)) : Math.max(p, ...v.map((x) => x.h))), peor = s * (corto ? Math.max(p, ...v.map((x) => x.h)) : Math.min(p, ...v.map((x) => x.l)));
  const nom = `${d.lado} de ${d.nombre}`, base = { url: "#seguimiento", tag: f.k }, r = (p - e) * s / Math.abs(e - sl), P = N(p, dec);
  if (f.estado !== "abierta") {
    const fin = o ? hasta(o, a) : +d.hasta || 0;
    if (ahora > fin || s * p <= s * sl) return [];
    return peor <= s * e ? [{ ...base, tipo: "entrada", titulo: `${d.nombre} llegó a tu entrada`, texto: `${nom}: el precio tocó ${N(+d.entrada, dec)}. Entra solo si se cumple la condición de la orden.` }] : [];
  }
  if (peor <= s * sl) return [{ ...base, tipo: "sl", titulo: `${nom}: tocó el stop loss`, texto: `El precio pasó por ${N(sl, dec)}. Comprueba en tu bróker que la orden se cerró.` }];
  const n = d.tps.filter((t: J) => mejor >= s * +t.p).length;
  if (n) return [{ ...base, tipo: "tp" + n, titulo: `${nom}: llegó a TP${n}`, texto: `El precio pasó por ${N(+d.tps[n - 1].p, dec)}. Según el plan, ahí se cierra el ${d.tps[n - 1].pct} %.` }];
  const L: (Aviso & { tipo: string })[] = [];
  if (r <= -.6) L.push({ ...base, tipo: "peligro", titulo: `${nom}: cerca del stop loss`, texto: `Está en ${P} y el stop loss en ${N(sl, dec)}. Va en contra de lo previsto: revísala.` });
  else if ((p - e) * s >= .5 * Math.abs(+d.tps[0]?.p - e)) L.push({ ...base, tipo: "bien", titulo: `${nom}: va en buen camino`, texto: `Está en ${P}, a más de la mitad del camino hacia TP1.` });
  if (ult && a && ult.fecha > a.fecha && ult.sesgo === (corto ? "Alcista" : "Bajista")) L.push({ ...base, tipo: "contra", titulo: `${d.nombre}: el análisis cambió`, texto: `Ahora es ${ult.sesgo.toLowerCase()}, en contra de tu ${d.lado}. Mira si quieres cerrarla.` });
  return L;
}

// Avisos para todos: órdenes nuevas, cambios de tendencia y movimientos fuertes
export function generales(datos: J[], V: Record<string, Vela[]>, antes: J, ahora: number) {
  const an = datos.filter((x) => x.path.startsWith("analisis/")).map((x) => ({ ...x.data, id: x.path.slice(9) })).sort((x, y) => x.fecha < y.fecha ? 1 : -1);
  const ult: Record<string, J> = {}; for (const a of an) ult[a.simbolo] ??= a;
  const claves = an.flatMap((a) => a.ordenes.map((o: J) => a.id + "__" + o.id)), sesgos = Object.fromEntries(Object.values(ult).map((a) => [a.simbolo, a.sesgo]));
  const nuevas: Aviso[] = [], mercado: Aviso[] = [], golpes: Record<string, number> = { ...antes?.golpes };
  if (antes?.vistas) {
    const L = Object.values(ult).flatMap((a) => a.ordenes.map((o: J) => ({ a, o }))).filter(({ a, o }) => !antes.vistas.includes(a.id + "__" + o.id) && (!o.auto || o.auto === "pendiente") && hasta(o, a) > ahora);
    if (L.length) nuevas.push({ url: "#inicio", tag: "nuevas", titulo: L.length === 1 ? `Orden nueva: ${L[0].o.lado} de ${L[0].a.nombre}` : `Hay ${L.length} órdenes nuevas`,
      texto: L.map(({ a, o }) => `${o.lado} ${a.nombre} en ${N(o.entrada, a.decimales ?? 0)}`).join(". ") + ". Mira la condición antes de ponerla." });
    const C = Object.values(ult).filter((a) => antes.sesgos?.[a.simbolo] && antes.sesgos[a.simbolo] !== a.sesgo);
    if (C.length) mercado.push({ url: "#inicio", tag: "tendencia", titulo: C.length === 1 ? `${C[0].nombre}: cambió la tendencia` : "Cambió la tendencia de varios pares",
      texto: C.map((a) => `${a.nombre} pasó de ${String(antes.sesgos[a.simbolo]).toLowerCase()} a ${String(a.sesgo).toLowerCase()}`).join(". ") + "." });
  }
  for (const [s, v] of Object.entries(V)) {
    const p = v.at(-1)!, b = v.findLast((x) => x.t <= p.t - 36e5 + 6e4) ?? v[0];
    if (p.t < ahora - 15 * 6e4 || p.t - b.t < 45 * 6e4 || p.t - b.t > 80 * 6e4) continue; // mercado cerrado o faltan velas
    const c = (p.c / b.c - 1) * 100, k = s + (c > 0 ? "+" : "-");
    if (Math.abs(c) < FUERTE[s] || ahora - (golpes[k] ?? 0) < 3 * 36e5) continue;
    golpes[k] = ahora;
    mercado.push({ url: "#operar", tag: k, titulo: `${ult[s]?.nombre ?? s} ${c > 0 ? "sube" : "cae"} un ${N(Math.abs(c), 1)} % en una hora`, texto: `Está en ${N(p.c, ult[s]?.decimales ?? 0)}. Si tienes una orden abierta en este par, revísala.` });
  }
  return { nuevas, mercado, estado: { vistas: claves, sesgos, golpes, t: ahora }, an, ult };
}

export async function llaves(db: SupabaseClient) {
  const lee = async () => (await db.from("servidor").select("v").eq("k", "vapid").maybeSingle()).data?.v as { publicKey: string; privateKey: string } | undefined;
  let k = await lee();
  if (!k) { await db.from("servidor").upsert({ k: "vapid", v: webpush.generateVAPIDKeys() }, { onConflict: "k", ignoreDuplicates: true }); k = await lee(); }
  if (!k) throw new Error("sin llaves de avisos");
  return k;
}
export async function manda(db: SupabaseClient, web: string, S: J[], a: Aviso) {
  const k = await llaves(db); let ok = 0;
  await Promise.all(S.map(async (s) => {
    try {
      const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(a), { vapidDetails: { subject: web, ...k }, TTL: 3600, urgency: "high" });
      delete (d.headers as J)["Content-Length"];
      const r = await fetch(d.endpoint, { method: "POST", headers: d.headers as J, body: new Uint8Array(d.body), redirect: "error", signal: AbortSignal.timeout(10000) });
      if (r.ok) ok++; else if (r.status === 404 || r.status === 410) await db.from("aparatos").delete().eq("endpoint", s.endpoint);
      else console.error("aviso", r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.error("aviso", e instanceof Error ? e.message : e); }
  }));
  return ok;
}

export async function ronda(db: SupabaseClient, web: string, datos: J[]) {
  const ahora = Date.now(), antes = (await db.from("servidor").select("v").eq("k", "estado").maybeSingle()).data?.v as J;
  const V: Record<string, Vela[]> = {};
  await Promise.all(Object.keys(PAR).map((s) => velas(s).then((v) => { V[s] = v; }, (e) => console.error(String(e)))));
  const g = generales(datos, V, antes, ahora);
  // Se guarda antes de mandar: si algo falla, mejor perder un aviso que repetirlo cada 5 minutos
  const w = await db.from("servidor").upsert({ k: "estado", v: g.estado }); if (w.error) throw w.error;
  const { data: S, error } = await db.from("aparatos").select("*").limit(1000); if (error) throw error;
  let n = 0; if (!S.length) return { avisos: 0, aparatos: 0, pares: Object.keys(V).length };
  for (const a of g.nuevas) n += await manda(db, web, S.filter((s) => s.nuevas), a);
  for (const a of g.mercado) n += await manda(db, web, S.filter((s) => s.mercado), a);
  const quien = [...new Set(S.filter((s) => s.mias).map((s) => s.usuario))]; if (!quien.length) return { avisos: n };
  const { data: F, error: e2 } = await db.from("ordenes").select("*").in("usuario", quien).in("estado", ["pendiente", "abierta"]).gt("copiada", new Date(ahora - 30 * 864e5).toISOString()).limit(1000);
  if (e2) throw e2;
  for (const f of F) {
    const v = V[f.datos?.simbolo]; if (!v) continue;
    const [ai, oi] = f.k.split("__"), a = g.an.find((x) => x.id === ai), o = a?.ordenes.find((x: J) => x.id === oi);
    const de = Math.max((antes?.t ?? ahora) - 3e5, Date.parse(f.cambiada));
    if (v.at(-1)!.t < ahora - 15 * 6e4) continue;
    for (const { tipo, ...av } of deOrden(f, v.filter((x) => x.t >= de), v.at(-1)!.c, o, a, g.ult[f.datos.simbolo], ahora)) {
      const { data: q } = await db.from("avisados").upsert({ usuario: f.usuario, k: f.k, tipo }, { onConflict: "usuario,k,tipo", ignoreDuplicates: true }).select();
      if (q?.length) n += await manda(db, web, S.filter((s) => s.mias && s.usuario === f.usuario), av);
    }
  }
  return { avisos: n, aparatos: S.length, pares: Object.keys(V).length };
}
