/* Acceso directo del panel a «Gestión» (pedidos e inventario). */
(function () {
  var a = document.createElement("a");
  a.href = "/admin/gestion/";
  a.className = "joha-gestion";
  a.textContent = "Pedidos e inventario";
  document.addEventListener("DOMContentLoaded", function () { document.body.appendChild(a); });
})();

/* Algunos textos de Decap vienen sin traducir: se pasan a español. */
(function () {
  var T = [[/^Add (.+)$/, "Agregar $1"], [/^Add$/, "Agregar"], [/^Expand all$/, "Abrir todo"], [/^Collapse all$/, "Cerrar todo"]];
  function traducir(raiz) {
    var w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      var t = n.nodeValue.trim(); if (!t || t.length > 60) continue;
      for (var i = 0; i < T.length; i++) if (T[i][0].test(t)) { n.nodeValue = n.nodeValue.replace(t, t.replace(T[i][0], T[i][1])); break; }
    }
  }
  var pendiente = false;
  new MutationObserver(function () {
    if (pendiente) return; pendiente = true;
    requestAnimationFrame(function () { pendiente = false; traducir(document.body); });
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
