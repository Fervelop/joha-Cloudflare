/* Público: registra una cotización enviada desde «Mi cotización».
   No es una venta: queda como «nueva» hasta que se confirme en el panel. */
import { json, hayDB, esquema, ahora, texto, entero, sha256, catalogo, idValido } from "../../lib/db.js";
import { sesion, normCel } from "../../lib/fidelidad.js";

const MAX_ITEMS = 40, MAX_CANT = 5, MAX_POR_HORA = 8, MAX_POR_DIA = 20, MAX_TOTAL_HORA = 120;

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  const origen = request.headers.get("Origin");
  if (origen && origen !== url.origin) return json({ error: "Origen no permitido." }, 403);
  if (!/^application\/json/i.test(request.headers.get("Content-Type") || "")) return json({ error: "Formato no válido." }, 415);
  if (!hayDB(env)) return json({ ok: false, registrado: false }, 200);

  let cuerpo;
  try {
    const crudo = await request.text();
    if (crudo.length > 20000) return json({ error: "Pedido demasiado grande." }, 413);
    cuerpo = JSON.parse(crudo);
  } catch (e) { return json({ error: "Formato no válido." }, 400); }

  // trampa para bots: el campo «web» es invisible para las personas; si llega lleno o el envío
  // ocurre a los pocos segundos de abrir la página, se responde «ok» sin guardar nada
  if (texto(cuerpo.web, 200) || (Number.isFinite(cuerpo.seg) && cuerpo.seg < 3)) return json({ ok: true, registrado: false }, 201);
  const nombre = texto(cuerpo.nombre, 80);
  const celular = texto(cuerpo.celular, 20).replace(/[^\d+ ]/g, "");
  const ciudad = texto(cuerpo.ciudad, 60);
  // «Es para regalo» y el mensaje de la tarjeta quedan en la nota del pedido
  const regalo = cuerpo.regalo === true ? "🎁 Para regalo" + (texto(cuerpo.regalo_msg, 200) ? `: «${texto(cuerpo.regalo_msg, 200)}»` : "") : "";
  const nota = [texto(cuerpo.nota, 300), regalo].filter(Boolean).join(" · ");
  const ref0 = texto(cuerpo.ref, 12);
  const ref = /^JH-[A-Z0-9]{5}$/.test(ref0) ? ref0 : "";
  if (nombre.length < 2 || celular.replace(/\D/g, "").length < 7 || ciudad.length < 2 || cuerpo.acepta !== true)
    return json({ error: "Faltan datos." }, 400);
  if (!Array.isArray(cuerpo.items) || !cuerpo.items.length || cuerpo.items.length > MAX_ITEMS)
    return json({ error: "La cotización está vacía." }, 400);

  const productos = await catalogo(request, env);
  const items = [];
  for (const it of cuerpo.items) {
    const p = productos.get(texto(it && it.id, 120));
    const cant = entero(it && it.cant, 1, MAX_CANT);
    if (!p || cant === null) continue;
    items.push({ slug: p.id, nombre: p.nombre, cant });
  }
  if (!items.length) return json({ error: "Las piezas no existen en el catálogo." }, 400);

  try {
    await esquema(env);
    // límite sencillo contra abuso: pocas cotizaciones por hora desde el mismo origen
    const ip = request.headers.get("CF-Connecting-IP") || "";
    const huella = (await sha256(ip + "|" + ahora().slice(0, 10) + "|joha")).slice(0, 24);
    const hace1h = new Date(Date.now() - 3600000).toISOString();
    const hoy = ahora().slice(0, 10);
    const [n, d, t] = await env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS n FROM pedidos WHERE origen = ? AND creado > ?").bind(huella, hace1h),
      env.DB.prepare("SELECT COUNT(*) AS n FROM pedidos WHERE origen = ? AND creado >= ?").bind(huella, hoy),
      env.DB.prepare("SELECT COUNT(*) AS n FROM pedidos WHERE creado > ?").bind(hace1h)
    ]).then(r => r.map(x => (x.results[0] || {}).n || 0));
    // límites: por visitante (hora y día) y total de la tienda por hora (contra ataques desde muchas direcciones)
    if (n >= MAX_POR_HORA || d >= MAX_POR_DIA || t >= MAX_TOTAL_HORA) return json({ error: "Demasiadas cotizaciones. Intenta más tarde." }, 429);

    const precios = new Map();
    const { results } = await env.DB.prepare("SELECT slug, precio, costo FROM inventario").all();
    results.forEach(r => precios.set(r.slug, r));

    // programa de beneficios: código de quien la recomendó y beneficio elegido (solo si es de su sesión)
    const codigo = texto(cuerpo.codigo, 20).toUpperCase().replace(/\s+/g, "");
    const codigoRef = /^JOHA-[A-Z0-9]{2,12}$/.test(codigo) ? codigo : "";
    let beneficio = null;
    const bid = idValido(cuerpo.beneficio);   // vacío o null = sin beneficio (no el n.º 1)
    if (bid) {
      const s = await sesion(env, request);
      const b = s && await env.DB.prepare("SELECT id FROM beneficios WHERE id = ? AND clienta_id = ? AND estado = 'disponible' AND vence > ?").bind(bid, s.id, ahora()).first();
      if (b && normCel(celular) === s.celular) beneficio = b.id;
    }
    const ins = await env.DB.prepare(
      "INSERT INTO pedidos (ref, creado, nombre, celular, ciudad, nota, estado, origen, codigo_ref, beneficio_pedido) VALUES (?, ?, ?, ?, ?, ?, 'nueva', ?, ?, ?)")
      .bind(ref || "JH", ahora(), nombre, celular, ciudad, nota, huella, codigoRef, beneficio).run();
    const id = ins.meta.last_row_id;
    await env.DB.batch(items.map(i => {
      const pr = precios.get(i.slug) || {};
      return env.DB.prepare("INSERT INTO pedido_items (pedido_id, slug, nombre, cant, precio, costo) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, i.slug, i.nombre, i.cant, pr.precio || 0, pr.costo || 0);
    }));
    return json({ ok: true, registrado: true }, 201);
  } catch (e) {
    return json({ ok: false, registrado: false }, 200);
  }
}
