/* Acceso del panel a «Gestión» (pedidos e inventario): botón flotante (computador)
   y enlace en la barra lateral de colecciones, junto a Tipos, Productos y Página. */
(function () {
  var a = document.createElement("a");
  a.href = "/admin/gestion/";
  a.className = "joha-gestion";
  a.textContent = "Pedidos e inventario";
  document.addEventListener("DOMContentLoaded", function () { document.body.appendChild(a); });

  function lateral() {
    var lista = document.querySelector('[class*="SidebarNavList"]');
    if (!lista || lista.querySelector(".joha-side")) return;
    var li = document.createElement("li");
    li.className = "joha-side-li";
    li.innerHTML = '<a class="joha-side" href="/admin/gestion/"><span aria-hidden="true">📦</span>Pedidos e inventario<span class="joha-side-f" aria-hidden="true">→</span></a>';
    lista.appendChild(li);
  }
  new MutationObserver(lateral).observe(document.documentElement, { childList: true, subtree: true });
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
