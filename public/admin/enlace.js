/* Acceso directo del panel a «Gestión» (pedidos e inventario). */
(function () {
  var a = document.createElement("a");
  a.href = "/admin/gestion/";
  a.className = "joha-gestion";
  a.textContent = "Pedidos e inventario";
  document.addEventListener("DOMContentLoaded", function () { document.body.appendChild(a); });
})();
