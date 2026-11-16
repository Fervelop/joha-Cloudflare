/* Público: qué piezas están sin existencias según el inventario.
   Solo devuelve identificadores, nunca cantidades. */
import { json, hayDB, esquema } from "../../lib/db.js";

export async function onRequestGet({ env }) {
  if (!hayDB(env)) return json({ agotados: [] }, 200, { "Cache-Control": "public, max-age=60" });
  try {
    await esquema(env);
    const { results } = await env.DB.prepare("SELECT slug FROM inventario WHERE stock <= 0").all();
    return json({ agotados: results.map(r => r.slug) }, 200, { "Cache-Control": "public, max-age=30" });
  } catch (e) {
    return json({ agotados: [] });
  }
}
