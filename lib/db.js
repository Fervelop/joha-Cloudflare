/* Base de datos (Cloudflare D1, enlace «DB»): pedidos e inventario.
   Las tablas se crean solas la primera vez que se usan. */
let listo = false;

export const json = (datos, status = 200, extra = {}) =>
  new Response(JSON.stringify(datos), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra }
  });

export function hayDB(env) { return !!(env && env.DB && typeof env.DB.prepare === "function"); }

export async function esquema(env) {
  if (listo) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS pedidos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref TEXT NOT NULL,
      creado TEXT NOT NULL,
      nombre TEXT NOT NULL DEFAULT '',
      celular TEXT NOT NULL DEFAULT '',
      ciudad TEXT NOT NULL DEFAULT '',
      nota TEXT NOT NULL DEFAULT '',
      estado TEXT NOT NULL DEFAULT 'nueva',
      actualizado TEXT,
      origen TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS pedido_items (
      pedido_id INTEGER NOT NULL,
      slug TEXT NOT NULL,
      nombre TEXT NOT NULL,
      cant INTEGER NOT NULL,
      precio INTEGER NOT NULL DEFAULT 0,
      costo INTEGER NOT NULL DEFAULT 0
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_items_pedido ON pedido_items (pedido_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS inventario (
      slug TEXT PRIMARY KEY,
      stock INTEGER NOT NULL DEFAULT 0,
      minimo INTEGER NOT NULL DEFAULT 0,
      costo INTEGER NOT NULL DEFAULT 0,
      precio INTEGER NOT NULL DEFAULT 0,
      actualizado TEXT,
      precio_antes INTEGER
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS movimientos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL,
      tipo TEXT NOT NULL,
      cant INTEGER NOT NULL,
      valor INTEGER NOT NULL DEFAULT 0,
      fecha TEXT NOT NULL,
      nota TEXT NOT NULL DEFAULT '',
      pedido_id INTEGER,
      autor TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_mov_slug ON movimientos (slug, fecha)`),
    // «Avísame cuando vuelva»: interés en piezas agotadas (sin datos personales)
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS avisos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL,
      creado TEXT NOT NULL,
      origen TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_avisos_slug ON avisos (slug, creado)`)
  ]);
  // «precio antes» (para mostrar descuento) en bases creadas antes de existir la columna.
  // NULL = automático con el % de Ajustes · 0 = sin descuento · número = precio antes fijo
  try { await env.DB.prepare("ALTER TABLE inventario ADD COLUMN precio_antes INTEGER").run(); } catch (e) { /* ya existe */ }
  // Ventas: abonos de la clienta («cobro») y dinero que el vendedor entrega a la tienda («entrega»)
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS abonos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      valor INTEGER NOT NULL,
      fecha TEXT NOT NULL,
      nota TEXT NOT NULL DEFAULT '',
      autor TEXT NOT NULL DEFAULT ''
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_abonos_pedido ON abonos (pedido_id)`)
  ]);
  try { await env.DB.prepare("ALTER TABLE pedidos ADD COLUMN vendido TEXT").run(); } catch (e) { /* ya existe */ }
  let nueva = false;
  try { await env.DB.prepare("ALTER TABLE pedidos ADD COLUMN vendedor TEXT NOT NULL DEFAULT ''").run(); nueva = true; } catch (e) { /* ya existe */ }
  if (nueva) {
    // ventas anteriores a este apartado: vendedor JOHA, pagadas por completo (se corrigen en Ventas si alguna no fue así)
    await env.DB.batch([
      env.DB.prepare("UPDATE pedidos SET vendedor = 'JOHA', vendido = COALESCE(actualizado, creado) WHERE estado = 'vendida'"),
      env.DB.prepare(`INSERT INTO abonos (pedido_id, tipo, valor, fecha, nota, autor)
        SELECT p.id, 'cobro', COALESCE((SELECT SUM(i.cant * i.precio) FROM pedido_items i WHERE i.pedido_id = p.id), 0), COALESCE(p.actualizado, p.creado), 'Venta anterior: marcada como pagada', 'sistema'
        FROM pedidos p WHERE p.estado = 'vendida' AND COALESCE((SELECT SUM(i.cant * i.precio) FROM pedido_items i WHERE i.pedido_id = p.id), 0) > 0`)
    ]);
  }
  // entrega de cada pieza a la clienta: pendiente → lista → enviado (transportadora y guía) → entregado
  let conEntrega = false;
  try { await env.DB.prepare("ALTER TABLE pedido_items ADD COLUMN entrega TEXT NOT NULL DEFAULT 'pendiente'").run(); conEntrega = true; } catch (e) { /* ya existe */ }
  for (const col of ["entrega_fecha", "entrega_por", "entrega_nota", "transportadora", "guia"]) {
    try { await env.DB.prepare(`ALTER TABLE pedido_items ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`).run(); } catch (e) { /* ya existe */ }
  }
  if (conEntrega) {
    // ventas anteriores: las ya pagadas por completo quedan entregadas; las que tienen saldo, pendientes
    await env.DB.prepare(`UPDATE pedido_items SET entrega = 'entregado',
        entrega_fecha = COALESCE((SELECT COALESCE(p.vendido, p.actualizado, p.creado) FROM pedidos p WHERE p.id = pedido_items.pedido_id), ''),
        entrega_por = COALESCE((SELECT p.vendedor FROM pedidos p WHERE p.id = pedido_items.pedido_id), ''),
        entrega_nota = 'Venta anterior: pagada, se marcó como entregada'
      WHERE pedido_id IN (
        SELECT p.id FROM pedidos p WHERE p.estado = 'vendida'
          AND COALESCE((SELECT SUM(a.valor) FROM abonos a WHERE a.pedido_id = p.id AND a.tipo = 'cobro'), 0)
            >= COALESCE((SELECT SUM(i.cant * i.precio) FROM pedido_items i WHERE i.pedido_id = p.id), 0))`).run();
  }
  // programa de beneficios («Soy cliente»): ver lib/fidelidad.js
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS clientas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      celular TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL DEFAULT '',
      ciudad TEXT NOT NULL DEFAULT '',
      instagram TEXT NOT NULL DEFAULT '',
      clave TEXT NOT NULL DEFAULT '',
      estado TEXT NOT NULL DEFAULT 'sin_cuenta',
      codigo TEXT NOT NULL UNIQUE,
      referida_por INTEGER,
      acepta TEXT NOT NULL DEFAULT '',
      creado TEXT NOT NULL,
      actualizado TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS sesiones (hash TEXT PRIMARY KEY, clienta_id INTEGER NOT NULL, creado TEXT NOT NULL, expira TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS enlaces (hash TEXT PRIMARY KEY, clienta_id INTEGER NOT NULL, tipo TEXT NOT NULL, creado TEXT NOT NULL, expira TEXT NOT NULL, usado TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS intentos (clave TEXT NOT NULL, ts TEXT NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_intentos ON intentos (clave, ts)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS beneficios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clienta_id INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      pct INTEGER NOT NULL DEFAULT 0,
      valor INTEGER NOT NULL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'disponible',
      creado TEXT NOT NULL,
      vence TEXT NOT NULL,
      origen TEXT NOT NULL DEFAULT '',
      pedido_uso INTEGER,
      usado TEXT NOT NULL DEFAULT '',
      nota TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_beneficios_clienta ON beneficios (clienta_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS menciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clienta_id INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      usuario TEXT NOT NULL DEFAULT '',
      enlace TEXT NOT NULL DEFAULT '',
      captura TEXT NOT NULL DEFAULT '',
      estado TEXT NOT NULL DEFAULT 'revisar',
      creado TEXT NOT NULL,
      revisado TEXT NOT NULL DEFAULT '',
      nota TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS solicitudes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clienta_id INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      creado TEXT NOT NULL,
      atendido TEXT NOT NULL DEFAULT '')`)
  ]);
  for (const sql of [
    "ALTER TABLE pedidos ADD COLUMN descuento INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE pedidos ADD COLUMN beneficio_id INTEGER",
    "ALTER TABLE pedidos ADD COLUMN beneficio_pedido INTEGER",
    "ALTER TABLE pedidos ADD COLUMN codigo_ref TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE clientas ADD COLUMN apellidos TEXT NOT NULL DEFAULT ''"
  ]) { try { await env.DB.prepare(sql).run(); } catch (e) { /* ya existe */ } }
  // ERP: equipo, registro de cambios, gastos, caja, compras a proveedores y pagos a personas
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS usuarios (login TEXT PRIMARY KEY, nombre TEXT NOT NULL DEFAULT '', rol TEXT NOT NULL DEFAULT 'lectura',
      vendedor TEXT NOT NULL DEFAULT '', activo INTEGER NOT NULL DEFAULT 1, creado TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, usuario TEXT NOT NULL, accion TEXT NOT NULL, detalle TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS gastos (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, categoria TEXT NOT NULL, descripcion TEXT NOT NULL DEFAULT '',
      valor INTEGER NOT NULL, medio TEXT NOT NULL DEFAULT '', autor TEXT NOT NULL DEFAULT '', creado TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS caja_movs (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, tipo TEXT NOT NULL, medio TEXT NOT NULL,
      destino TEXT NOT NULL DEFAULT '', valor INTEGER NOT NULL, nota TEXT NOT NULL DEFAULT '', autor TEXT NOT NULL DEFAULT '', creado TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS compras (id INTEGER PRIMARY KEY AUTOINCREMENT, proveedor TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', fecha TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pedido', envio INTEGER NOT NULL DEFAULT 0, impuestos INTEGER NOT NULL DEFAULT 0, otros INTEGER NOT NULL DEFAULT 0,
      pagado INTEGER NOT NULL DEFAULT 0, medio TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '', recibido TEXT NOT NULL DEFAULT '',
      autor TEXT NOT NULL DEFAULT '', creado TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS compra_items (id INTEGER PRIMARY KEY AUTOINCREMENT, compra_id INTEGER NOT NULL, slug TEXT NOT NULL, nombre TEXT NOT NULL DEFAULT '',
      cant INTEGER NOT NULL, costo INTEGER NOT NULL DEFAULT 0, costo_final INTEGER NOT NULL DEFAULT 0)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_compra_items ON compra_items (compra_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS pagos_personas (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, persona TEXT NOT NULL, valor INTEGER NOT NULL,
      medio TEXT NOT NULL DEFAULT '', concepto TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '', autor TEXT NOT NULL DEFAULT '', creado TEXT NOT NULL)`)
  ]);
  try { await env.DB.prepare("ALTER TABLE abonos ADD COLUMN medio TEXT NOT NULL DEFAULT ''").run(); } catch (e) { /* ya existe */ }
  // limpieza: intentos y sesiones viejas
  try {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM intentos WHERE ts < ?").bind(new Date(Date.now() - 2 * 86400000).toISOString()),
      env.DB.prepare("DELETE FROM sesiones WHERE expira < ?").bind(new Date().toISOString())
    ]);
  } catch (e) {}
  listo = true;
}

export const ahora = () => new Date().toISOString();
export const texto = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
// id de un registro: entero positivo exacto, o null (vacío o null NO se convierten en 1)
export const idValido = v => { if (v === null || v === undefined || v === "" || typeof v === "boolean") return null; const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 1e12 ? n : null; };
export const entero = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null; };

export async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

/* Catálogo publicado (para validar que las piezas de un pedido existen). */
export async function catalogo(request, env) {
  try {
    const u = new URL("/data/productos.json", request.url);
    const r = env.ASSETS ? await env.ASSETS.fetch(new Request(u)) : await fetch(u);
    const d = await r.json();
    return new Map((d.productos || []).map(p => [p.id, p]));
  } catch (e) { return new Map(); }
}

/* Ajustes publicados (data/ajustes.json). */
export async function ajustesPublicados(request, env) {
  try {
    const u = new URL("/data/ajustes.json", request.url);
    const r = env.ASSETS ? await env.ASSETS.fetch(new Request(u)) : await fetch(u);
    return (await r.json()) || {};
  } catch (e) { return {}; }
}

/* Piezas retiradas automáticamente: llevan más de «dias» sin existencias en el inventario.
   La fecha es la del último movimiento de la pieza (la venta o el conteo que la dejó en 0).
   Si se registra una compra, la pieza vuelve sola. dias = 0 desactiva el retiro automático. */
export function diasRetiro(a) {
  const n = Number(a && a.dias_retirar);
  return Number.isFinite(n) && n >= 0 && n <= 365 ? Math.round(n) : 30;
}
export async function retiradas(env, dias) {
  if (!dias) return [];
  const limite = new Date(Date.now() - dias * 86400000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT i.slug, COALESCE((SELECT MAX(m.fecha) FROM movimientos m WHERE m.slug = i.slug), i.actualizado, '') AS desde
       FROM inventario i WHERE i.stock <= 0`).all();
  return results.filter(r => r.desde && r.desde < limite).map(r => r.slug);
}
