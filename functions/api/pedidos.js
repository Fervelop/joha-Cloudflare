/* Público: registra una cotización enviada desde «Mi cotización».
   No es una venta: queda como «nueva» hasta que se confirme en el panel. */
import { json, hayDB, esquema, ahora, texto, entero, sha256, catalogo } from "../../lib/db.js";

const MAX_ITEMS = 40, MAX_CANT = 5, MAX_POR_HORA = 8;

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

  const nombre = texto(cuerpo.nombre, 80);
  const celular = texto(cuerpo.celular, 20).replace(/[^\d+ ]/g, "");
  const ciudad = texto(cuerpo.ciudad, 60);
  // «Es para regalo» y el mensaje de la tarjeta quedan en la nota del pedido
  const regalo = cuerpo.regalo === true ? "🎁 Para regalo" + (texto(cuerpo.regalo_msg, 200) ? `: «${texto(cuerpo.regalo_msg, 200)}»` : "") : "";
  const nota = [texto(cuerpo.nota, 300), regalo].filter(Boolean).join(" · ");
  const ref = texto(cuerpo.ref, 12).replace(/[^A-Z0-9-]/g, "");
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
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM pedidos WHERE origen = ? AND creado > ?").bind(huella, hace1h).first();
    if (n && n.n >= MAX_POR_HORA) return json({ error: "Demasiadas cotizaciones. Intenta más tarde." }, 429);

    const precios = new Map();
    const { results } = await env.DB.prepare("SELECT slug, precio, costo FROM inventario").all();
    results.forEach(r => precios.set(r.slug, r));

    const ins = await env.DB.prepare(
      "INSERT INTO pedidos (ref, creado, nombre, celular, ciudad, nota, estado, origen) VALUES (?, ?, ?, ?, ?, ?, 'nueva', ?)")
      .bind(ref || "JH", ahora(), nombre, celular, ciudad, nota, huella).run();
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
