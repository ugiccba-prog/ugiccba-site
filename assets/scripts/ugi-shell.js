/* UGI · comportamiento de la cabecera y el pie compartidos: sombra al hacer scroll,
   menú del celular y año del copyright. */
(function () {
  "use strict";
  var header = document.querySelector("[data-header]");
  var button = document.querySelector(".menu-toggle");
  var nav = document.querySelector(".main-nav");
  var label = button ? button.querySelector(".sr-only") : null;

  function updateHeader() {
    if (header) header.classList.toggle("scrolled", window.scrollY > 24);
  }

  var main = document.querySelector("main");
  var footer = document.querySelector("footer");

  function setMenu(open) {
    button.setAttribute("aria-expanded", String(open));
    if (label) label.textContent = open ? "Cerrar menú" : "Abrir menú";
    nav.classList.toggle("open", open);
    header.classList.toggle("menu-open", open);
    if (main) main.inert = open;
    if (footer) footer.inert = open;
    document.body.style.overflow = open ? "hidden" : "";
  }

  if (button && nav && header) {
    // Mismo ancho que activa el menú móvil en ugi-shell.css.
    var mobile = window.matchMedia("(max-width: 1150px)");
    mobile.addEventListener("change", function (event) {
      if (!event.matches && nav.classList.contains("open")) setMenu(false);
    });
    button.addEventListener("click", function () {
      setMenu(button.getAttribute("aria-expanded") !== "true");
    });
    nav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () { setMenu(false); });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) {
        setMenu(false);
        button.focus();
      }
    });
  }

  window.addEventListener("scroll", updateHeader, { passive: true });
  updateHeader();

  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = String(new Date().getFullYear());
  });
})();
