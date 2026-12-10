/* Público: qué piezas están sin existencias, cuáles se retiraron (llevan mucho tiempo agotadas)
   y el precio de venta de cada pieza (con su «precio antes»). Nunca devuelve cantidades ni costos. */
import { json, hayDB, esquema, ajustesPublicados, diasRetiro, retiradas, catalogo } from "../../lib/db.js";

export async function onRequestGet({ request, env }) {
  if (!hayDB(env)) return json({ agotados: [], retiradas: [], precios: {} }, 200, { "Cache-Control": "public, max-age=60" });
  try {
    await esquema(env);
    const [{ results: todas }, a, cat] = await Promise.all([
      env.DB.prepare("SELECT slug, stock, precio, precio_antes FROM inventario").all(),
      ajustesPublicados(request, env),
      catalogo(request, env)
    ]);
    // solo piezas publicadas: los borradores no se asoman ni por su nombre
    const results = cat.size ? todas.filter(r => cat.has(r.slug)) : todas;
    const precios = {};
    results.forEach(r => { if (r.precio > 0) precios[r.slug] = [r.precio, r.precio_antes == null ? null : r.precio_antes]; });
    return json({
      agotados: results.filter(r => r.stock <= 0).map(r => r.slug),
      retiradas: (await retiradas(env, diasRetiro(a))).filter(s => !cat.size || cat.has(s)),
      precios
    }, 200, { "Cache-Control": "public, max-age=30" });
  } catch (e) {
    return json({ agotados: [], retiradas: [], precios: {} });
  }
}
