/* Público: qué piezas están sin existencias y el precio de venta de cada pieza (con su «precio antes»).
   Nunca devuelve cantidades ni costos. */
import { json, hayDB, esquema } from "../../lib/db.js";

export async function onRequestGet({ env }) {
  if (!hayDB(env)) return json({ agotados: [], precios: {} }, 200, { "Cache-Control": "public, max-age=60" });
  try {
    await esquema(env);
    const { results } = await env.DB.prepare("SELECT slug, stock, precio, precio_antes FROM inventario").all();
    const precios = {};
    results.forEach(r => { if (r.precio > 0) precios[r.slug] = [r.precio, r.precio_antes == null ? null : r.precio_antes]; });
    return json({ agotados: results.filter(r => r.stock <= 0).map(r => r.slug), precios }, 200, { "Cache-Control": "public, max-age=30" });
  } catch (e) {
    return json({ agotados: [], precios: {} });
  }
}
