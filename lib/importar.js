/* Importar cambios desde Excel (solo administradores).
   El panel compara el Excel con los datos actuales y envía SOLO los campos que cambiaron, ya revisados
   por la persona en la vista previa. Aquí se vuelve a validar todo: nunca se confía en lo que llega.
   - No se crean ni se borran registros: solo se corrigen los que ya existen (por su ID).
   - Existencias: el cambio queda como un conteo en Movimientos («Excel»).
   - Cada cambio queda en el registro de cambios (Equipo). */
import { json, ahora, texto } from "./db.js";
import { normCel } from "./fidelidad.js";
import { recalcular } from "./fidelidad-admin.js";

const MAX = 1500;   // cambios por importación
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
// número entero dentro del rango, o null si no lo es (no se ajusta: un valor raro es un error)
const num = (v, min, max) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const fechaISO = v => (FECHA.test(String(v)) && !isNaN(Date.parse(v)) ? String(v) + "T17:00:00.000Z" : null);

export async function importar(env, c, yo) {
  const cam = c && typeof c.cambios === "object" && c.cambios ? c.cambios : {};
  const lista = k => (Array.isArray(cam[k]) ? cam[k] : []);
  const total = ["inventario", "clientes", "ventas", "lineas", "gastos", "compras"].reduce((s, k) => s + lista(k).length, 0);
  if (!total) return json({ error: "No hay cambios para aplicar." }, 400);
  if (total > MAX) return json({ error: `Son demasiados cambios a la vez (máximo ${MAX}). Divide el Excel.` }, 400);
  const t = ahora(), ops = [], errores = [], hechos = { inventario: 0, clientes: 0, ventas: 0, gastos: 0, compras: 0 };
  const mal = (hoja, id, msg) => errores.push(`${hoja} ${id}: ${msg}`);
  const vendedores = Array.isArray(c.vendedores) ? c.vendedores.map(v => texto(v, 30)).filter(Boolean) : [];

  /* ---------- inventario (existencias, mínimo, costo, precio, precio antes) ---------- */
  const filas = lista("inventario");
  if (filas.length) {
    const slugs = filas.map(f => texto(f.slug, 120)).filter(s => SLUG.test(s));
    const act = new Map();
    for (let i = 0; i < slugs.length; i += 90) {
      const parte = slugs.slice(i, i + 90);
      const { results } = await env.DB.prepare(`SELECT * FROM inventario WHERE slug IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
      results.forEach(r => act.set(r.slug, r));
    }
    for (const f of filas) {
      const slug = texto(f.slug, 120);
      if (!SLUG.test(slug)) { mal("Inventario", f.slug, "código no válido"); continue; }
      const a = act.get(slug) || { stock: 0, minimo: 0, costo: 0, precio: 0, precio_antes: null, nuevo: true };
      const v = { stock: a.stock, minimo: a.minimo, costo: a.costo, precio: a.precio, precio_antes: a.precio_antes };
      let ok = true;
      for (const [k, max] of [["stock", 100000], ["minimo", 100000], ["costo", 1e9], ["precio", 1e9]]) {
        if (!(k in f)) continue;
        const n = num(f[k], 0, max);
        if (n === null) { mal("Inventario", slug, `«${k}» debe ser un número entero desde 0`); ok = false; } else v[k] = n;
      }
      if ("precio_antes" in f) {
        if (f.precio_antes === "" || f.precio_antes == null) v.precio_antes = null;
        else { const n = num(f.precio_antes, 0, 1e9); if (n === null) { mal("Inventario", slug, "«precio antes» no es válido"); ok = false; } else v.precio_antes = n; }
      }
      if (ok && v.precio_antes > 0 && v.precio_antes <= v.precio) { mal("Inventario", slug, "el precio antes debe ser mayor que el precio"); ok = false; }
      if (!ok) continue;
      if (a.nuevo) ops.push(env.DB.prepare("INSERT INTO inventario (slug, stock, minimo, costo, precio, precio_antes, actualizado) VALUES (?, 0, 0, 0, 0, NULL, ?)").bind(slug, t));
      if (v.stock !== a.stock) ops.push(env.DB.prepare("INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, autor) VALUES (?, 'ajuste', ?, 0, ?, 'Corrección desde Excel', ?)").bind(slug, v.stock - a.stock, t, yo.login));
      ops.push(env.DB.prepare("UPDATE inventario SET stock = ?, minimo = ?, costo = ?, precio = ?, precio_antes = ?, actualizado = ? WHERE slug = ?")
        .bind(v.stock, v.minimo, v.costo, v.precio, v.precio_antes, t, slug));
      hechos.inventario++;
    }
  }

  /* ---------- clientes ---------- */
  const cls = lista("clientes");
  if (cls.length) {
    const { results: todas } = await env.DB.prepare("SELECT id, celular FROM clientas").all();
    const celDe = new Map(todas.map(x => [x.id, x.celular])), usados = new Map(todas.map(x => [x.celular, x.id]));
    for (const f of cls) {
      const id = num(f.id, 1, 1e12);
      if (!id || !celDe.has(id)) { mal("Clientes", f.id, "no existe"); continue; }
      const sets = [], vals = [];
      for (const [k, max] of [["nombre", 80], ["apellidos", 80], ["ciudad", 60]]) if (k in f) { sets.push(`${k} = ?`); vals.push(texto(f[k], max)); }
      if ("instagram" in f) { sets.push("instagram = ?"); vals.push(texto(f.instagram, 40).replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "")); }
      if ("nombre" in f && texto(f.nombre, 80).length < 2) { mal("Clientes", id, "el nombre está vacío"); continue; }
      if ("celular" in f) {
        const cel = normCel(f.celular);
        if (!/^3\d{9}$/.test(cel)) { mal("Clientes", id, "el celular debe tener 10 cifras y empezar por 3"); continue; }
        if (usados.has(cel) && usados.get(cel) !== id) { mal("Clientes", id, `el celular ${cel} ya es de otro cliente`); continue; }
        usados.delete(celDe.get(id)); usados.set(cel, id);
        sets.push("celular = ?"); vals.push(cel);
      }
      if (!sets.length) continue;
      ops.push(env.DB.prepare(`UPDATE clientas SET ${sets.join(", ")}, actualizado = ? WHERE id = ?`).bind(...vals, t, id));
      hechos.clientes++;
    }
  }

  /* ---------- ventas (encabezado) y precio de cada pieza ---------- */
  const recalc = new Set();
  const vts = lista("ventas"), lns = lista("lineas");
  if (vts.length || lns.length) {
    const ids = [...new Set([...vts.map(f => num(f.id, 1, 1e12)), ...lns.map(f => num(f.pedido, 1, 1e12))].filter(Boolean))];
    const existe = new Set();
    for (let i = 0; i < ids.length; i += 90) {
      const parte = ids.slice(i, i + 90);
      const { results } = await env.DB.prepare(`SELECT id FROM pedidos WHERE estado = 'vendida' AND id IN (${parte.map(() => "?").join(",")})`).bind(...parte).all();
      results.forEach(r => existe.add(r.id));
    }
    for (const f of vts) {
      const id = num(f.id, 1, 1e12);
      if (!existe.has(id)) { mal("Ventas", f.id, "no es una venta registrada"); continue; }
      const sets = [], vals = [];
      if ("vendedor" in f) {
        const v = texto(f.vendedor, 30);
        if (!v || (vendedores.length && !vendedores.some(x => x.toLowerCase() === v.toLowerCase()))) { mal("Ventas", id, `vendedor «${v}» no está en la lista de vendedores`); continue; }
        sets.push("vendedor = ?"); vals.push(vendedores.find(x => x.toLowerCase() === v.toLowerCase()) || v);
      }
      if ("fecha" in f) { const d = fechaISO(f.fecha); if (!d) { mal("Ventas", id, "fecha no válida (usa AAAA-MM-DD)"); continue; } sets.push("vendido = ?"); vals.push(d); }
      if ("nombre" in f) { sets.push("nombre = ?"); vals.push(texto(f.nombre, 80)); }
      if ("celular" in f) {
        const cel = f.celular === "" ? "" : normCel(f.celular);
        if (cel && !/^\d{7,12}$/.test(cel)) { mal("Ventas", id, "celular no válido"); continue; }
        sets.push("celular = ?"); vals.push(cel); recalc.add(id);
      }
      if (!sets.length) continue;
      ops.push(env.DB.prepare(`UPDATE pedidos SET ${sets.join(", ")}, actualizado = ? WHERE id = ? AND estado = 'vendida'`).bind(...vals, t, id));
      hechos.ventas++;
    }
    for (const f of lns) {
      const pid = num(f.pedido, 1, 1e12), iid = num(f.iid, 1, 1e12), precio = num(f.precio, 0, 1e9);
      if (!existe.has(pid) || !iid) { mal("Ventas", f.pedido, "pieza de una venta que no existe"); continue; }
      if (precio === null) { mal("Ventas", pid, "el precio debe ser un número entero desde 0"); continue; }
      ops.push(env.DB.prepare("UPDATE pedido_items SET precio = ? WHERE rowid = ? AND pedido_id = ?").bind(precio, iid, pid));
      ops.push(env.DB.prepare("UPDATE movimientos SET valor = ? WHERE pedido_id = ? AND tipo = 'venta' AND slug = (SELECT slug FROM pedido_items WHERE rowid = ?)").bind(precio, pid, iid));
      recalc.add(pid); hechos.ventas++;
    }
  }

  /* ---------- gastos ---------- */
  for (const f of lista("gastos")) {
    const id = num(f.id, 1, 1e12);
    if (!id) { mal("Gastos", f.id, "no existe"); continue; }
    const sets = [], vals = [];
    if ("fecha" in f) { const d = fechaISO(f.fecha); if (!d) { mal("Gastos", id, "fecha no válida (usa AAAA-MM-DD)"); continue; } sets.push("fecha = ?"); vals.push(d); }
    if ("valor" in f) { const n = num(f.valor, 1, 1e10); if (n === null) { mal("Gastos", id, "el valor debe ser un número entero mayor que 0"); continue; } sets.push("valor = ?"); vals.push(n); }
    if ("categoria" in f) { const v = texto(f.categoria, 60); if (!v) { mal("Gastos", id, "falta la categoría"); continue; } sets.push("categoria = ?"); vals.push(v); }
    for (const [k, max] of [["descripcion", 200], ["medio", 40]]) if (k in f) { sets.push(`${k} = ?`); vals.push(texto(f[k], max)); }
    if (!sets.length) continue;
    ops.push(env.DB.prepare(`UPDATE gastos SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id));
    hechos.gastos++;
  }

  /* ---------- compras (datos generales; las piezas recibidas no se tocan) ---------- */
  for (const f of lista("compras")) {
    const id = num(f.id, 1, 1e12);
    if (!id) { mal("Compras", f.id, "no existe"); continue; }
    const sets = [], vals = [];
    if ("fecha" in f) { const d = fechaISO(f.fecha); if (!d) { mal("Compras", id, "fecha no válida (usa AAAA-MM-DD)"); continue; } sets.push("fecha = ?"); vals.push(d); }
    if ("pagado" in f) { const n = num(f.pagado, 0, 1e10); if (n === null) { mal("Compras", id, "«pagado» debe ser un número entero desde 0"); continue; } sets.push("pagado = ?"); vals.push(n); }
    if ("proveedor" in f) { const v = texto(f.proveedor, 60); if (!v) { mal("Compras", id, "falta el proveedor"); continue; } sets.push("proveedor = ?"); vals.push(v); }
    for (const [k, max] of [["ref", 40], ["medio", 40], ["nota", 300]]) if (k in f) { sets.push(`${k} = ?`); vals.push(texto(f[k], max)); }
    if (!sets.length) continue;
    ops.push(env.DB.prepare(`UPDATE compras SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id));
    hechos.compras++;
  }

  // todo o nada: si algo no es válido no se aplica ningún cambio (así el Excel se corrige y se vuelve a subir)
  if (errores.length) return json({ error: "Hay datos por corregir. No se aplicó ningún cambio.", errores: errores.slice(0, 40) }, 400);
  for (let i = 0; i < ops.length; i += 80) await env.DB.batch(ops.slice(i, i + 80));
  // sellos, beneficios y descuentos de las ventas que cambiaron de precio o de celular
  for (const id of recalc) { try { await recalcular(env, id); } catch (e) { /* se recalcula en la próxima sincronización */ } }
  return json({ ok: true, hechos });
}
