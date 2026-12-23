/* Gestión privada: pedidos, inventario y movimientos.
   Todas las rutas exigen un token de GitHub con permiso de escritura en el repositorio. */
import { json, hayDB, esquema, ahora, texto, entero, ajustesPublicados, diasRetiro, retiradas, catalogo, idValido } from "./db.js";
import { verificar } from "./auth.js";
import { fidDatos, fidAccion, recalcular, usarBeneficio } from "./fidelidad-admin.js";
import { rolDe, permitido, anotarCambio, erpDatos, erpAccion } from "./erp.js";
import { importar } from "./importar.js";
import { normCel, asegurarClienta } from "./fidelidad.js";

const ESTADOS = ["nueva", "vendida", "cancelada"];

export async function manejar({ request, env }, ruta) {
  const url = new URL(request.url);
  const origen = request.headers.get("Origin");
  if (origen && origen !== url.origin) return json({ error: "Origen no permitido." }, 403);

  const usuario = await verificar(request, env);
  if (!usuario) return json({ error: "Sesión no válida. Inicia sesión en el panel." }, 401);
  if (!hayDB(env)) return json({ error: "Falta conectar la base de datos (enlace «DB») en Cloudflare." }, 503);
  await esquema(env);

  // equipo y permisos (Gestión → Equipo)
  const yo = await rolDe(env, usuario);
  if (!yo) return json({ error: `Tu usuario de GitHub (${usuario}) no está en el equipo de JOHA. Pide acceso a un administrador.`, sinAcceso: true }, 403);
  try {
    if (request.method === "GET") {
      if (!permitido(yo, "GET", ruta)) return json({ error: "Tu rol no permite ver esto." }, 403);
      if (ruta === "datos") return datos(env, usuario, request, yo);
      if (ruta === "fidelidad") return fidDatos(env, request);
      if (ruta === "erp") return erpDatos(env, yo);
      if (ruta === "firma") return json({ firma: await firma(env) });
      return json({ error: "Método no permitido." }, 405);
    }
    if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
    let c;
    try { c = JSON.parse((await request.text()).slice(0, ruta === "importar" ? 800000 : 60000)); } catch (e) { return json({ error: "Formato no válido." }, 400); }
    if (!c || typeof c !== "object") return json({ error: "Formato no válido." }, 400);
    if (!permitido(yo, "POST", ruta, c.accion)) return json({ error: `Tu rol (${yo.rol}) no permite hacer esto. Pídeselo a un administrador.` }, 403);
    // un vendedor solo trabaja sus propias ventas y queda como vendedor de lo que registra
    if (yo.rol === "vendedor") {
      if (!yo.vendedor) return json({ error: "Tu usuario no tiene un vendedor asignado. Pídeselo a un administrador." }, 403);
      c.vendedor = yo.vendedor;
      if ((ruta === "venta" && c.accion !== "nueva") || ruta === "pedido") {
        const p = await env.DB.prepare("SELECT estado, vendedor FROM pedidos WHERE id = ?").bind(idValido(c.id)).first();
        if (!p || (ruta === "venta" || p.estado === "vendida") && p.vendedor !== yo.vendedor) return json({ error: "Solo puedes cambiar tus propias ventas." }, 403);
      }
    }
    let r;
    if (ruta === "pedido") r = await cambiarPedido(env, c, usuario);
    else if (ruta === "pedido-borrar") r = await borrarPedido(env, c);
    else if (ruta === "movimiento") r = await movimiento(env, c, usuario);
    else if (ruta === "pieza") r = await pieza(env, c);
    else if (ruta === "venta") r = await venta(env, c, usuario, request);
    else if (ruta === "fidelidad") r = await fidAccion(env, c, usuario, request);
    else if (ruta === "erp") r = await erpAccion(env, c, yo);
    else if (ruta === "importar") r = await importar(env, c, yo);
    else return json({ error: "Ruta desconocida." }, 404);
    if (r.ok && !["captura"].includes(c.accion)) {
      // la importación se resume (cuántos cambios por hoja) para no llenar el registro
      const resumen = ruta === "importar" ? { accion: "Excel", filas: Object.fromEntries(Object.entries(c.cambios || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])) } : c;
      await anotarCambio(env, yo, ruta, resumen);
    }
    return r;
  } catch (e) {
    return json({ error: "No se pudo completar la operación." }, 500);
  }
}

/* «firma» de cambios: el panel la pide cada minuto (consulta mínima: solo el último id de cada tabla)
   y vuelve a cargar todo únicamente si cambió. Cada cambio del panel queda en «auditoria»; lo que llega
   desde la página (pedidos, cuentas, solicitudes, menciones) tiene su propia tabla. */
async function firma(env) {
  const t = ["auditoria", "pedidos", "clientas", "solicitudes", "menciones", "beneficios"];
  const r = await env.DB.batch(t.map(x => env.DB.prepare(`SELECT MAX(id) AS m FROM ${x}`)));
  return t.map((x, i) => x[0] + ((r[i].results[0] || {}).m || 0)).join(".");
}

async function datos(env, usuario, request, yo) {
  const hace30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const hace60 = new Date(Date.now() - 60 * 86400000).toISOString();
  const [ped, items, inv, mov, tot, av, abo] = await env.DB.batch([
    env.DB.prepare("SELECT id, ref, creado, nombre, celular, ciudad, nota, estado, actualizado, origen, vendedor, vendido, COALESCE(descuento, 0) AS descuento, beneficio_id, beneficio_pedido, codigo_ref FROM pedidos ORDER BY id DESC LIMIT 1000"),
    env.DB.prepare("SELECT rowid AS iid, pedido_id, slug, nombre, cant, precio, costo, entrega, entrega_fecha, entrega_por, entrega_nota, transportadora, guia FROM pedido_items WHERE pedido_id IN (SELECT id FROM pedidos ORDER BY id DESC LIMIT 1000)"),
    env.DB.prepare("SELECT slug, stock, minimo, costo, precio, precio_antes, actualizado FROM inventario"),
    env.DB.prepare("SELECT id, slug, tipo, cant, valor, fecha, nota, pedido_id, autor FROM movimientos ORDER BY id DESC LIMIT 600"),
    env.DB.prepare(`SELECT slug,
        SUM(CASE WHEN tipo = 'compra' THEN cant ELSE 0 END) AS compradas,
        SUM(CASE WHEN tipo = 'venta' THEN cant WHEN tipo = 'devolucion' THEN -cant ELSE 0 END) AS vendidas,
        SUM(CASE WHEN fecha > ?1 AND tipo = 'venta' THEN cant WHEN fecha > ?1 AND tipo = 'devolucion' THEN -cant ELSE 0 END) AS vendidas30,
        SUM(CASE WHEN fecha > ?1 AND tipo = 'venta' THEN cant * valor WHEN fecha > ?1 AND tipo = 'devolucion' THEN -cant * valor ELSE 0 END) AS ingresos30
      FROM movimientos GROUP BY slug`).bind(hace30),
    env.DB.prepare("SELECT slug, COUNT(*) AS n, MAX(creado) AS ultimo FROM avisos WHERE creado > ? GROUP BY slug").bind(hace60),
    env.DB.prepare("SELECT id, pedido_id, tipo, valor, fecha, nota, autor, medio FROM abonos WHERE pedido_id IN (SELECT id FROM pedidos ORDER BY id DESC LIMIT 1000) ORDER BY id")
  ]);
  const dias = diasRetiro(await ajustesPublicados(request, env));
  const ret = await retiradas(env, dias);
  const porPedido = new Map();
  items.results.forEach(i => { if (!porPedido.has(i.pedido_id)) porPedido.set(i.pedido_id, []); porPedido.get(i.pedido_id).push(i); });
  const abonos = new Map();
  abo.results.forEach(a => { if (!abonos.has(a.pedido_id)) abonos.set(a.pedido_id, []); abonos.get(a.pedido_id).push(a); });
  let pedidos = ped.results.map(p => ({ ...p, items: porPedido.get(p.id) || [], abonos: abonos.get(p.id) || [] }));
  let inventario = inv.results, movimientos = mov.results;
  // vendedor: ve las cotizaciones nuevas y sus propias ventas, sin costos
  if (yo && yo.rol === "vendedor") {
    pedidos = pedidos.filter(p => p.estado !== "vendida" || p.vendedor === yo.vendedor)
      .map(p => ({ ...p, items: p.items.map(i => ({ ...i, costo: 0 })) }));
    inventario = inventario.map(i => ({ ...i, costo: 0 }));
    movimientos = [];
  }
  return json({
    usuario, yo, firma: await firma(env),
    repo: env.GITHUB_REPO || "Fervelop/joha-Cloudflare",
    pedidos,
    inventario,
    movimientos,
    totales: tot.results,
    dias_retiro: dias,
    retiradas: ret,
    avisos: av.results
  });
}

async function cambiarPedido(env, c, usuario) {
  const id = idValido(c.id), estado = String(c.estado || "");
  if (id === null || !ESTADOS.includes(estado)) return json({ error: "Datos no válidos." }, 400);
  const p = await env.DB.prepare("SELECT id, estado FROM pedidos WHERE id = ?").bind(id).first();
  if (!p) return json({ error: "El pedido no existe." }, 404);
  if (p.estado === estado) return json({ ok: true });
  const { results: items } = await env.DB.prepare("SELECT slug, cant FROM pedido_items WHERE pedido_id = ?").bind(id).all();
  const { results: inv } = await env.DB.prepare("SELECT slug, precio, costo FROM inventario").all();
  const info = new Map(inv.map(r => [r.slug, r]));
  const t = ahora(), ops = [];

  if (estado === "vendida") {
    // la venta descuenta existencias (solo de piezas que están en el inventario) y fija precio y costo del momento
    for (const i of items) {
      const r = info.get(i.slug);
      ops.push(env.DB.prepare("INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, pedido_id, autor) VALUES (?, 'venta', ?, ?, ?, '', ?, ?)")
        .bind(i.slug, i.cant, r ? r.precio : 0, t, id, usuario));
      if (r) {
        ops.push(env.DB.prepare("UPDATE inventario SET stock = MAX(0, stock - ?), actualizado = ? WHERE slug = ?").bind(i.cant, t, i.slug));
        ops.push(env.DB.prepare("UPDATE pedido_items SET precio = ?, costo = ? WHERE pedido_id = ? AND slug = ?").bind(r.precio, r.costo, id, i.slug));
      }
    }
  } else if (p.estado === "vendida") {
    // deshacer una venta devuelve las existencias
    for (const i of items) {
      const r = info.get(i.slug);
      ops.push(env.DB.prepare(`INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, pedido_id, autor)
          VALUES (?1, 'devolucion', ?2, COALESCE((SELECT precio FROM pedido_items WHERE pedido_id = ?3 AND slug = ?1 LIMIT 1), 0), ?4, 'Venta deshecha', ?3, ?5)`)
        .bind(i.slug, i.cant, id, t, usuario));
      if (r) ops.push(env.DB.prepare("UPDATE inventario SET stock = stock + ?, actualizado = ? WHERE slug = ?").bind(i.cant, t, i.slug));
    }
  }
  ops.push(env.DB.prepare("UPDATE pedidos SET estado = ?, actualizado = ? WHERE id = ?").bind(estado, t, id));
  if (estado === "vendida") {
    const vendedor = texto(c.vendedor, 30);
    ops.push(env.DB.prepare("UPDATE pedidos SET vendido = ?, vendedor = CASE WHEN ? <> '' THEN ? ELSE vendedor END WHERE id = ?").bind(t, vendedor, vendedor, id));
  }
  await env.DB.batch(ops);
  let aviso = "";
  if (estado === "vendida") {
    // si la clienta eligió un beneficio en su cotización, se aplica al confirmar la venta
    const b = await env.DB.prepare("SELECT beneficio_pedido, beneficio_id FROM pedidos WHERE id = ?").bind(id).first();
    if (b && b.beneficio_pedido && !b.beneficio_id) { const r = await usarBeneficio(env, id, b.beneficio_pedido); if (r.error) aviso = "El beneficio pedido en la cotización no se aplicó: " + r.error; }
    else await recalcular(env, id);   // los precios del momento cambian el descuento
  }
  return json({ ok: true, aviso });
}

async function borrarPedido(env, c) {
  const id = idValido(c.id);
  if (id === null) return json({ error: "Datos no válidos." }, 400);
  const p = await env.DB.prepare("SELECT estado FROM pedidos WHERE id = ?").bind(id).first();
  if (!p) return json({ ok: true });
  if (p.estado === "vendida") return json({ error: "Primero deshaz la venta para devolver las existencias." }, 409);
  await env.DB.batch([
    // si la venta usaba un beneficio, vuelve a quedar disponible
    env.DB.prepare("UPDATE beneficios SET estado = 'disponible', pedido_uso = NULL, usado = '' WHERE pedido_uso = ? AND estado = 'usado'").bind(id),
    env.DB.prepare("DELETE FROM abonos WHERE pedido_id = ?").bind(id),
    env.DB.prepare("DELETE FROM pedido_items WHERE pedido_id = ?").bind(id),
    env.DB.prepare("DELETE FROM pedidos WHERE id = ?").bind(id)
  ]);
  return json({ ok: true });
}

/* compra: suma existencias · ajuste: fija las existencias a un número contado */
async function movimiento(env, c, usuario) {
  const slug = texto(c.slug, 120), tipo = String(c.tipo || "");
  const cant = entero(c.cant, tipo === "ajuste" ? 0 : 1, 100000);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || !["compra", "ajuste"].includes(tipo) || cant === null) return json({ error: "Datos no válidos." }, 400);
  const costo = c.costo === "" || c.costo == null ? null : entero(c.costo, 0, 1e9);
  const nota = texto(c.nota, 140), t = ahora();
  const act = await env.DB.prepare("SELECT stock, costo FROM inventario WHERE slug = ?").bind(slug).first();
  const ops = [];
  if (!act) ops.push(env.DB.prepare("INSERT INTO inventario (slug, stock, minimo, costo, precio, actualizado) VALUES (?, 0, 0, 0, 0, ?)").bind(slug, t));
  if (tipo === "compra") {
    // costo promedio ponderado: lo que había a su costo + lo nuevo a su costo (si la pieza no tenía costo, queda el nuevo)
    const prev = act ? Math.max(0, act.stock) : 0, cPrev = act ? act.costo : 0;
    const nuevo = costo == null ? null : (prev > 0 && cPrev > 0 ? Math.round((prev * cPrev + cant * costo) / (prev + cant)) : costo);
    ops.push(env.DB.prepare("UPDATE inventario SET stock = stock + ?, costo = COALESCE(?, costo), actualizado = ? WHERE slug = ?").bind(cant, nuevo, t, slug));
    ops.push(env.DB.prepare("INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, autor) VALUES (?, 'compra', ?, ?, ?, ?, ?)")
      .bind(slug, cant, costo != null ? costo : (act ? act.costo : 0), t, nota, usuario));
  } else {
    const delta = cant - (act ? act.stock : 0);
    ops.push(env.DB.prepare("UPDATE inventario SET stock = ?, actualizado = ? WHERE slug = ?").bind(cant, t, slug));
    ops.push(env.DB.prepare("INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, autor) VALUES (?, 'ajuste', ?, 0, ?, ?, ?)")
      .bind(slug, delta, t, nota || "Conteo de existencias", usuario));
  }
  // al empezar a controlar una pieza se pueden fijar de una vez precio y mínimo
  const precio = c.precio === "" || c.precio == null ? null : entero(c.precio, 0, 1e9);
  const minimo = c.minimo === "" || c.minimo == null ? null : entero(c.minimo, 0, 100000);
  if (precio !== null || minimo !== null || (tipo === "ajuste" && costo !== null))
    ops.push(env.DB.prepare("UPDATE inventario SET precio = COALESCE(?, precio), minimo = COALESCE(?, minimo), costo = COALESCE(?, costo) WHERE slug = ?")
      .bind(precio, minimo, tipo === "ajuste" ? costo : null, slug));
  await env.DB.batch(ops);
  return json({ ok: true });
}

/* datos de una pieza: mínimo, costo y precio · o sacarla del control de inventario */
async function pieza(env, c) {
  const slug = texto(c.slug, 120);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return json({ error: "Datos no válidos." }, 400);
  if (c.quitar === true) {
    await env.DB.prepare("DELETE FROM inventario WHERE slug = ?").bind(slug).run();
    return json({ ok: true });
  }
  const minimo = entero(c.minimo, 0, 100000), costo = entero(c.costo, 0, 1e9), precio = entero(c.precio, 0, 1e9);
  if (minimo === null || costo === null || precio === null) return json({ error: "Datos no válidos." }, 400);
  // precio antes: vacío = automático (% de Ajustes) · 0 = sin descuento · número = fijo
  let antes = null;
  if (c.precio_antes !== "" && c.precio_antes != null) {
    antes = entero(c.precio_antes, 0, 1e9);
    if (antes === null) return json({ error: "El precio antes no es válido." }, 400);
    if (antes > 0 && antes <= precio) return json({ error: "El precio antes debe ser mayor que el precio de venta." }, 400);
  }
  const t = ahora();
  // solo para piezas que ya están en el inventario (se agregan registrando existencias)
  const r = await env.DB.prepare("UPDATE inventario SET minimo = ?, costo = ?, precio = ?, precio_antes = ?, actualizado = ? WHERE slug = ?").bind(minimo, costo, precio, antes, t, slug).run();
  if (!r.meta.changes) return json({ error: "Esa pieza aún no está en el inventario." }, 404);
  return json({ ok: true });
}

/* ---------- Ventas ----------
   nueva: registra una venta hecha fuera de la página (descuenta existencias como un pedido vendido)
   vendedor: cambia quién vendió · precio: valor vendido de una pieza · abono / abono-borrar: pagos de la
   clienta («cobro») o dinero que el vendedor entrega a la tienda («entrega») */
const ESTADOS_ENTREGA = ["pendiente", "lista", "enviado", "entregado"];
async function venta(env, c, usuario, request) {
  const accion = String(c.accion || ""), t = ahora();
  if (accion === "nueva") {
    const vendedor = texto(c.vendedor, 30);
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(c.fecha || "")) ? String(c.fecha) + "T12:00:00.000Z" : t;
    const lista = Array.isArray(c.items) ? c.items.slice(0, 40) : [];
    const items = [];
    for (const i of lista) {
      const slug = texto(i && i.slug, 120), cant = entero(i && i.cant, 1, 1000), precio = entero(i && i.precio, 0, 1e9);
      if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || cant === null || precio === null) return json({ error: "Revisa las piezas de la venta." }, 400);
      items.push({ slug, cant, precio, nombre: texto(i.nombre, 80) });
    }
    if (!items.length || !vendedor) return json({ error: "Falta el vendedor o las piezas." }, 400);
    const [cat, { results: inv }] = await Promise.all([catalogo(request, env), env.DB.prepare("SELECT slug, costo FROM inventario").all()]);
    const costo = new Map(inv.map(r => [r.slug, r.costo]));
    const ref = "JH-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
    const p = await env.DB.prepare(`INSERT INTO pedidos (ref, creado, nombre, celular, ciudad, nota, estado, actualizado, origen, vendedor, vendido)
        VALUES (?, ?, ?, ?, ?, ?, 'vendida', ?, 'manual', ?, ?) RETURNING id`)
      .bind(ref, fecha, texto(c.nombre, 80) || "Venta directa", texto(c.celular, 20).replace(/[^\d+ ]/g, ""), texto(c.ciudad, 60), texto(c.nota, 300), t, vendedor, fecha).first();
    const id = p.id, ops = [];
    for (const i of items) {
      const nombre = (cat.get(i.slug) && cat.get(i.slug).nombre) || i.nombre || i.slug;
      const co = costo.has(i.slug) ? costo.get(i.slug) : 0;
      ops.push(env.DB.prepare("INSERT INTO pedido_items (pedido_id, slug, nombre, cant, precio, costo) VALUES (?, ?, ?, ?, ?, ?)").bind(id, i.slug, nombre, i.cant, i.precio, co));
      ops.push(env.DB.prepare("INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, pedido_id, autor) VALUES (?, 'venta', ?, ?, ?, 'Venta directa', ?, ?)").bind(i.slug, i.cant, i.precio, t, id, usuario));
      if (costo.has(i.slug)) ops.push(env.DB.prepare("UPDATE inventario SET stock = MAX(0, stock - ?), actualizado = ? WHERE slug = ?").bind(i.cant, t, i.slug));
    }
    const cobro = entero(c.cobro, 0, 1e10);
    if (cobro) ops.push(env.DB.prepare("INSERT INTO abonos (pedido_id, tipo, valor, fecha, nota, autor, medio) VALUES (?, 'cobro', ?, ?, 'Pago al registrar la venta', ?, ?)").bind(id, cobro, t, usuario, texto(c.medio, 40)));
    // estado de entrega de las piezas al registrar la venta (por defecto, pendiente)
    const est = ESTADOS_ENTREGA.includes(c.estadoEntrega) ? c.estadoEntrega : "pendiente";
    if (est !== "pendiente") ops.push(env.DB.prepare("UPDATE pedido_items SET entrega = ?, entrega_fecha = ?, entrega_por = ? WHERE pedido_id = ?").bind(est, t, vendedor, id));
    const entrega = entero(c.entrega, 0, 1e10);
    if (entrega) ops.push(env.DB.prepare("INSERT INTO abonos (pedido_id, tipo, valor, fecha, nota, autor) VALUES (?, 'entrega', ?, ?, 'Entregado al registrar la venta', ?)").bind(id, entrega, t, usuario));
    await env.DB.batch(ops);
    // beneficio de la clienta (uno por compra): queda como descuento de la venta
    const bid = idValido(c.beneficio);
    let aviso = "";
    if (bid) { const r = await usarBeneficio(env, id, bid); if (r.error) aviso = r.error; }
    // cliente nuevo: queda en Clientes (sin cuenta) desde ya, para encontrarlo en la próxima venta
    const cel = normCel(c.celular);
    if (/^3\d{9}$/.test(cel) && texto(c.nombre, 80)) { try { await asegurarClienta(env, cel, texto(c.nombre, 80), texto(c.ciudad, 60)); } catch (e) { /* no impide la venta */ } }
    return json({ ok: true, id, ref, aviso });
  }
  const id = idValido(c.id);
  if (id === null) return json({ error: "Datos no válidos." }, 400);
  const p = await env.DB.prepare("SELECT id, estado FROM pedidos WHERE id = ?").bind(id).first();
  if (!p || p.estado !== "vendida") return json({ error: "Esa venta no existe." }, 404);
  if (accion === "vendedor") {
    const vendedor = texto(c.vendedor, 30);
    if (!vendedor) return json({ error: "Elige el vendedor." }, 400);
    await env.DB.prepare("UPDATE pedidos SET vendedor = ?, actualizado = ? WHERE id = ?").bind(vendedor, t, id).run();
    return json({ ok: true });
  }
  if (accion === "precio") {
    const slug = texto(c.slug, 120), precio = entero(c.precio, 0, 1e9);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || precio === null) return json({ error: "Datos no válidos." }, 400);
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE pedido_items SET precio = ? WHERE pedido_id = ? AND slug = ?").bind(precio, id, slug),
      // el movimiento de la venta guarda el mismo valor (ingresos de los últimos 30 días)
      env.DB.prepare("UPDATE movimientos SET valor = ? WHERE pedido_id = ? AND slug = ? AND tipo = 'venta'").bind(precio, id, slug),
      env.DB.prepare("UPDATE pedidos SET actualizado = ? WHERE id = ?").bind(t, id)
    ]);
    if (!r[0].meta.changes) return json({ error: "Esa pieza no está en la venta." }, 404);
    await recalcular(env, id);
    return json({ ok: true });
  }
  if (accion === "abono") {
    const tipo = String(c.tipo || ""), valor = entero(c.valor, 1, 1e10);
    if (!["cobro", "entrega"].includes(tipo) || valor === null) return json({ error: "Escribe un valor válido." }, 400);
    await env.DB.prepare("INSERT INTO abonos (pedido_id, tipo, valor, fecha, nota, autor, medio) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, tipo, valor, t, texto(c.nota, 140), usuario, texto(c.medio, 40)).run();
    return json({ ok: true });
  }
  if (accion === "entrega-pieza") {
    // una o varias piezas de la venta (iid = rowid de pedido_items) pasan al mismo estado
    const iids = (Array.isArray(c.items) ? c.items : []).map(v => idValido(v)).filter(v => v !== null).slice(0, 60);
    const estado = String(c.estado || "");
    if (!iids.length || !ESTADOS_ENTREGA.includes(estado)) return json({ error: "Datos no válidos." }, 400);
    const transportadora = estado === "enviado" ? texto(c.transportadora, 40) : "", guia = estado === "enviado" ? texto(c.guia, 40) : "";
    if (estado === "enviado" && !transportadora) return json({ error: "Escribe la transportadora." }, 400);
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(c.fecha || "")) ? String(c.fecha) + "T12:00:00.000Z" : t;
    const marca = estado === "pendiente" ? "" : fecha;
    const r = await env.DB.batch([
      ...iids.map(iid => env.DB.prepare(`UPDATE pedido_items SET entrega = ?, entrega_fecha = ?, entrega_por = ?, entrega_nota = ?,
          transportadora = CASE WHEN ?5 = 'enviado' THEN ?6 WHEN ?5 = 'entregado' THEN transportadora ELSE '' END,
          guia = CASE WHEN ?5 = 'enviado' THEN ?7 WHEN ?5 = 'entregado' THEN guia ELSE '' END
        WHERE rowid = ?8 AND pedido_id = ?9`).bind(estado, marca, estado === "pendiente" ? "" : texto(c.por, 30), texto(c.nota, 140), estado, transportadora, guia, iid, id)),
      env.DB.prepare("UPDATE pedidos SET actualizado = ? WHERE id = ?").bind(t, id)
    ]);
    if (!r.slice(0, -1).some(x => x.meta.changes)) return json({ error: "Esas piezas no están en la venta." }, 404);
    return json({ ok: true });
  }
  if (accion === "abono-borrar") {
    const ab = idValido(c.abono);
    if (ab === null) return json({ error: "Datos no válidos." }, 400);
    await env.DB.prepare("DELETE FROM abonos WHERE id = ? AND pedido_id = ?").bind(ab, id).run();
    return json({ ok: true });
  }
  return json({ error: "Acción desconocida." }, 400);
}
