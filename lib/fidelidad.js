/* Programa de beneficios JOHA: tarjeta de sellos, referidas, etiquetas en redes y la cuenta «Soy cliente».
   Seguridad:
   - todas las consultas son preparadas (bind): la inyección SQL no es posible;
   - contraseñas con PBKDF2-SHA256 (100.000 vueltas, sal aleatoria), comparación en tiempo constante;
   - sesión con token aleatorio (solo se guarda su hash) en cookie HttpOnly, Secure, SameSite=Strict, 7 días;
   - enlaces de activación / nueva contraseña de un solo uso, 48 horas, solo se guarda su hash;
   - límite de intentos por número y por conexión; respuestas sin detalles internos. */
import { json, ahora, texto, entero, sha256 } from "./db.js";

/* ---------- reglas del programa (cambiarlas aquí) ---------- */
export const REGLAS = {
  selloMinimo: 40000,          // compra pagada desde este valor (ya con descuento) = 1 sello
  sellosTarjeta: 5,            // sellos para completar la tarjeta
  sellos: { pct: 30, tope: 30000, grande: 200000, pctGrande: 20, topeGrande: 40000 },
  referidaNueva: 5,            // % para la persona nueva que llega con un código
  referidora: 15,              // % para quien la recomendó, cuando la nueva compra
  historia: 5,                 // % por historia etiquetando a JOHA
  post: 5000,                  // saldo en pesos por publicación etiquetando a JOHA
  diasVence: 60,
  desde: ""                    // fecha (AAAA-MM-DD) desde la que cuentan las compras para sellos; vacío = todas
};
const TEXTOS = {
  sellos: "Tarjeta de sellos completa",
  referida: "Beneficio por recomendación",
  referidora: "Alguien que recomendaste compró",
  historia: "Historia etiquetando a JOHA",
  post: "Publicación etiquetando a JOHA"
};

/* ---------- utilidades ---------- */
// celular colombiano normalizado a 10 cifras (quita +57, espacios y guiones)
export function normCel(v) {
  let d = String(v == null ? "" : v).replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("57")) d = d.slice(2);
  if (d.length > 10 && d.startsWith("0057")) d = d.slice(4);
  return /^\d{7,10}$/.test(d) ? d : "";
}
const enDias = d => new Date(Date.now() + d * 86400000).toISOString();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const b64url = buf => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const desdeB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const aleatorio = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
function iguales(a, b) {   // comparación en tiempo constante
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

const VUELTAS = 100000;
export async function hashClave(clave, sal) {
  const s = sal ? desdeB64(sal) : crypto.getRandomValues(new Uint8Array(16));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: s, iterations: VUELTAS }, k, 256);
  return `pbkdf2$${VUELTAS}$${b64(s)}$${b64(bits)}`;
}
export async function verificarClave(clave, guardado) {
  const p = String(guardado || "").split("$");
  if (p.length !== 4 || p[0] !== "pbkdf2") { await hashClave(clave); return false; }   // mismo tiempo aunque no haya clave
  const nuevo = (await hashClave(clave, p[2])).split("$")[3];
  return iguales(desdeB64(nuevo), desdeB64(p[3]));
}
export function claveValida(clave, celular) {
  const c = String(clave || "");
  if (c.length < 8) return "La contraseña debe tener al menos 8 caracteres.";
  if (c.length > 72) return "La contraseña es demasiado larga.";
  if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(c) || !/\d/.test(c)) return "Usa letras y números en la contraseña.";
  if (celular && c.includes(celular)) return "La contraseña no puede contener tu celular.";
  return "";
}

/* límite de intentos: cuenta eventos recientes de una clave («ip:…», «cel:…») */
export async function limite(env, clave, max, minutos) {
  const desde = new Date(Date.now() - minutos * 60000).toISOString();
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM intentos WHERE clave = ? AND ts > ?").bind(clave, desde).first();
  return (r && r.n) >= max;
}
export async function anotar(env, clave) {
  await env.DB.prepare("INSERT INTO intentos (clave, ts) VALUES (?, ?)").bind(clave, ahora()).run();
}
export async function huellaIp(request) {
  return "ip:" + (await sha256((request.headers.get("CF-Connecting-IP") || "local") + "|joha-cli")).slice(0, 24);
}

/* ---------- sesiones ---------- */
const DIAS_SESION = 7;
export function nombreCookie(request) { return new URL(request.url).protocol === "https:" ? "__Host-joha_s" : "joha_s"; }
export function cookieSesion(request, token, maxAge) {
  const seguro = new URL(request.url).protocol === "https:";
  return `${nombreCookie(request)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${seguro ? "; Secure" : ""}`;
}
export async function crearSesion(env, request, clientaId) {
  const token = aleatorio(32);
  await env.DB.prepare("INSERT INTO sesiones (hash, clienta_id, creado, expira) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), clientaId, ahora(), enDias(DIAS_SESION)).run();
  return cookieSesion(request, token, DIAS_SESION * 86400);
}
export async function sesion(env, request) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + nombreCookie(request).replace(/[_$]/g, "\\$&") + "=([A-Za-z0-9_-]{20,64})"));
  if (!m) return null;
  const s = await env.DB.prepare(`SELECT s.hash, c.* FROM sesiones s JOIN clientas c ON c.id = s.clienta_id
      WHERE s.hash = ? AND s.expira > ? AND c.estado = 'activa'`).bind(await sha256(m[1]), ahora()).first();
  return s || null;
}
export async function cerrarSesion(env, request) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + nombreCookie(request).replace(/[_$]/g, "\\$&") + "=([A-Za-z0-9_-]{20,64})"));
  if (m) await env.DB.prepare("DELETE FROM sesiones WHERE hash = ?").bind(await sha256(m[1])).run();
  return cookieSesion(request, "x", 0);
}

/* ---------- clientas ---------- */
const LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function codigoNuevo(nombre) {
  const base = String(nombre || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "AMIGA";
  const r = Array.from(crypto.getRandomValues(new Uint8Array(3)), b => LETRAS[b % 32]).join("");
  return `JOHA-${base}${r}`;
}
export async function asegurarClienta(env, celular, nombre, ciudad) {
  let c = await env.DB.prepare("SELECT * FROM clientas WHERE celular = ?").bind(celular).first();
  if (c) return c;
  for (let i = 0; i < 4 && !c; i++) {
    try {
      await env.DB.prepare(`INSERT INTO clientas (celular, nombre, ciudad, estado, codigo, creado, actualizado)
        VALUES (?, ?, ?, 'sin_cuenta', ?, ?, ?)`).bind(celular, texto(nombre, 80), texto(ciudad, 60), codigoNuevo(nombre), ahora(), ahora()).run();
    } catch (e) { /* código repetido: se intenta otro */ }
    c = await env.DB.prepare("SELECT * FROM clientas WHERE celular = ?").bind(celular).first();
  }
  return c;
}

/* valor del descuento de un beneficio sobre el total bruto de una compra */
export function valorBeneficio(b, total) {
  total = Math.max(0, Math.round(total || 0));
  if (!total) return 0;
  if (b.tipo === "sellos") {
    const R = REGLAS.sellos, grande = total > R.grande;
    return Math.min(Math.round(total * (grande ? R.pctGrande : R.pct) / 100), grande ? R.topeGrande : R.tope, total);
  }
  if (b.valor > 0) return Math.min(b.valor, total);                 // saldo en pesos
  return Math.min(Math.round(total * (b.pct || 0) / 100), total);    // porcentaje
}
export function describir(b) {
  const R = REGLAS.sellos;
  const que = b.tipo === "sellos" ? `${R.pct} % (máx. $${R.tope.toLocaleString("es-CO")}; si la compra pasa de $${R.grande.toLocaleString("es-CO")}: ${R.pctGrande} %, máx. $${R.topeGrande.toLocaleString("es-CO")})`
    : b.valor > 0 ? `$${b.valor.toLocaleString("es-CO")} de saldo` : `${b.pct} % de descuento`;
  return { titulo: TEXTOS[b.tipo] || "Beneficio", que };
}

/* ---------- sincronizar sellos y referidas con las ventas ----------
   Se llama al abrir «Soy cliente» y al cargar Gestión. Es idempotente y lee todo en pocas consultas. */
export async function sincronizar(env, soloCelular) {
  const t = ahora();
  const [, vq, cq] = await env.DB.batch([
    env.DB.prepare("UPDATE beneficios SET estado = 'vencido' WHERE estado = 'disponible' AND vence < ?").bind(t),
    env.DB.prepare(`SELECT p.id, p.celular, p.nombre, p.ciudad, COALESCE(p.vendido, p.actualizado, p.creado) AS fecha,
        COALESCE(p.descuento, 0) AS descuento,
        COALESCE((SELECT SUM(i.cant * i.precio) FROM pedido_items i WHERE i.pedido_id = p.id), 0) AS bruto,
        COALESCE((SELECT SUM(a.valor) FROM abonos a WHERE a.pedido_id = p.id AND a.tipo = 'cobro'), 0) AS cobrado
      FROM pedidos p WHERE p.estado = 'vendida' ORDER BY fecha, p.id`),
    env.DB.prepare("SELECT celular, nombre, ciudad, codigo_ref, creado FROM pedidos WHERE codigo_ref != '' ORDER BY id")
  ]);
  const ventas = vq.results, conCodigo = cq.results;
  const porCel = new Map();
  const quiero = cel => cel && (!soloCelular || cel === soloCelular);
  for (const v of ventas) { const cel = normCel(v.celular); if (!quiero(cel) || (REGLAS.desde && String(v.fecha) < REGLAS.desde)) continue; if (!porCel.has(cel)) porCel.set(cel, []); porCel.get(cel).push(v); }
  const cels = new Set([...porCel.keys(), ...conCodigo.map(p => normCel(p.celular)).filter(quiero)]);
  if (soloCelular) cels.add(soloCelular);

  // clientas que faltan (compraron o cotizaron con código y aún no tienen ficha)
  const cargarClientas = async () => new Map((await env.DB.prepare("SELECT id, celular, nombre, codigo, referida_por, estado FROM clientas").all()).results.map(c => [c.celular, c]));
  let clientas = await cargarClientas();
  const faltan = [...cels].filter(cel => !clientas.has(cel) && (porCel.has(cel) || conCodigo.some(p => normCel(p.celular) === cel)));
  if (faltan.length) {
    await env.DB.batch(faltan.map(cel => {
      const u = (porCel.get(cel) || []).slice(-1)[0] || conCodigo.find(p => normCel(p.celular) === cel) || {};
      return env.DB.prepare(`INSERT OR IGNORE INTO clientas (celular, nombre, ciudad, estado, codigo, creado, actualizado) VALUES (?, ?, ?, 'sin_cuenta', ?, ?, ?)`)
        .bind(cel, texto(u.nombre, 80), texto(u.ciudad, 60), codigoNuevo(u.nombre), t, t);
    }));
    clientas = await cargarClientas();
  }
  const porCodigo = new Map([...clientas.values()].map(c => [c.codigo, c]));
  // las que llegaron recomendadas al crear su cuenta reciben su bienvenida aunque aún no compren
  clientas.forEach(c => { if (c.referida_por && quiero(c.celular)) cels.add(c.celular); });
  const { results: todosB } = await env.DB.prepare("SELECT id, clienta_id, tipo, estado, origen FROM beneficios WHERE estado != 'anulado'").all();
  const bDe = id => todosB.filter(b => b.clienta_id === id);
  // un beneficio automático es único por (tipo, clienta, origen): p. ej. la 2.ª tarjeta de sellos de cada clienta
  const origenes = new Set(todosB.map(b => b.tipo + "|" + b.clienta_id + "|" + b.origen));

  const ops = [], res = new Map();
  const nuevoB = (clienta, tipo, pct, valor, origen, nota) => {
    const k = tipo + "|" + clienta + "|" + origen;
    if (origenes.has(k)) return;
    origenes.add(k);
    ops.push(env.DB.prepare("INSERT INTO beneficios (clienta_id, tipo, pct, valor, estado, creado, vence, origen, nota) VALUES (?, ?, ?, ?, 'disponible', ?, ?, ?, ?)")
      .bind(clienta, tipo, pct, valor, t, enDias(REGLAS.diasVence), origen, nota || ""));
  };
  for (const cel of cels) {
    const c = clientas.get(cel);
    if (!c) continue;
    const vs = porCel.get(cel) || [];
    const pagadas = vs.filter(v => v.bruto - v.descuento > 0 && v.cobrado >= v.bruto - v.descuento);
    const califican = pagadas.filter(v => v.bruto - v.descuento >= REGLAS.selloMinimo);
    const deben = Math.floor(califican.length / REGLAS.sellosTarjeta);
    const sellosB = bDe(c.id).filter(b => b.tipo === "sellos");
    for (let k = sellosB.length; k < deben; k++) nuevoB(c.id, "sellos", REGLAS.sellos.pct, 0, "tarjeta-" + (k + 1));
    // si se deshizo una venta y ya no alcanza, se anula el premio que no se ha usado
    if (sellosB.length > deben) sellosB.filter(b => b.estado === "disponible").slice(0, sellosB.length - deben)
      .forEach(b => ops.push(env.DB.prepare("UPDATE beneficios SET estado = 'anulado', nota = 'Se deshizo una venta' WHERE id = ?").bind(b.id)));

    // referida por un código en una cotización, si no había comprado antes de esa cotización
    if (!c.referida_por) {
      const ped = conCodigo.find(p => normCel(p.celular) === cel && porCodigo.has(String(p.codigo_ref).toUpperCase()));
      const quien = ped && porCodigo.get(String(ped.codigo_ref).toUpperCase());
      if (quien && quien.id !== c.id && !pagadas.some(v => v.fecha < ped.creado)) {
        ops.push(env.DB.prepare("UPDATE clientas SET referida_por = ?, actualizado = ? WHERE id = ? AND referida_por IS NULL").bind(quien.id, t, c.id));
        c.referida_por = quien.id;
      }
    }
    if (c.referida_por) {
      nuevoB(c.id, "referida", REGLAS.referidaNueva, 0, "referida-" + c.id);
      // quien la recomendó gana cuando la nueva tiene una compra pagada
      if (pagadas.length) nuevoB(c.referida_por, "referidora", REGLAS.referidora, 0, "referida-" + c.id, texto(c.nombre, 40));
    }
    res.set(cel, { clienta: c.id, sellos: califican.length - deben * REGLAS.sellosTarjeta, compras: pagadas.length });
  }
  if (ops.length) await env.DB.batch(ops);
  return res;
}

/* estado completo de una clienta (para «Soy cliente» y para Gestión) */
export async function resumenClienta(env, c, conCompras) {
  const cel = c.celular;
  const sync = (await sincronizar(env, cel)).get(cel) || { sellos: 0, compras: 0 };
  const [bs, refs, ms] = await env.DB.batch([
    env.DB.prepare("SELECT id, tipo, pct, valor, estado, creado, vence, pedido_uso, nota FROM beneficios WHERE clienta_id = ? ORDER BY id DESC").bind(c.id),
    env.DB.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN EXISTS (SELECT 1 FROM beneficios b WHERE b.tipo = 'referidora' AND b.origen = 'referida-' || r.id) THEN 1 ELSE 0 END) AS compraron
      FROM clientas r WHERE r.referida_por = ?`).bind(c.id),
    env.DB.prepare("SELECT id, tipo, usuario, estado, creado, nota FROM menciones WHERE clienta_id = ? ORDER BY id DESC LIMIT 20").bind(c.id)
  ]);
  const out = {
    nombre: String(c.nombre || "").split(/\s+/)[0] || "",
    codigo: c.codigo,
    sellos: sync.sellos, tarjeta: REGLAS.sellosTarjeta, compras: sync.compras,
    beneficios: bs.results.map(b => ({ id: b.id, tipo: b.tipo, estado: b.estado, vence: b.vence, creado: b.creado, ...describir(b) })),
    referidas: { total: (refs.results[0] || {}).total || 0, compraron: (refs.results[0] || {}).compraron || 0 },
    menciones: ms.results.map(m => ({ tipo: m.tipo, usuario: m.usuario, estado: m.estado, creado: m.creado, nota: m.nota })),
    reglas: { selloMinimo: REGLAS.selloMinimo, referidaNueva: REGLAS.referidaNueva, referidora: REGLAS.referidora, historia: REGLAS.historia, post: REGLAS.post, diasVence: REGLAS.diasVence, sellos: REGLAS.sellos }
  };
  if (conCompras) {
    const { results: ped } = await env.DB.prepare(`SELECT p.id, p.celular, COALESCE(p.vendido, p.creado) AS fecha, COALESCE(p.descuento, 0) AS descuento
      FROM pedidos p WHERE p.estado = 'vendida' ORDER BY p.id DESC LIMIT 200`).all();
    const mias = ped.filter(p => normCel(p.celular) === cel).slice(0, 30);
    if (mias.length) {
      const ids = mias.map(p => p.id);
      const { results: it } = await env.DB.prepare(`SELECT pedido_id, nombre, cant, precio FROM pedido_items WHERE pedido_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
      out.historial = mias.map(p => {
        const items = it.filter(i => i.pedido_id === p.id);
        return { fecha: p.fecha, piezas: items.map(i => `${i.cant} × ${i.nombre}`), total: items.reduce((s, i) => s + i.cant * i.precio, 0) - p.descuento };
      });
    } else out.historial = [];
  }
  return out;
}

export { json, ahora, texto, entero, sha256 };
