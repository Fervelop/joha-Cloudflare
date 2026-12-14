/* Campos de pesos del panel: se escriben como en Colombia (25.000) y se leen como número entero.
   Un <input type="number"> toma el punto como decimal (25.000 → 25) y pide múltiplos del «step»;
   estos campos son de texto, aceptan cualquier valor y ponen los puntos de miles al escribir. */
window.JohaPesos = (function () {
  "use strict";
  // solo cifras: «$ 25.000», «25,000» o «25000» → 25000; vacío → null
  const leer = v => { const d = String(v == null ? "" : v).replace(/\D/g, "").replace(/^0+(?=\d)/, ""); return d ? Number(d) : null; };
  const fmt = v => { const n = typeof v === "number" ? v : leer(v); return n == null || !Number.isFinite(n) ? "" : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."); };
  const ATTR = 'inputmode="numeric" autocomplete="off" data-pesos';
  document.addEventListener("input", e => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || !el.hasAttribute("data-pesos")) return;
    const pos = el.selectionStart == null ? el.value.length : el.selectionStart;
    const cifrasAntes = el.value.slice(0, pos).replace(/\D/g, "").length;
    const nuevo = fmt(el.value);
    if (nuevo === el.value) return;
    el.value = nuevo;
    // el cursor queda después de la misma cifra
    let k = 0, i = 0;
    while (i < nuevo.length && k < cifrasAntes) { if (/\d/.test(nuevo[i])) k++; i++; }
    try { el.setSelectionRange(i, i); } catch (x) {}
  }, true);
  return { leer, fmt, ATTR };
})();
