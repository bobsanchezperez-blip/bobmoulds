/* Bobmoulds · lógica del configurador (compartida por index.html y cerebro.html). */
import { buildHeights, toSTL, viewer, stats, siluetas, dibujarSilueta, parseSTL, buildFromSTL, medidasSTL } from "./bombon_relieve.js";
// diseño que venía en la URL al abrir la página (se lee cuando llega la configuración de la línea)
const URL_INICIAL = new URLSearchParams(location.search);
let urlLista = false;

window.__bmApp = true;
const $ = (s) => document.querySelector(s);
const ZONAS = {"ES-CN":"Canarias","ES-PEN":"España peninsular","ES-BAL":"Baleares","ES-CM":"Ceuta y Melilla",
  EU1:"Unión Europea",EU2:"Resto de Europa",AM:"América","AS-OC":"Asia y Oceanía",AF:"África"};
const ZONA_TXT = {...ZONAS, ES:"España"};   // ES: pedidos antiguos
// Invitación de la demo: va en la dirección (?i=…) además de en la cookie, para que funcione
// aunque el navegador del invitado bloquee o borre cookies.
const INV = (() => {
  const q = new URLSearchParams(location.search).get("i");
  try { if (q) sessionStorage.setItem("bm_inv", q); return q || sessionStorage.getItem("bm_inv") || ""; } catch { return q || ""; }
})();
// Dentro de Pastelería 2.0 la web se sirve bajo /bobmoulds/ (proxy del servidor local): todas las rutas llevan ese prefijo
const BASE = location.pathname.startsWith("/bobmoulds/") ? "/bobmoulds" : "";
const TOKEN_P20 = document.querySelector('meta[name="bobmoulds-token"]')?.content || "";
const LINEA = location.pathname.slice(BASE.length).replace(/\/+$/, "") === "/jabon" ? "jabon" : (new URLSearchParams(location.search).get("linea") || "chocolate");
let CFG_LINEA = {}, ACABADO = "negro";
const conInv = (u0) => { const u = BASE && u0.startsWith("/") && !u0.startsWith(BASE + "/") ? BASE + u0 : u0;
  return INV ? u + (u.includes("?") ? "&" : "?") + "i=" + encodeURIComponent(INV) : u; };
const eur = (n) => (n == null ? "—" : n.toLocaleString("es-ES",{style:"currency",currency:"EUR"}));
const mm = (v) => String(+(+v).toFixed(1)).replace(".", ",") + " mm";
const SEP = 6, CAMA = 240;            // separación entre cavidades y tamaño útil aproximado de la placa (mm)
if ($("#year")) $("#year").textContent = new Date().getFullYear();
// Modo demo (demo.json en el servidor): franja de aviso para los invitados
fetch(conInv("/api/config")).then(r => r.json()).then(c => {
  aplicarLinea((c.lineas || {})[LINEA] || {}, c.lineas || {});
  if (!c.demo) return;
  const d = document.createElement("div"); d.setAttribute("role", "note"); d.textContent = c.aviso;
  d.style.cssText = "background:#1f1813;color:#fff;text-align:center;font:600 13px Inter,sans-serif;padding:9px 14px;letter-spacing:.01em";
  document.body.prepend(d);
}).catch(e => console.error("Bobmoulds: no se pudo aplicar la configuración", e));

let img = null, fileData = null, fileName = null, hm = null, view = null;
let modelo = null, modeloNombre = "";          // pieza propia subida en STL (contramolde directo)
let pedidoId = null, pollTimer = null, t0 = 0, lastPres = null;

// ---------------- logo ----------------
const drop = $("#drop"), fileIn = $("#file");
["dragenter","dragover"].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add("over"); }));
["dragleave","drop"].forEach(e => drop.addEventListener(e, () => drop.classList.remove("over")));
drop.addEventListener("drop", ev => { ev.preventDefault(); if (ev.dataTransfer.files[0]) leer(ev.dataTransfer.files[0]); });
fileIn.addEventListener("change", () => fileIn.files[0] && leer(fileIn.files[0]));
function leer(f) {
  if (/\.stl$/i.test(f.name)) return $("#box-stl") ? leerSTL(f) : errores(["Para subir un STL usa el laboratorio (/cerebro)."]);
  if (forma() === "stl") { document.querySelector('input[name=forma][value="redondo"]').checked = true; modoSTL(false); }
  if (f.size > 8 * 1024 * 1024) return errores(["La imagen supera 8 MB"]);
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      img = im; fileData = r.result; fileName = f.name;
      $("#thumb").innerHTML = ""; const t = new Image(); t.src = fileData; t.alt = "Tu logo"; $("#thumb").appendChild(t);
      $("#drop-title").textContent = f.name;
      $("#invertir").checked = fondoOscuro(im);
      errores([]); actualizar(true);
    };
    im.onerror = () => errores(["No hemos podido leer esa imagen. Prueba con PNG o JPG."]);
    im.src = r.result;
  };
  r.readAsDataURL(f);
}
function fondoOscuro(im) {               // logo claro sobre fondo oscuro: se invierte para que lo claro quede en relieve
  const c = document.createElement("canvas"), n = 64; c.width = c.height = n; const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, n, n); x.drawImage(im, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data; let s = 0, k = 0;
  for (let i = 0; i < n; i++) for (const [px, py] of [[i, 0], [i, n - 1], [0, i], [n - 1, i]]) { const o = 4 * (py * n + px); s += (d[o] + d[o + 1] + d[o + 2]) / 3; k++; }
  return s / k < 90;
}

// ---------------- pieza propia en STL: contramolde directo ----------------
async function leerSTL(f) {
  if (f.size > 40 * 1024 * 1024) return errores(["El STL supera 40 MB. Simplifícalo (menos triángulos) y vuelve a subirlo."]);
  let m;
  try { m = parseSTL(await f.arrayBuffer()); } catch { return errores(["No hemos podido leer ese STL. Expórtalo de nuevo en binario o ASCII."]); }
  if (!m.n) return errores(["Ese STL está vacío."]);
  if (m.n > 900000) return errores([`El modelo tiene ${m.n.toLocaleString("es-ES")} triángulos; el máximo es 900.000. Simplifícalo y vuelve a subirlo.`]);
  modelo = m; modeloNombre = f.name;
  modoTableta(false);
  document.querySelector('input[name=forma][value="stl"]').checked = true;
  $("#stl-orient").value = "tal";
  const mayor = Math.max(...medidasSTL(m, "tal"));
  modoSTL(true, mayor);
  $("#thumb").innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>';
  $("#drop-title").textContent = `${f.name} · ${m.n.toLocaleString("es-ES")} triángulos`;
  errores([]); actualizar(true);
}
let antesSTL = null;                               // rango y valor del tamaño antes de entrar en «mi modelo STL»
function modoSTL(on, mayor = 30) {
  document.body.classList.toggle("modo-stl", on);
  if ($("#box-stl")) $("#box-stl").hidden = !on;
  const a = $("#ancho");
  if (on) {
    if (!antesSTL) antesSTL = { min: a.min, max: a.max, value: a.value };
    a.min = 10; a.max = 200; a.step = 0.5;
    a.value = Math.min(200, Math.max(10, Math.round(mayor * 2) / 2));
    if (mayor < 2 || mayor > 400) errores([`El modelo mide ${mm(mayor)} de lado mayor: puede que esté en otra unidad. Ajusta el tamaño en «La medida».`]);
  } else if (antesSTL) {
    a.min = antesSTL.min; a.max = antesSTL.max; a.step = 1; a.value = antesSTL.value; antesSTL = null;
  }
}
const esSTL = () => forma() === "stl" && !!modelo;
["stl-orient", "stl-molde"].forEach(id => $("#" + id) && $("#" + id).addEventListener("change", () => actualizar(true)));

// ---------------- opciones ----------------
const forma = () => document.querySelector('input[name=forma]:checked').value;
// Velas: relieve a partir de la foto sobre un bloque, y orientación de la pieza (cómo se quema la cera)
const esVela = () => LINEA !== "chocolate" && ACABADO === "vela";
const velaDePie = () => esVela() && forma() !== "stl" && (document.querySelector('input[name=vela-pos]:checked')?.value || "depie") === "depie";
const ROT_ARRIBA = { arriba: 0, derecha: 3, abajo: 2, izquierda: 1 };   // qué lado de la imagen queda arriba → giro de la imagen
const pose = () => esVela() ? { depie: velaDePie(), body: +$("#cuerpo").value, mecha: true } : null;
function opts() {
  const f = forma(), w = +$("#ancho").value;
  return {
    shape: f, silueta: $("#silueta") ? $("#silueta").value : "", w, h: f === "redondo" || f === "semiesfera" ? w : +$("#largo").value, size: w, radius: +$("#radio").value,
    body: f === "semiesfera" ? w / 2 : +$("#cuerpo").value, edgeRadius: $("#borde") ? +$("#borde").value : 0, relief: +$("#relieve").value, mode: $("#modo").value, dome: +$("#cupula").value,
    draft: 8, contain: !esVela(), rot: velaDePie() ? ROT_ARRIBA[$("#vela-arriba")?.value] || 0 : 0, invert: $("#invertir").checked, smooth: 1.5, contrast: 1.2, thick: 0,
    zoom: $("#escala-logo") ? +$("#escala-logo").value / 100 : 1,
    cubrir: f === "semiesfera" && $("#cubrir") ? $("#cubrir").value : "", malla: $("#malla") ? +$("#malla").value : 6,
  };
}
const lay = () => ({ cols: +$("#columnas").value, rows: +$("#filas").value, px: (hm?.wmm || 30) + SEP, py: (hm?.hmm || 30) + SEP });

function ui() {
  const f = forma();
  $("#lbl-ancho").textContent = f === "redondo" || f === "semiesfera" ? "Diámetro" : f === "contorno" || f === "stl" ? "Tamaño (lado mayor)" : "Ancho";
  $("#box-largo").hidden = f === "redondo" || f === "contorno" || f === "semiesfera";
  // semiesférico: el alto es siempre la mitad del diámetro; el borde redondeado y la cúpula no aplican
  for (const id of ["cuerpo","borde","cupula"]) { const c = $("#" + id)?.closest(".field"); if (c) c.hidden = f === "semiesfera" || (f === "tableta" && id !== "cuerpo"); }
  const lc = $("#cuerpo")?.closest(".field")?.querySelector("label"); if (lc) { lc.dataset.orig ??= lc.textContent; lc.textContent = f === "tableta" ? "Grosor de la tableta" : lc.dataset.orig; }
  $("#box-radio").hidden = f !== "rect";
  if (f === "rect") $("#radio").max = Math.floor(Math.min(+$("#ancho").value, +$("#largo").value) / 2);
  for (const id of ["ancho","largo","radio","cuerpo","relieve","cupula","borde"]) $("#" + id) && ($("#" + id + "-out").textContent = mm($("#" + id).value));
  const dm = [...document.querySelectorAll("p.hint")].find(p => /desmoldeo/.test(p.dataset.orig || p.textContent));
  if (dm) { dm.dataset.orig ??= dm.textContent; dm.textContent = f === "semiesfera" ? "Arrastra o usa las flechas para girar · rueda o +/− para acercar · semiesfera exacta: el alto es la mitad del diámetro." : dm.dataset.orig; }
  if ($("#cubrir")) {                              // semiesférico: cubrir todo el bombón con la imagen o con una malla
    const cub = $("#cubrir").value;
    $("#box-cubrir").hidden = f !== "semiesfera";
    $("#row-malla").hidden = f !== "semiesfera" || !(cub === "repetir" || cub === "panal");
    $("#lbl-malla").textContent = cub === "panal" ? "Tamaño de cada celda" : "Tamaño de cada repetición de tu imagen";
    $("#malla-out").textContent = mm($("#malla").value);
    if ($("#box-escala")) $("#box-escala").hidden = f === "semiesfera" && cub !== "";
  }
  if ($("#escala-logo")) {
    const e = $("#escala-logo"), semi = f === "semiesfera"; e.max = semi ? 260 : 100;
    const h = e.closest(".field")?.querySelector(".hint");
    if (h) h.textContent = semi ? "En el semiesférico, 100 % ocupa la parte de arriba; súbelo para que el logo baje por los lados." : "100 % ocupa toda la cara; bájalo para dejar más borde liso alrededor del logo.";
    $("#escala-logo-out").textContent = $("#escala-logo").value + " %";
  }
  if ($("#box-vela")) {                            // velas: postura y lado de arriba (por donde entra la mecha)
    $("#box-vela").hidden = !esVela();
    $("#row-vela-arriba").hidden = !velaDePie();
    const ll = $("#box-largo label"); if (ll) { ll.dataset.orig ??= ll.textContent; ll.textContent = velaDePie() ? "Alto de la vela" : ll.dataset.orig; }
    const lg = $("#cuerpo")?.closest(".field")?.querySelector("label"); if (lg && esVela()) lg.textContent = "Grosor de la vela";
  }
  $("#cav-count").textContent = +$("#filas").value * +$("#columnas").value;
}

let tmr;
// El diseño vive en la URL (forma, medidas, relieve…): al recargar o compartir el enlace se recupera.
// La invitación (?i=) se conserva tal cual.
const URL_NUM = ["ancho","largo","radio","cuerpo","borde","relieve","cupula","filas","columnas","escala-logo","malla"];
function guardarURL() {
  if (!urlLista) return;                            // no pisar el diseño de la URL antes de haberlo leído
  const q = new URLSearchParams(location.search), f = forma();
  q.set("forma", f);
  if (f === "silueta" && $("#silueta")?.value) q.set("silueta", $("#silueta").value); else q.delete("silueta");
  for (const k of URL_NUM) { const e = $("#" + k); if (e) q.set(k, e.value); }
  for (const k of ["modo","cubrir"]) { const e = $("#" + k); if (e && e.value) q.set(k, e.value); else q.delete(k); }
  if ($("#invertir")?.checked) q.set("invertir", "1"); else q.delete("invertir");
  if (esVela()) q.set("vela", (velaDePie() ? "depie" : "tumbada") + "-" + ($("#vela-arriba")?.value || "arriba")); else q.delete("vela");
  const url = location.pathname + "?" + q.toString() + location.hash;
  if (url !== location.pathname + location.search + location.hash) history.replaceState(history.state, "", url);
}
function leerURL() {
  const q = URL_INICIAL; urlLista = true;
  if (!q.has("forma")) return;
  const f = q.get("forma"), r = f === "stl" ? null : [...document.querySelectorAll("input[name=forma]")].find(x => x.value === f);
  if (r) { r.checked = true; modoTableta(f === "tableta"); }
  if (f === "silueta" && $("#silueta") && q.get("silueta")) {
    $("#silueta").value = q.get("silueta");
    if ($("#silueta").value) dibujarSilueta($("#silueta").value, $("#silueta-icono"));
  }
  for (const k of URL_NUM) { const e = $("#" + k); if (e && q.has(k)) e.value = q.get(k); }
  for (const k of ["modo","cubrir"]) { const e = $("#" + k); if (e && q.has(k)) e.value = q.get(k); }
  if ($("#invertir")) $("#invertir").checked = q.get("invertir") === "1";
  const [vp, va] = (q.get("vela") || "").split("-");
  const rv = document.querySelector(`input[name=vela-pos][value="${vp}"]`); if (rv) rv.checked = true;
  if (va && $("#vela-arriba")) $("#vela-arriba").value = va;
}
function actualizar(now = false) {
  ui(); guardarURL(); clearTimeout(tmr); document.dispatchEvent(new CustomEvent("bm:cambio"));
  if (!img && !esSTL()) return;
  tmr = setTimeout(() => {
    try { hm = esSTL() ? buildFromSTL(modelo, { w: +$("#ancho").value, orient: $("#stl-orient").value }) : buildHeights(img, opts()); } catch (e) { console.error(e); return errores(["No hemos podido generar el bombón con esa imagen."]); }
    if (!view) { $("#st-empty").hidden = true; $("#live-wrap").hidden = false; view = viewer($("#live")); }
    const L = lay(); view.show(hm, L, ACABADO, pose()); document.dispatchEvent(new CustomEvent("bm:render"));
    const s = stats(hm), dp = velaDePie(), fondoP = dp ? s.alto : hm.hmm;
    const placaX = L.cols * hm.wmm + (L.cols - 1) * SEP + 2 * 12, placaY = L.rows * fondoP + (L.rows - 1) * SEP + 2 * 12;
    $("#size-hint").textContent = dp ? `Base ${mm(hm.wmm)} × ${mm(s.alto)} · alto ${mm(hm.hmm)}` : `${mm(hm.wmm)} × ${mm(hm.hmm)} · alto ${mm(s.alto)}`;
    const pieza = (CFG_LINEA.pieza || ["bombón"])[0];
    const nombre = forma() === "stl" ? "Tu pieza" : forma() === "tableta" ? "Tableta" : pieza.charAt(0).toUpperCase() + pieza.slice(1);
    $("#live-specs").innerHTML = [dp ? `Vela de pie, base ${mm(hm.wmm)} × ${mm(s.alto)}` : `${esVela() ? "Vela" : nombre} ${mm(hm.wmm)} × ${mm(hm.hmm)}`, `Alto ${mm(dp ? hm.hmm : s.alto)}`, `${s.ml.toFixed(1).replace(".", ",")} ml ${CFG_LINEA.liquido || "de chocolate"}`,
      `${L.cols * L.rows} cavidades`].map(t => `<span class="chip">${t}</span>`).join("");
    const grande = placaX > CAMA || placaY > CAMA;
    $("#live-warn").hidden = !grande;
    if (grande) $("#live-warn").textContent = `La bandeja saldría de unos ${Math.round(placaX)} × ${Math.round(placaY)} mm: es demasiado grande. Quita filas o columnas o reduce el bombón.`;
    if (hm.plain && forma() === "contorno") $("#live-warn").hidden = false, $("#live-warn").textContent = "No distinguimos la figura del fondo: usa el logo con fondo liso o transparente.";
  }, now ? 0 : 200);
}
let antesTableta = null;                           // rangos y valores previos, para devolverlos al salir de «tableta»
function modoTableta(on) {
  const ids = ["ancho", "largo", "cuerpo", "filas", "columnas"];
  if (on && !antesTableta) {
    antesTableta = Object.fromEntries(ids.map(id => [id, { min: $("#" + id).min, max: $("#" + id).max, value: $("#" + id).value }]));
    Object.assign($("#ancho"), { min: 60, max: 210 }); $("#ancho").value = 150;
    Object.assign($("#largo"), { min: 40, max: 210 }); $("#largo").value = 80;
    $("#cuerpo").value = Math.min(+$("#cuerpo").max, 6); $("#filas").value = 1; $("#columnas").value = 1;
  } else if (!on && antesTableta) {
    for (const id of ids) { const e = $("#" + id), a = antesTableta[id]; e.min = a.min; e.max = a.max; e.value = a.value; }
    antesTableta = null;
  }
}
// desplegable «Más formas»: siluetas clásicas de bombonería (corazón, concha, hoja…)
if ($("#silueta")) {
  const sel = $("#silueta"), ico = $("#silueta-icono");
  for (const s of siluetas()) { const o = document.createElement("option"); o.value = s.id; o.textContent = s.nombre; sel.appendChild(o); }
  const pinta = () => { const c = ico.getContext("2d"); c.clearRect(0, 0, ico.width, ico.height); if (sel.value) dibujarSilueta(sel.value, ico); };
  sel.addEventListener("change", () => {
    pinta(); if (!sel.value) return;
    const s = siluetas().find(x => x.id === sel.value), r = document.querySelector('input[name=forma][value="silueta"]');
    r.checked = true; modoTableta(false);
    $("#ancho").value = s.w; $("#largo").value = s.h;
    actualizar(); fraseTamano();
  });
}
document.querySelectorAll("input[name=forma]").forEach(r => r.addEventListener("change", () => {
  if (forma() !== "stl") modoSTL(false);
  modoTableta(forma() === "tableta");
  if (forma() !== "silueta" && $("#silueta")) { $("#silueta").value = ""; $("#silueta-icono").getContext("2d").clearRect(0, 0, 44, 44); }
  if (forma() === "rect" && +$("#largo").value === 30 && +$("#ancho").value === 30) $("#largo").value = 30;
  if (forma() === "ovalado") { $("#ancho").value = 34; $("#largo").value = 26; }
  if (forma() === "barrita") { $("#ancho").value = 50; $("#largo").value = 20; }
  actualizar();
}));
["ancho","largo","radio","cuerpo","borde","relieve","cupula","filas","columnas","escala-logo","malla"].forEach(id => $("#" + id) && $("#" + id).addEventListener("input", () => actualizar()));
// Adapta textos, medidas y avisos a la línea de producto (lineas.json en el servidor)
function aplicarLinea(L, todas) {
  CFG_LINEA = L;
  // selector de líneas en la cabecera
  const nav = document.querySelector("header nav") || document.querySelector("header");
  if (nav && Object.keys(todas).length > 1 && !document.getElementById("lineas-nav")) {
    const d = document.createElement("span"); d.id = "lineas-nav";
    d.style.cssText = "display:inline-flex;gap:6px;margin-left:14px;font:600 13px Inter,sans-serif";
    Object.entries(todas).forEach(([k, l]) => {
      const a = document.createElement("a"); a.href = conInv(l.ruta || "/cerebro"); a.textContent = l.nombre || k;
      a.style.cssText = "padding:5px 10px;border-radius:999px;border:1.5px solid #1f1813;text-decoration:none;color:" + (k === LINEA ? "#fff;background:#1f1813" : "#1f1813;background:transparent");
      if (k === LINEA) a.setAttribute("aria-current", "page");
      d.appendChild(a);
    });
    nav.appendChild(d);
  }
  if (LINEA === "chocolate") { leerURL(); ui(); actualizar(true); fraseTamano(); return; }   // la línea base no cambia textos, pero sí recupera el diseño de la URL
  if (L.titulo) document.title = L.titulo;
  const hero = document.querySelector("h1");
  if (hero && L.h1) hero.innerHTML = L.h1;
  if (hero && L.lede && hero.nextElementSibling) hero.nextElementSibling.textContent = L.lede;
  const kick = hero && hero.previousElementSibling; if (kick && L.kicker) kick.textContent = L.kicker;
  // vocabulario: bombón → pastilla, silicona alimentaria → silicona…
  const [uno, varios] = L.pieza || ["bombón", "bombones"];
  const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
  const reemplazos = [...(L.reemplazos || []).map(([a, b]) => [new RegExp(a, "g"), b]), [/silicona alimentaria/g, L.material || "silicona"], [/bombones/g, varios], [/Bombones/g, cap(varios)], [/bombón/g, uno], [/Bombón/g, cap(uno)]];
  const w = document.createTreeWalker(document.querySelector("main") || document.body, NodeFilter.SHOW_TEXT);
  const nodos = []; while (w.nextNode()) nodos.push(w.currentNode);
  nodos.forEach(n => { if (n.parentElement.closest("script,style,h1")) return; let t = n.nodeValue; reemplazos.forEach(([a, b]) => t = t.replace(a, b)); if (t !== n.nodeValue) n.nodeValue = t; });
  document.querySelectorAll("[aria-label],[alt]").forEach(e => ["aria-label", "alt"].forEach(at => { const v = e.getAttribute(at); if (v) { let t = v; reemplazos.forEach(([a, b]) => t = t.replace(a, b)); e.setAttribute(at, t); } }));
  // medidas propias de la línea: [mín, máx, valor inicial]
  Object.entries(L.rangos || {}).forEach(([id, [mn, mx, v]]) => { const i = document.getElementById(id); if (i) { i.min = mn; i.max = mx; i.value = v; } });
  if (L.forma) { const r = document.querySelector(`input[name=forma][value="${L.forma}"]`); if (r) r.checked = true; }
  if (L.acabados && L.acabados.length) {
    ACABADO = L.acabados[0][0];
    const box = document.createElement("div"); box.id = "acabados"; box.setAttribute("role", "radiogroup"); box.setAttribute("aria-label", "Color de la vista 3D");
    box.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 2px;font:600 13px Inter,sans-serif";
    const HEX = {jabon_lavanda: "#b8a2dc", jabon_menta: "#9ad6bf", jabon_rosa: "#f2b5c4", jabon_miel: "#f0c27a", vela: "#f4ecda"};
    L.acabados.forEach(([k, nombre], i) => {
      const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", i === 0 ? "true" : "false");
      b.innerHTML = `<span style="display:inline-block;width:14px;height:14px;border-radius:50%;border:1.5px solid #1f1813;background:${HEX[k] || "#ccc"};vertical-align:-2px;margin-right:6px"></span>${nombre}`;
      b.style.cssText = "padding:6px 12px;border-radius:999px;border:1.5px solid #1f1813;background:" + (i === 0 ? "#1f1813;color:#fff" : "transparent;color:#1f1813") + ";cursor:pointer";
      b.addEventListener("click", () => {
        ACABADO = k;
        box.querySelectorAll("button").forEach(x => { const on = x === b; x.setAttribute("aria-checked", on); x.style.background = on ? "#1f1813" : "transparent"; x.style.color = on ? "#fff" : "#1f1813"; });
        actualizar(true);
      });
      box.appendChild(b);
    });
    const specs = document.getElementById("live-specs"); if (specs) specs.after(box);
    // acceso directo: ?acabado=vela deja marcada la vela desde el principio
    const pedido = new URLSearchParams(location.search).get("acabado");
    const btn = pedido && [...box.querySelectorAll("button")][L.acabados.findIndex(([k]) => k === pedido)];
    if (btn) btn.click();
  }
  if (L.aviso) { const p = document.createElement("p"); p.className = "hint"; p.textContent = L.aviso; const g = document.getElementById("go"); if (g) g.after(p); }
  leerURL();
  ui(); actualizar(true); fraseTamano();
}
function fraseTamano() {
  const el = $("#frase-tamano"); if (!el) return;
  const lado = Math.max(+$("#ancho").value, $("#box-largo") && !$("#box-largo").hidden ? +$("#largo").value : 0);
  if (CFG_LINEA.frases) { el.textContent = CFG_LINEA.frases.find(([hasta]) => lado <= hasta)[1]; return; }
  el.textContent = lado <= 35 ? "Ni muy grande ni muy pequeño: un bocado."
    : lado <= 45 ? "Generoso: para disfrutarlo en dos bocados." : "Grande: una pieza para compartir.";
}
["ancho","largo"].forEach(id => $("#" + id) && $("#" + id).addEventListener("input", fraseTamano));
document.querySelectorAll("input[name=forma]").forEach(r => r.addEventListener("change", fraseTamano));
["modo","invertir","cubrir","vela-arriba"].forEach(id => $("#" + id) && $("#" + id).addEventListener("change", () => actualizar()));
document.querySelectorAll("input[name=vela-pos]").forEach(r => r.addEventListener("change", () => actualizar(true)));

document.addEventListener("click", e => {
  const b = e.target.closest("[data-step]"); if (!b) return;
  const [id, d] = b.dataset.step.split(":"); const inp = document.getElementById(id);
  inp.value = Math.min(+inp.max, Math.max(+inp.min, (+inp.value || 0) + (+d)));
  inp.dispatchEvent(new Event("input", {bubbles:true})); inp.dispatchEvent(new Event("change", {bubbles:true}));
});
const opcionesZona = Object.entries(ZONAS).map(([k,v]) => `<option value="${k}">${v}</option>`).join("");
["#zona", "#r-zona"].forEach(s => $(s) && ($(s).innerHTML = opcionesZona));
ui();
fraseTamano();

// Errores junto a su campo: cada uno se muestra debajo del control, que queda marcado, y el foco va al primero.
// lista = [{texto, campo: selector del control, junto?: selector del bloque tras el que va el mensaje}]
function limpiarCampo(c) {
  const d = c.getAttribute("aria-describedby"); if (d) document.getElementById(d)?.remove();
  c.removeAttribute("aria-invalid"); c.removeAttribute("aria-describedby");
}
function erroresEnCampos(lista, resumen = "#errors") {
  document.querySelectorAll("[aria-invalid=true]").forEach(limpiarCampo);
  errores(lista.map(x => x.texto), resumen);
  let primero = null;
  lista.forEach((x, k) => {
    const c = x.campo && $(x.campo); if (!c) return;
    const junto = (x.junto && c.closest(x.junto)) || c, p = document.createElement("p");
    p.className = "field-error"; p.id = `err-${resumen.slice(1)}-${k}`; p.textContent = x.texto;
    junto.insertAdjacentElement("afterend", p);
    c.setAttribute("aria-invalid", "true"); c.setAttribute("aria-describedby", p.id);
    primero ??= c;
  });
  if (primero) {
    primero.focus({ preventScroll: true });
    (primero.closest(".field, .check, .stepper") || primero).scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
}
["input", "change"].forEach(t => document.addEventListener(t, e => { const c = e.target; if (c?.getAttribute?.("aria-invalid") === "true") limpiarCampo(c); }));
function errores(list, el = "#errors") { $(el).innerHTML = list.map(t => `<li>${t.replace(/</g,"&lt;")}</li>`).join(""); }
function vista(nombre) { ["empty","progress","error","ok"].forEach(n => $("#st-" + n).hidden = n !== nombre); if (nombre === "empty" && view) $("#st-empty").hidden = true; $("#live-wrap").hidden = !(nombre === "empty" && view); }
function b64(buf) { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }


// Llamadas al servidor. En la demo, si el acceso de Cloudflare caduca, la API redirige al login:
// lo detectamos para pedir al invitado que recargue, en vez de decir "sin conexión".
const CADUCADO = "Tu acceso a la demo ha caducado. Recarga la página (F5) y vuelve a entrar con tu email; tu diseño se queda como está si no cierras la pestaña.";
async function api(url, opt = {}) {
  let r;
  try { r = await fetch(conInv(url), {...opt, headers: {...(opt.headers || {}), ...(TOKEN_P20 ? {"X-Bobmoulds-Token": TOKEN_P20} : {})}, redirect: "manual", credentials: "same-origin"}); }
  catch { throw new Error("No hay conexión con el servidor. Inténtalo de nuevo en un momento."); }
  const cuerpo = opt.body ? Math.round(opt.body.length / 1024) + " KB" : "";
  if (r.type === "opaqueredirect" || r.status === 401) throw new Error(CADUCADO + ` [${r.type === "opaqueredirect" ? "redirección" : "HTTP " + r.status} ${cuerpo}]`);
  if (r.status === 403 && !opt.body) throw new Error("No encontramos tu invitación. Vuelve a abrir el enlace personal que te enviamos por email.");
  if (r.status === 413) throw new Error("El diseño es demasiado pesado para enviarlo. Prueba con un bombón más pequeño o menos detalle.");
  const t = await r.text();
  try { return JSON.parse(t); }
  catch { throw new Error(`El servidor ha respondido algo inesperado [HTTP ${r.status} ${cuerpo}: ${t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140)}]`); }
}
// ---------------- enviar ----------------
$("#form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errs = [];
  if ((!img && !esSTL()) || !hm) errs.push({ texto: "Sube tu logo o imagen (PNG, JPG o SVG), o tu pieza en STL, para crear el molde.", campo: "#file", junto: ".drop" });
  if (!$("#derechos").checked) errs.push({ texto: "Marca la casilla para confirmar que puedes usar esta imagen.", campo: "#derechos", junto: ".check" });
  if (!$("#live-warn").hidden && /demasiado grande/.test($("#live-warn").textContent)) errs.push({ texto: "La bandeja es demasiado grande: quita filas o columnas, o reduce el tamaño del bombón.", campo: "#filas", junto: ".stepper" });
  if (errs.length) return erroresEnCampos(errs);
  erroresEnCampos([]); $("#go").disabled = true;
  const L = lay(), o = opts(), s = stats(hm);
  let stl, snap;
  try { stl = b64(await toSTL(hm, {cols: 1, rows: 1, px: 0, py: 0, pose: pose(), step: Math.max(2, Math.ceil(Math.sqrt(hm.W * hm.H / 150000)))}).arrayBuffer()); snap = view.snapshot(); }
  catch { $("#go").disabled = false; return errores(["No hemos podido preparar el modelo 3D. Prueba con menos cavidades."]); }
  const body = {
    imagen_base64: esSTL() ? snap : fileData, nombre_archivo: esSTL() ? "modelo.jpg" : fileName,
    ancho_mm: Math.round(hm.wmm * 10) / 10, relieve_mm: o.relief,
    filas: L.rows, columnas: L.cols, unidades: +$("#unidades").value, zona: $("#zona").value, linea: LINEA, pieza: (LINEA !== "chocolate" && ACABADO === "vela") ? "vela" : "estandar", derechos: true,
    stl_base64: stl, vista_base64: snap,
    bombon: { forma: o.shape, ancho_mm: hm.wmm, largo_mm: hm.hmm, radio_mm: o.shape === "rect" ? o.radius : 0, alto_cuerpo_mm: o.body, borde_redondeado_mm: o.edgeRadius,
              alto_total_mm: +s.alto.toFixed(2), relieve_mm: o.relief, modo: o.mode, cupula_mm: o.dome, silueta: o.shape === "silueta" ? o.silueta : null, desmoldeo_grados: o.shape === "semiesfera" ? 0 : 8,
              invertido: o.invert, escala_logo_pct: Math.round(o.zoom * 100), cubrir: o.cubrir || "", malla_mm: o.cubrir ? o.malla : null, ml_por_bombon: +s.ml.toFixed(2),
              stl_nombre: esSTL() ? modeloNombre.slice(0, 80) : null, stl_cara_abajo: esSTL() ? $("#stl-orient").value : null,
              stl_molde: esSTL() ? (esVela() ? "adaptada" : $("#stl-molde").value) : null, stl_triangulos: esSTL() ? modelo.n : null,
              vela_posicion: esVela() ? (velaDePie() ? "de_pie" : "tumbada") : null, vela_lado_arriba: velaDePie() ? $("#vela-arriba").value : null },
  };
  vista("progress"); progreso(0, "Enviando tu diseño…");
  try {
    const j = await api("/api/pedido", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body)});
    if (!j.ok) { vista("empty"); errores(j.errores || [j.error || "Error al enviar"]); $("#go").disabled = false; return; }
    pedidoId = j.id; t0 = Date.now();
    $("#r-unidades").value = body.unidades; $("#r-zona").value = body.zona;
    sondear();
  } catch (err) {
    vista("empty"); errores([err.message]); $("#go").disabled = false;
  }
  $("#result").scrollIntoView({behavior:"smooth", block:"start"});
});

function progreso(paso, titulo, pct) {
  $("#prog-title").textContent = titulo;
  document.querySelectorAll("#plist li").forEach(li => { const k = +li.dataset.k; li.className = k < paso ? "done" : k === paso ? "on" : ""; });
  const p = pct ?? [5, 30, 65, 90][paso];
  $("#bar").style.width = p + "%"; document.querySelector("[role=progressbar]").setAttribute("aria-valuenow", Math.round(p));
}
async function sondear() {
  clearTimeout(pollTimer);
  try {
    const j = await api(`/api/pedido/${pedidoId}`);
    if (j.estado === "en_cola") progreso(0, j.por_delante ? `En cola: ${j.por_delante} pedido(s) por delante` : "Empezando…");
    else if (j.estado === "procesando") { const s = (Date.now() - t0) / 1000; progreso(s < 15 ? 1 : s < 45 ? 2 : 3, "Creando tu molde…", Math.min(95, 15 + s * 1.1)); }
    else if (j.estado === "ok") { progreso(4, "¡Listo!", 100); mostrar(j); $("#go").disabled = false; return; }
    else { $("#err-msg").textContent = j.error || "Error desconocido"; vista("error"); $("#go").disabled = false; return; }
  } catch (err) {
    if (err.message.startsWith(CADUCADO)) { $("#err-msg").textContent = CADUCADO; vista("error"); $("#go").disabled = false; return; }
  }
  pollTimer = setTimeout(sondear, 2000);
}

// ---------------- resultado ----------------
let imgs = {};
let cajaMM = null;
function mostrar(j) {
  imgs = j.imagenes || {}; cajaMM = j.medidas_caja_mm || null;
  document.querySelectorAll(".tab").forEach(t => t.hidden = !imgs[t.dataset.img]);
  const first = document.querySelector(".tab:not([hidden])"); if (first) seleccionar(first);
  const m = j.medidas_molde_mm || [];
  $("#specs").innerHTML = [j.cavidades ? `${j.cavidades} cavidades` : "", m.length ? `Molde ${m[0]} × ${m[1]} mm` : "",
    j.presupuesto?.desglose ? `${j.presupuesto.desglose.silicona_g_por_molde} g de silicona` : ""]
    .filter(Boolean).map(t => `<span class="chip">${t}</span>`).join("");
  precio(j.presupuesto); if (j.solicitado) solicitado(); vista("ok");
}
function seleccionar(tab) {
  document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-selected", t === tab));
  const im = $("#viewer-img"); im.src = conInv(imgs[tab.dataset.img] + "?t=" + Date.now()); im.alt = "Vista previa: " + tab.textContent;
}
document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => seleccionar(t)));
const modalidad = () => document.querySelector("input[name=modalidad]:checked")?.value || "fisico";
function precio(p) {
  lastPres = p; if (!p) { $("#price").innerHTML = ""; return; }
  const sd = p.solo_diseno, digital = !!sd && modalidad() === "digital";
  if ($("#mod-fisico")) $("#mod-fisico").textContent = eur(p.total_eur) + (p.total_es_provisional ? " + envío" : "");
  if ($("#mod-digital")) $("#mod-digital").textContent = sd ? eur(sd.total_eur) : "";
  if (document.querySelector(".mods")) document.querySelector(".mods").hidden = !sd;
  document.querySelectorAll(".recalc").forEach(r => r.hidden = digital);
  if ($("#box-impresora")) { $("#box-impresora").hidden = !digital; if (digital) cabe(); }
  if (digital) {
    $("#price").innerHTML = `<tr><td>Diseño de tu molde (archivos STL)</td><td>${eur(sd.precio_eur)}</td></tr>`
      + `<tr class="sub"><td colspan="2">Pago único · imprimes la caja y cuelas la silicona tú</td></tr>`
      + `<tr><td>Gastos de pago</td><td>${eur(sd.comision_pago_eur)}</td></tr>`
      + `<tr class="total"><td>Total</td><td>${eur(sd.total_eur)}</td></tr>`;
    $("#avisos").innerHTML = `<p class="hint">Incluye las piezas de la caja de colada listas para imprimir. Te las enviamos por email cuando revisemos el diseño.</p>`;
    return;
  }
  const filas = [
    [`Diseño y caja de colada`, eur(p.precio_diseno_eur), "Pago único por diseño"],
    [`${p.unidades} × molde de silicona`, eur(p.moldes_eur), `${eur(p.precio_molde_eur)} por molde`],
    [`Envío a ${ZONA_TXT[p.zona] || p.zona}`, p.envio_eur == null ? "A calcular" : eur(p.envio_eur), null],
    ["Gastos de pago", eur(p.comision_pago_eur), null],
  ];
  $("#price").innerHTML = filas.map(([a,b,s]) => `<tr><td>${a}</td><td>${b}</td></tr>` + (s ? `<tr class="sub"><td colspan="2">${s}</td></tr>` : "")).join("")
    + `<tr class="total"><td>Total${p.total_es_provisional ? " (sin envío)" : ""}</td><td>${eur(p.total_eur)}</td></tr>`;
  const av = (p.avisos || []).filter(a => !/precios\.json/.test(a));
  if (p.total_es_provisional) av.unshift(`El envío a ${ZONA_TXT[p.zona] || "este destino"} te lo calculamos al revisar el pedido.`);
  $("#avisos").innerHTML = av.map(a => `<p class="warn">${a.replace(/</g,"&lt;")}</p>`).join("");
}
// ---------------- impresora del cliente (solo diseño) ----------------
function cama() {
  const sel = $("#impresora"); if (!sel || !sel.value) return null;
  if (sel.value === "otra") { const x = +$("#cama-x").value, y = +$("#cama-y").value; return x && y ? [x, y, 0] : null; }
  return sel.selectedOptions[0].dataset.cama.split("x").map(Number);
}
function cabe() {
  const c = cama(), out = $("#cabe"); if (!out) return null;
  if (!c || !cajaMM) { out.textContent = cajaMM ? `La caja de colada mide ${cajaMM[0]} × ${cajaMM[1]} × ${cajaMM[2]} mm.` : ""; out.className = "hint"; return null; }
  const [bx, by] = [cajaMM[0], cajaMM[1]], ok = (bx <= c[0] && by <= c[1]) || (bx <= c[1] && by <= c[0]), alto = !c[2] || cajaMM[2] <= c[2];
  out.className = "hint " + (ok && alto ? "cabe-ok" : "cabe-no");
  out.textContent = ok && alto ? `✓ La caja (${bx} × ${by} mm) cabe en tu cama de ${c[0]} × ${c[1]} mm.`
    : `✗ La caja (${bx} × ${by} mm) no cabe en tu cama de ${c[0]} × ${c[1]} mm. Reduce filas o columnas, o te la preparamos en piezas al revisarla.`;
  return ok && alto;
}
if ($("#impresora")) {
  $("#impresora").addEventListener("change", () => { $("#box-cama").hidden = $("#impresora").value !== "otra"; errores([], "#req-errors"); cabe(); });
  ["cama-x","cama-y"].forEach(id => $("#" + id).addEventListener("input", cabe));
}

let recalcTimer;
const recalc = () => { clearTimeout(recalcTimer); recalcTimer = setTimeout(async () => {
  if (!pedidoId) return; const q = new URLSearchParams({unidades: $("#r-unidades").value, zona: $("#r-zona").value});
  try { const j = await api(`/api/pedido/${pedidoId}?${q}`); if (j.estado === "ok") precio(j.presupuesto); } catch {}
}, 250); };
$("#r-unidades").addEventListener("input", recalc); $("#r-zona").addEventListener("change", () => { $("#zona").value = $("#r-zona").value; recalc(); });
$("#zona").addEventListener("change", () => { $("#r-zona").value = $("#zona").value; recalc(); });
$("#unidades").addEventListener("input", () => { $("#r-unidades").value = $("#unidades").value; recalc(); });
document.querySelectorAll("input[name=modalidad]").forEach(r => r.addEventListener("change", () => precio(lastPres)));

// ---------------- solicitud ----------------
$("#req-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nombre = $("#r-nombre").value.trim(), email = $("#r-email").value.trim(), errs = [];
  if (!nombre) errs.push({ texto: "Escribe tu nombre o el de tu empresa.", campo: "#r-nombre" });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errs.push({ texto: "Escribe un email válido, por ejemplo nombre@dominio.com.", campo: "#r-email" });
  if (modalidad() === "digital" && $("#impresora") && !cama()) errs.push({ texto: "Elige tu impresora 3D (o escribe su cama) para preparar el archivo a su medida.", campo: "#impresora" });
  if (errs.length) return erroresEnCampos(errs, "#req-errors");
  erroresEnCampos([], "#req-errors"); $("#req-go").disabled = true;
  const impresora = modalidad() === "digital" && $("#impresora") ? { modelo: $("#impresora").value === "otra" ? "Otra" : $("#impresora").value, cama_mm: cama(), cabe: cabe() } : null;
  try {
    const j = await api(`/api/pedido/${pedidoId}/solicitar`, {method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({nombre, email, telefono: $("#r-tel").value.trim(), notas: $("#r-notas").value.trim(),
        unidades: +$("#r-unidades").value, zona: $("#r-zona").value, modalidad: modalidad(), impresora,
        total_eur: modalidad() === "digital" ? lastPres?.solo_diseno?.total_eur : lastPres?.total_eur})});
    if (!j.ok) { errores(j.errores || ["No se pudo enviar"], "#req-errors"); $("#req-go").disabled = false; return; }
    solicitado();
  } catch (err) { errores([err.message], "#req-errors"); $("#req-go").disabled = false; }
});
// Si hay un logo subido y la solicitud aún no se ha enviado, avisar antes de salir (el logo no va en la URL)
let solicitudEnviada = false;
window.addEventListener("beforeunload", e => { if (img && !solicitudEnviada) { e.preventDefault(); e.returnValue = ""; } });
function solicitado() {
  solicitudEnviada = true;
  $("#request").innerHTML = `<div class="ok-box"><strong>¡Solicitud recibida!</strong><br>Revisamos tu diseño y te escribimos con la confirmación y el enlace de pago. Tu referencia: <b>${pedidoId}</b></div>`;
}

// ---------------- consulta de otros tipos de moldes ----------------
if ($("#consulta-form")) {
  const TIPOS_OK = ["vela","tarta","hielo","galleta","jabon_especial","resina_yeso","otro"];
  let refData = null, refNombre = null;
  $("#c-ref").addEventListener("change", () => {
    refData = refNombre = null; const f = $("#c-ref").files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) { erroresEnCampos([{ texto: "El archivo supera 8 MB: prueba con una foto más ligera.", campo: "#c-ref" }], "#c-errors"); $("#c-ref").value = ""; return; }
    const r = new FileReader(); r.onload = () => { refData = r.result; refNombre = f.name; }; r.readAsDataURL(f);
  });
  $("#consulta-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const tipo = $("#c-tipo").value, desc = $("#c-desc").value.trim(), nombre = $("#c-nombre").value.trim(), email = $("#c-email").value.trim(), errs = [];
    if (!TIPOS_OK.includes(tipo)) errs.push({ texto: "Elige el tipo de molde que necesitas.", campo: "#c-tipo" });
    if (desc.length < 10) errs.push({ texto: "Cuéntanos tu idea en unas palabras (al menos una frase).", campo: "#c-desc" });
    if (!nombre) errs.push({ texto: "Escribe tu nombre o el de tu empresa.", campo: "#c-nombre" });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errs.push({ texto: "Escribe un email válido, por ejemplo nombre@dominio.com.", campo: "#c-email" });
    if (errs.length) return erroresEnCampos(errs, "#c-errors");
    erroresEnCampos([], "#c-errors"); $("#c-go").disabled = true; $("#c-go").textContent = "Enviando…";
    try {
      const j = await api("/api/consulta", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo, descripcion: desc, medidas: $("#c-medidas").value.trim(), cantidad: +$("#c-cantidad").value || null,
          nombre, email, referencia_base64: refData, referencia_nombre: refNombre, linea: LINEA }) });
      if (!j.ok) throw new Error((j.errores || [j.error || "No se pudo enviar la consulta"]).join(" "));
      $("#consulta-form").innerHTML = `<div class="ok-box" role="status"><strong>¡Consulta enviada!</strong><br>Te hemos mandado una copia a ${email.replace(/</g, "&lt;")}. Te escribimos con una propuesta en cuanto la revisemos.</div>`;
    } catch (err) {
      errores([err.message], "#c-errors"); $("#c-go").disabled = false; $("#c-go").textContent = "Enviar consulta";
    }
  });
}
