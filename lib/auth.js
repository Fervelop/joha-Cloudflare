/* Acceso a la gestión (pedidos e inventario): mismo inicio de sesión del panel.
   Se acepta únicamente un token de GitHub cuya cuenta tenga permiso de escritura
   en el repositorio del sitio. */
import { sha256 } from "./db.js";

const cache = new Map();           // hash del token -> { usuario, hasta }
const MINUTOS = 5;

export async function verificar(request, env) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer\s+([A-Za-z0-9_\-.]{20,255})$/);
  if (!m) return null;
  const token = m[1];
  const clave = await sha256(token);
  const c = cache.get(clave);
  if (c && c.hasta > Date.now()) return c.usuario;

  const repo = env.GITHUB_REPO || "Fervelop/joha-Cloudflare";
  const api = env.GITHUB_API_URL || "https://api.github.com";
  const h = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "joha-panel" };
  try {
    const r = await fetch(`${api}/repos/${repo}`, { headers: h });
    if (!r.ok) return null;
    const d = await r.json();
    if (!d.permissions || d.permissions.push !== true) return null;
    let usuario = "panel";
    try { const u = await fetch(`${api}/user`, { headers: h }); if (u.ok) usuario = (await u.json()).login || usuario; } catch (e) {}
    if (cache.size > 200) cache.clear();
    cache.set(clave, { usuario, hasta: Date.now() + MINUTOS * 60000 });
    return usuario;
  } catch (e) { return null; }
}
