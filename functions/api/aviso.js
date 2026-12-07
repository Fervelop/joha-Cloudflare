/* Público: «Avísame cuando vuelva». Registra el interés en una pieza agotada
   (solo la pieza y la fecha; el contacto sigue por WhatsApp). Se ve en Gestión → Por comprar. */
import { json, hayDB, esquema, ahora, texto, sha256, catalogo } from "../../lib/db.js";

const MAX_POR_HORA = 20;

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  const origen = request.headers.get("Origin");
  if (origen && origen !== url.origin) return json({ error: "Origen no permitido." }, 403);
  if (!/^application\/json/i.test(request.headers.get("Content-Type") || "")) return json({ error: "Formato no válido." }, 415);
  if (!hayDB(env)) return json({ ok: false }, 200);

  let c;
  try {
    const crudo = await request.text();
    if (crudo.length > 2000) return json({ error: "Demasiado grande." }, 413);
    c = JSON.parse(crudo);
  } catch (e) { return json({ error: "Formato no válido." }, 400); }

  const id = texto(c && c.id, 120);
  const productos = await catalogo(request, env);
  if (!productos.has(id)) return json({ error: "La pieza no existe." }, 400);

  try {
    await esquema(env);
    const ip = request.headers.get("CF-Connecting-IP") || "";
    const huella = (await sha256(ip + "|" + ahora().slice(0, 10) + "|joha-aviso")).slice(0, 24);
    // una vez por pieza y por día desde el mismo origen
    const ya = await env.DB.prepare("SELECT 1 AS x FROM avisos WHERE slug = ? AND origen = ? LIMIT 1").bind(id, huella).first();
    if (ya) return json({ ok: true });
    const hace1h = new Date(Date.now() - 3600000).toISOString();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM avisos WHERE origen = ? AND creado > ?").bind(huella, hace1h).first();
    if (n && n.n >= MAX_POR_HORA) return json({ error: "Demasiadas solicitudes." }, 429);
    const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM avisos WHERE creado > ?").bind(hace1h).first();
    if (total && total.n >= 400) return json({ error: "Demasiadas solicitudes." }, 429);
    await env.DB.prepare("INSERT INTO avisos (slug, creado, origen) VALUES (?, ?, ?)").bind(id, ahora(), huella).run();
    return json({ ok: true }, 201);
  } catch (e) {
    return json({ ok: false }, 200);
  }
}
