/* Público: qué piezas están sin existencias, cuáles se retiraron (llevan mucho tiempo agotadas)
   y el precio de venta de cada pieza (con su «precio antes»). Nunca devuelve cantidades ni costos. */
import { json, hayDB, esquema, ajustesPublicados, diasRetiro, retiradas } from "../../lib/db.js";

export async function onRequestGet({ request, env }) {
  if (!hayDB(env)) return json({ agotados: [], retiradas: [], precios: {} }, 200, { "Cache-Control": "public, max-age=60" });
  try {
    await esquema(env);
    const [{ results }, a] = await Promise.all([
      env.DB.prepare("SELECT slug, stock, precio, precio_antes FROM inventario").all(),
      ajustesPublicados(request, env)
    ]);
    const precios = {};
    results.forEach(r => { if (r.precio > 0) precios[r.slug] = [r.precio, r.precio_antes == null ? null : r.precio_antes]; });
    return json({
      agotados: results.filter(r => r.stock <= 0).map(r => r.slug),
      retiradas: await retiradas(env, diasRetiro(a)),
      precios
    }, 200, { "Cache-Control": "public, max-age=30" });
  } catch (e) {
    return json({ agotados: [], retiradas: [], precios: {} });
  }
}
