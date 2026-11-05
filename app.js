import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, getDoc, getDocs, setDoc, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD7aALAi22zgXV6WzUw3VPY6OqbT4-0nDs",
  authDomain: "todotasks-proyect.firebaseapp.com",
  projectId: "todotasks-proyect",
  storageBucket: "todotasks-proyect.firebasestorage.app",
  messagingSenderId: "1017724324143",
  appId: "1:1017724324143:web:2a138fdf100913ef6239da"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

// ---------- Constantes y estado ----------
const $ = id => document.getElementById(id);
const TZ = "America/Santiago";
const TONOS = 8;
const HUES = [215, 150, 335, 265, 25, 50, 190, 165]; // matices pastel disponibles
const CATEGORIAS_INICIALES = { Universidad: 215, Personal: 335, Proyectos: 150 };
const TEMA_LOCAL = "todotasks-tema";

let uid = null;
let categorias = [];
let tareas = [];
let unsubs = [];
let tema = leerTemaLocal();
let hueNuevo = HUES[0];
// Categorías desmarcadas en la barra. Se guardan en este dispositivo para conservarlas al recargar (F5).
const OCULTAS_LOCAL = "todotasks-ocultas";
function cargarOcultas() {
  try { return new Set(JSON.parse(localStorage.getItem(OCULTAS_LOCAL)) || []); }
  catch { return new Set(); }
}
function guardarOcultas() {
  try { localStorage.setItem(OCULTAS_LOCAL, JSON.stringify([...ocultas])); } catch {}
}
let ocultas = cargarOcultas();
// Id del filtro fijo "Sin categoría" (tareas con categoriaId vacío o cuya categoría ya no existe)
const SIN_CAT = "sin-categoria";
let vista = "tareas";      // "tareas" o "papelera"

function leerTemaLocal() {
  try { return localStorage.getItem(TEMA_LOCAL) === "claro" ? "claro" : "oscuro"; }
  catch { return "oscuro"; }
}
const oscuro = () => tema === "oscuro";

// ---------- Colores ----------
// Tonos de una misma familia: mismo matiz, distinta luminosidad (más amplia que antes)
// Sin matiz (hue null, tareas sin categoría) se usa una escala de grises
function colorTono(hue, tono, esOscuro) {
  const matiz = hue ?? 0;
  const sat = hue == null ? 0 : esOscuro ? 55 : 80;
  return esOscuro
    ? `hsl(${matiz} ${sat}% ${24 + tono * 3}%)`
    : `hsl(${matiz} ${sat}% ${92 - tono * 4}%)`;
}

// Cierra los menús flotantes (tono y calendario) al hacer clic fuera de su contenedor
document.addEventListener("click", e => {
  document.querySelectorAll(".menu-flotante").forEach(m => {
    if (!m.parentElement.contains(e.target)) m.hidden = true;
  });
});

// ---------- Fechas (siempre hora de Santiago) ----------
const fmtFecha = new Intl.DateTimeFormat("es-CL", {
  timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function partesSantiago(ms) {
  const p = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).formatToParts(new Date(ms)).forEach(x => { p[x.type] = Number(x.value); });
  return p;
}

// Diferencia (ms) entre la hora de pared de Santiago y UTC en ese instante
function offsetSantiago(ms) {
  const p = partesSantiago(ms);
  const comoUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return comoUTC - Math.floor(ms / 1000) * 1000;
}

// "AAAA-MM-DDTHH:mm" escrito como hora de Santiago -> Date (instante real)
function santiagoAUTC(valor) {
  const [f, h] = valor.split("T");
  const [y, mo, d] = f.split("-").map(Number);
  const [hh, mi] = h.split(":").map(Number);
  const pared = Date.UTC(y, mo - 1, d, hh, mi);
  let utc = pared;
  for (let i = 0; i < 2; i++) utc = pared - offsetSantiago(utc);
  return new Date(utc);
}

// Date -> "AAAA-MM-DDTHH:mm" en hora de Santiago (para el input)
function aInputSantiago(date) {
  const p = partesSantiago(date.getTime());
  const z = n => String(n).padStart(2, "0");
  return `${p.year}-${z(p.month)}-${z(p.day)}T${z(p.hour)}:${z(p.minute)}`;
}

function toDate(v) {
  if (!v) return null;
  return typeof v.toDate === "function" ? v.toDate() : new Date(v);
}

function msDe(v) {
  return v && typeof v.toMillis === "function" ? v.toMillis() : Date.now();
}

// ---------- Helpers de DOM ----------
function el(tag, clase, texto) {
  const n = document.createElement(tag);
  if (clase) n.className = clase;
  if (texto !== undefined) n.textContent = texto;
  return n;
}

const alertar = e => alert("Error: " + e.message);

function swatches(hueActivo, alElegir) {
  const cont = el("div", "swatches");
  HUES.forEach(h => {
    const b = el("button", "swatch");
    b.type = "button";
    b.style.background = colorTono(h, 0, oscuro());
    b.title = "Elegir color";
    if (h === hueActivo) b.classList.add("activo");
    b.onclick = () => alElegir(h);
    cont.appendChild(b);
  });
  return cont;
}

// ---------- Referencias a Firestore (todo dentro de usuarios/{uid}) ----------
const colCat = () => collection(db, "usuarios", uid, "categorias");
const colTar = () => collection(db, "usuarios", uid, "tareas");
const refCat = id => doc(db, "usuarios", uid, "categorias", id);
const refTarea = id => doc(db, "usuarios", uid, "tareas", id);
const refPrefs = () => doc(db, "usuarios", uid, "ajustes", "prefs");

// ---------- Tema ----------
function aplicarTema(t) {
  tema = t;
  document.documentElement.dataset.tema = t;
  try { localStorage.setItem(TEMA_LOCAL, t); } catch {}
  $("selector-tema").value = t;
  render();
}

function elegirTema(t) {
  aplicarTema(t);
  if (uid) setDoc(refPrefs(), { tema: t }, { merge: true }).catch(alertar);
}
$("selector-tema").onchange = e => elegirTema(e.target.value);

function alternarSeccion(contId, btnId, nombre) {
  const c = $(contId);
  c.hidden = !c.hidden;
  const b = $(btnId);
  b.textContent = (c.hidden ? "▸ " : "▾ ") + nombre;
  b.setAttribute("aria-expanded", String(!c.hidden));
}
$("btn-sec-categorias").onclick = () => alternarSeccion("contenido-categorias", "btn-sec-categorias", "Categorías");
$("btn-sec-config").onclick = () => alternarSeccion("contenido-config", "btn-sec-config", "Configuración");
$("btn-sec-avanzada").onclick = () => alternarSeccion("contenido-avanzada", "btn-sec-avanzada", "Avanzada");

// ---------- Confirmación al eliminar (preferencias en ajustes/prefs) ----------
const prefs = { confirmarTarea: true, confirmarAnotacion: true }; // true = pregunta antes de eliminar

function pintarAvanzada() {
  $("chk-conf-tarea").checked = prefs.confirmarTarea;
  $("chk-conf-anot").checked = prefs.confirmarAnotacion;
}

function guardarPref(clave, valor) {
  prefs[clave] = valor;
  pintarAvanzada();
  if (uid) setDoc(refPrefs(), { [clave]: valor }, { merge: true }).catch(alertar);
}
$("chk-conf-tarea").onchange = e => guardarPref("confirmarTarea", e.target.checked);
$("chk-conf-anot").onchange = e => guardarPref("confirmarAnotacion", e.target.checked);

// Diálogo de confirmación propio. "clave" es la preferencia que permite no volver a preguntar (null = siempre pregunta).
function confirmar(mensaje, clave, textoBoton = "Eliminar") {
  if (clave && prefs[clave] === false) return Promise.resolve(true);
  return new Promise(resolve => {
    const dlg = $("dlg-confirmar");
    $("confirmar-texto").textContent = mensaje;
    $("confirmar-ok").textContent = textoBoton;
    $("confirmar-no-mas").checked = false;
    $("confirmar-opcion").hidden = !clave;
    dlg.returnValue = "";
    dlg.onclose = () => {
      const acepto = dlg.returnValue === "ok";
      if (acepto && clave && $("confirmar-no-mas").checked) guardarPref(clave, false);
      resolve(acepto);
    };
    dlg.showModal();
  });
}

// ---------- Sesión ----------
$("btn-login").onclick = () => signInWithPopup(auth, provider).catch(e => alert(e.message));

onAuthStateChanged(auth, user => {
  $("pantalla-login").hidden = !!user;
  $("pantalla-app").hidden = !user;
  $("btn-menu").hidden = !user;
  unsubs.forEach(f => f());
  unsubs = [];
  if (user) {
    uid = user.uid;
    iniciarDatos();
  } else {
    uid = null;
    categorias = [];
    tareas = [];
    render();
  }
});

function iniciarDatos() {
  unsubs.push(onSnapshot(refPrefs(), s => {
    const d = s.data() || {};
    prefs.confirmarTarea = d.confirmarTarea !== false;
    prefs.confirmarAnotacion = d.confirmarAnotacion !== false;
    pintarAvanzada();
    const t = d.tema;
    if (t) {
      if (t !== tema) aplicarTema(t);
    } else {
      setDoc(refPrefs(), { tema }, { merge: true }).catch(alertar);
    }
  }, alertar));

  unsubs.push(onSnapshot(colCat(), snap => {
    categorias = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  }, alertar));

  unsubs.push(onSnapshot(colTar(), snap => {
    tareas = snap.docs.map(d => {
      const v = d.data();
      return { id: d.id, ...v, deadline: toDate(v.deadline) };
    });
    render();
  }, alertar));

  migrar().catch(e => alert("Error al migrar tus datos anteriores: " + e.message));
}

// Copia las tareas antiguas (colección "tareas" en la raíz) a usuarios/{uid}, una sola vez
async function migrar() {
  const pref = await getDoc(refPrefs());
  if (pref.data()?.migrado) return;

  const catsSnap = await getDocs(colCat());
  const idPorNombre = {};
  catsSnap.forEach(d => { idPorNombre[d.data().nombre] = d.id; });

  const crear = async nombre => {
    if (!idPorNombre[nombre]) {
      const hue = CATEGORIAS_INICIALES[nombre] ?? HUES[Object.keys(idPorNombre).length % HUES.length];
      const r = await addDoc(colCat(), { nombre, hue, eliminada: false, creada: serverTimestamp() });
      idPorNombre[nombre] = r.id;
    }
    return idPorNombre[nombre];
  };

  if (catsSnap.empty) {
    for (const nombre of Object.keys(CATEGORIAS_INICIALES)) await crear(nombre);
  }

  const viejas = await getDocs(collection(db, "tareas"));
  for (const d of viejas.docs) {
    const v = d.data();
    const categoriaId = await crear(v.categoria || "Personal");
    await addDoc(colTar(), {
      titulo: v.titulo || "",
      categoriaId,
      tono: 0,
      hecha: !!v.hecha,
      creada: v.creada ?? serverTimestamp(),
      deadline: null,
      anotaciones: v.anotaciones || []
    });
  }

  await setDoc(refPrefs(), { migrado: true }, { merge: true });
}

// ---------- Crear tarea ----------
$("form-tarea").onsubmit = e => {
  e.preventDefault();
  try {
    const categoriaId = $("categoria").value; // vacío = "Sin categoría"
    const valorDeadline = $("deadline").value;
    // Sin await: la promesa de Firestore solo se resuelve al confirmar el servidor y con mala red se cuelga.
    // La tarea aparece igual al instante por el listener (escritura local).
    addDoc(colTar(), {
      titulo: $("titulo").value.trim(),
      categoriaId,
      tono: 0,
      hecha: false,
      creada: serverTimestamp(),
      deadline: valorDeadline ? santiagoAUTC(valorDeadline) : null,
      anotaciones: []
    }).catch(alertar);
    e.target.reset();
  } catch (err) {
    alertar(err);
  }
};

$("orden").onchange = () => renderVista();

// ---------- Barra lateral y diálogos ----------
$("chk-todas").onchange = () => {
  const marcar = $("chk-todas").checked;
  ocultas = new Set(marcar ? [] : idsFiltro());
  guardarOcultas();
  vista = "tareas";
  render();
};
$("nav-papelera").onclick = () => { vista = "papelera"; render(); };
$("titulo-app").onclick = () => { ocultas = new Set(); guardarOcultas(); vista = "tareas"; render(); };
$("btn-menu").onclick = e => {
  e.stopPropagation();
  const c = $("contenido-barra");
  c.hidden = !c.hidden;
};

// En celular la barra empieza cerrada y se abre encima del contenido; en computador empieza abierta
const celular = window.matchMedia("(max-width: 700px)");
$("contenido-barra").hidden = celular.matches;
// En celular, tocar fuera de la barra la cierra
document.addEventListener("click", e => {
  if (celular.matches && !$("contenido-barra").hidden && !e.target.closest(".barra")) {
    $("contenido-barra").hidden = true;
  }
});
$("btn-crear-cat").onclick = () => { renderFormCategoria(); $("dlg-crear").showModal(); };
$("btn-cancelar-cat").onclick = () => $("dlg-crear").close();

// ---------- Crear categoría ----------
$("form-categoria").onsubmit = async e => {
  e.preventDefault();
  const nombre = $("cat-nombre").value.trim();
  if (!nombre) return;
  await addDoc(colCat(), {
    nombre,
    hue: hueNuevo,
    eliminada: false,
    creada: serverTimestamp()
  }).catch(alertar);
  e.target.reset();
  $("dlg-crear").close();
};

// ---------- Render ----------
function render() {
  renderNav();
  renderSelectCategorias();
  renderFormCategoria();
  renderVista();
}

const porAntiguedad = (a, b) => msDe(a.creada) - msDe(b.creada);
const categoriasActivas = () => categorias.filter(c => !c.eliminada).sort(porAntiguedad);
// Ids de todos los filtros de la barra: "Sin categoría" y las categorías activas
const idsFiltro = () => [SIN_CAT, ...categoriasActivas().map(c => c.id)];

// Una tarea se muestra si su categoría está marcada (sin categoría: si "Sin categoría" lo está) y no está en papelera
function esVisible(t) {
  const c = categorias.find(x => x.id === t.categoriaId);
  if (!c) return !ocultas.has(SIN_CAT);
  if (c.eliminada) return false;
  return !ocultas.has(c.id);
}

// Fila fija "Sin categoría": no se puede renombrar, cambiar de color ni eliminar
function filaSinCategoria() {
  const pendientes = tareas.filter(t => !categorias.some(c => c.id === t.categoriaId) && !t.hecha).length;
  const fila = el("div", "nav-item-cat");
  const lbl = el("label", "nav-item");
  const cb = el("input");
  cb.type = "checkbox";
  cb.checked = !ocultas.has(SIN_CAT);
  cb.onchange = () => {
    if (cb.checked) ocultas.delete(SIN_CAT); else ocultas.add(SIN_CAT);
    guardarOcultas();
    vista = "tareas";
    render();
  };
  const punto = el("span", "punto");
  punto.style.background = colorTono(null, 2, oscuro());
  lbl.append(cb, punto, el("span", "nombre", "Sin categoría"), el("span", "conteo", String(pendientes)));
  fila.append(lbl, el("span", "menu-espacio"));
  return fila;
}

function renderNav() {
  const ids = idsFiltro();
  const visibles = ids.filter(id => !ocultas.has(id));

  const chk = $("chk-todas");
  chk.checked = visibles.length === ids.length;
  chk.indeterminate = visibles.length > 0 && visibles.length < ids.length;
  $("cnt-todas").textContent = String(tareas.filter(t => !t.hecha && esVisible(t)).length);

  const nav = $("nav-categorias");
  nav.innerHTML = "";
  nav.appendChild(filaSinCategoria());
  categoriasActivas().forEach(c => {
    const pendientes = tareas.filter(t => t.categoriaId === c.id && !t.hecha).length;
    const fila = el("div", "nav-item-cat");
    const lbl = el("label", "nav-item");
    const cb = el("input");
    cb.type = "checkbox";
    cb.checked = !ocultas.has(c.id);
    cb.onchange = () => {
      if (cb.checked) ocultas.delete(c.id); else ocultas.add(c.id);
      guardarOcultas();
      vista = "tareas";
      render();
    };
    const punto = el("span", "punto");
    punto.style.background = colorTono(c.hue, 2, oscuro());
    lbl.append(cb, punto, el("span", "nombre", c.nombre), el("span", "conteo", String(pendientes)));
    fila.append(lbl, menuCategoria(c));
    nav.appendChild(fila);
  });

  const eliminadas = categorias.filter(c => c.eliminada).length;
  $("cnt-papelera").textContent = String(eliminadas);
  $("nav-papelera").classList.toggle("activo", vista === "papelera");
}

function renderSelectCategorias() {
  const sel = $("categoria");
  const previa = sel.value;
  sel.innerHTML = "";
  const sin = el("option", "", "Sin categoría");
  sin.value = "";
  sel.appendChild(sin);
  categoriasActivas().forEach(c => {
    const o = el("option", "", c.nombre);
    o.value = c.id;
    sel.appendChild(o);
  });
  if ([...sel.options].some(o => o.value === previa)) sel.value = previa;
}

// Botón de tres puntos con un menú desplegable; "items" son las opciones del menú
function botonMenu(titulo, items) {
  const wrap = el("div", "menu-wrap");
  const btn = botonIcono(ICONO_PUNTOS, "menu-btn", titulo);
  const menu = el("div", "menu-flotante menu-lista");
  menu.hidden = true;
  menu.append(...items);
  btn.onclick = e => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  };
  wrap.append(btn, menu);
  return wrap;
}

// Opción que muestra un panel y oculta los demás paneles del mismo menú
function opcionPanel(texto, panel, paneles) {
  const op = el("button", "menu-op", texto);
  op.type = "button";
  op.onclick = () => {
    const abrir = panel.hidden;
    paneles.forEach(p => { p.hidden = true; });
    panel.hidden = !abrir;
  };
  return op;
}

// Opción que ejecuta una acción al tocarla
function opcionAccion(texto, accion, clase) {
  const op = el("button", clase ? "menu-op " + clase : "menu-op", texto);
  op.type = "button";
  op.onclick = accion;
  return op;
}

// Menú de tres puntos de una categoría: cambiar color, cambiar nombre, eliminar
function menuCategoria(c) {
  const panelColor = el("div", "menu-panel");
  panelColor.hidden = true;
  panelColor.appendChild(swatches(c.hue, h => updateDoc(refCat(c.id), { hue: h }).catch(alertar)));

  const panelNombre = el("div", "menu-panel");
  panelNombre.hidden = true;
  const nombre = el("input");
  nombre.type = "text";
  nombre.maxLength = 30;
  nombre.value = c.nombre;
  nombre.onchange = () => {
    const v = nombre.value.trim();
    if (!v) { nombre.value = c.nombre; return; }
    updateDoc(refCat(c.id), { nombre: v }).catch(alertar);
  };
  panelNombre.appendChild(nombre);

  const paneles = [panelColor, panelNombre];
  const n = tareas.filter(t => t.categoriaId === c.id).length;
  return botonMenu("Opciones de la categoría", [
    opcionPanel("Cambiar color", panelColor, paneles),
    panelColor,
    opcionPanel("Cambiar nombre", panelNombre, paneles),
    panelNombre,
    opcionAccion("Eliminar", async () => {
      let msg = `¿Mover "${c.nombre}" a la papelera?`;
      if (n) msg += `\nSus ${n} tarea(s) quedarán en la papelera junto con la categoría.`;
      if (await confirmar(msg, null, "Mover a la papelera")) updateDoc(refCat(c.id), { eliminada: true }).catch(alertar);
    }, "peligro-txt")
  ]);
}

// Fila de una categoría en la papelera (vista Papelera)
function filaPapelera(c) {
  const fila = el("div", "cat-fila");
  fila.appendChild(el("span", "nombre-papelera", c.nombre));

  const restaurar = el("button", "", "Restaurar");
  restaurar.onclick = () => updateDoc(refCat(c.id), { eliminada: false }).catch(alertar);

  const eliminar = el("button", "peligro pequeno", "Eliminar definitivamente");
  eliminar.onclick = async () => {
    const n = tareas.filter(t => t.categoriaId === c.id).length;
    let msg = `¿Eliminar definitivamente "${c.nombre}"? No se puede deshacer.`;
    if (n) msg += `\nSus ${n} tarea(s) quedarán sin categoría.`;
    if (await confirmar(msg, null, "Eliminar definitivamente")) deleteDoc(refCat(c.id)).catch(alertar);
  };

  fila.append(restaurar, eliminar);
  return fila;
}

function renderFormCategoria() {
  const cont = $("cat-swatches");
  cont.innerHTML = "";
  cont.appendChild(swatches(hueNuevo, h => { hueNuevo = h; renderFormCategoria(); }));
}

// Orden: la más próxima arriba; sin deadline al final
const porDeadline = (a, b) => {
  if (!a.deadline && !b.deadline) return 0;
  if (!a.deadline) return 1;
  if (!b.deadline) return -1;
  return a.deadline - b.deadline;
};

function renderVista() {
  const enPapelera = vista === "papelera";
  $("form-tarea").hidden = enPapelera;
  $("barra-orden").hidden = enPapelera;
  const lista = $("lista");
  lista.innerHTML = "";

  if (enPapelera) {
    $("titulo-vista").textContent = "Papelera";
    const eliminadas = categorias.filter(c => c.eliminada).sort(porAntiguedad);
    if (eliminadas.length === 0) {
      lista.appendChild(el("p", "muted vacio", "La papelera está vacía."));
      return;
    }
    const bloque = el("div", "papelera-cats");
    eliminadas.forEach(c => bloque.appendChild(filaPapelera(c)));
    lista.appendChild(bloque);

    const ids = new Set(eliminadas.map(c => c.id));
    const enPapeleraTareas = tareas.filter(t => ids.has(t.categoriaId)).sort(porDeadline);
    if (enPapeleraTareas.length === 0) {
      lista.appendChild(el("p", "muted", "Estas categorías no tienen tareas."));
    }
    enPapeleraTareas.forEach(t => lista.appendChild(crearTarjeta(t)));
    return;
  }

  const ids = idsFiltro();
  const visibles = ids.filter(id => !ocultas.has(id));
  if (visibles.length === ids.length) {
    $("titulo-vista").textContent = "Todas las tareas";
  } else if (visibles.length === 0) {
    $("titulo-vista").textContent = "Ninguna categoría marcada";
  } else {
    $("titulo-vista").textContent = "Categorías seleccionadas";
  }

  const orden = $("orden").value;
  const mostrar = tareas.filter(esVisible).sort(
    orden === "deadline" ? porDeadline : (a, b) => msDe(b.creada) - msDe(a.creada)
  );
  if (mostrar.length === 0) {
    lista.appendChild(el("p", "muted vacio", "No hay tareas para mostrar."));
    return;
  }
  mostrar.forEach(t => lista.appendChild(crearTarjeta(t)));
}

// Iconos SVG en línea (sin emojis)
const ICONO_PUNTOS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

// Botón que solo muestra un icono SVG
function botonIcono(svg, clase, titulo) {
  const b = el("button", clase);
  b.type = "button";
  b.title = titulo;
  b.innerHTML = svg;
  return b;
}

// Círculo con el tono actual; al hacer clic despliega la gama de colores
function selectorTono(cat, tono, ref) {
  const wrap = el("div", "tono-wrap");
  const btn = el("button", "tono-btn", "*");
  btn.type = "button";
  btn.title = "Tono de la tarea";
  btn.style.background = colorTono(cat.hue, tono, oscuro());

  const menu = el("div", "menu-flotante tono-menu");
  menu.hidden = true;
  for (let i = 0; i < TONOS; i++) {
    const op = el("button", i === tono ? "tono-op actual" : "tono-op");
    op.type = "button";
    op.style.background = colorTono(cat.hue, i, oscuro());
    op.onclick = () => {
      if (i !== tono) updateDoc(ref, { tono: i }).catch(alertar);
    };
    menu.appendChild(op);
  }

  btn.onclick = e => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  };

  wrap.append(btn, menu);
  return wrap;
}

// Panel de deadline dentro del menú de la tarea: elegir fecha o quitarla
function panelFecha(t, ref) {
  const panel = el("div", "menu-panel");
  panel.hidden = true;
  const elegir = el("label", "menu-op", "Elegir fecha y hora");
  const inp = el("input", "overlay-fecha");
  inp.type = "datetime-local";
  inp.title = "Deadline (hora de Santiago)";
  inp.value = t.deadline ? aInputSantiago(t.deadline) : "";
  inp.onchange = () => {
    updateDoc(ref, { deadline: inp.value ? santiagoAUTC(inp.value) : null }).catch(alertar);
  };
  elegir.appendChild(inp);
  panel.appendChild(elegir);
  if (t.deadline) {
    panel.appendChild(opcionAccion("Quitar deadline", () => updateDoc(ref, { deadline: null }).catch(alertar)));
  }
  return panel;
}

// Menú de tres puntos de la tarea: nombre, color, deadline y eliminar
function menuTarea(t, cat, tono, ref) {
  const panelNombre = el("div", "menu-panel");
  panelNombre.hidden = true;
  const nombre = el("input");
  nombre.type = "text";
  nombre.maxLength = 200;
  nombre.value = t.titulo;
  nombre.onchange = () => {
    const v = nombre.value.trim();
    if (!v) { nombre.value = t.titulo; return; }
    updateDoc(ref, { titulo: v }).catch(alertar);
  };
  panelNombre.appendChild(nombre);

  // Sin categoría no tiene matiz: sus tonos son grises (hue null)
  const hue = cat ? cat.hue : null;
  const panelColor = el("div", "menu-panel");
  panelColor.hidden = true;
  const grilla = el("div", "tono-grid");
  for (let i = 0; i < TONOS; i++) {
    const op = el("button", i === tono ? "tono-op actual" : "tono-op");
    op.type = "button";
    op.style.background = colorTono(hue, i, oscuro());
    op.onclick = () => {
      if (i !== tono) updateDoc(ref, { tono: i }).catch(alertar);
    };
    grilla.appendChild(op);
  }
  panelColor.appendChild(grilla);

  // Mover la tarea a otra categoría (o a "Sin categoría", con id vacío)
  const panelCategoria = el("div", "menu-panel");
  panelCategoria.hidden = true;
  const actualId = cat ? cat.id : "";
  [{ id: "", nombre: "Sin categoría" }, ...categoriasActivas()].forEach(c => {
    const b = el("button", c.id === actualId ? "menu-op actual" : "menu-op", c.nombre);
    b.type = "button";
    b.onclick = () => {
      if (c.id !== actualId) updateDoc(ref, { categoriaId: c.id }).catch(alertar);
    };
    panelCategoria.appendChild(b);
  });

  const panelDeadline = panelFecha(t, ref);
  const paneles = [panelNombre, panelCategoria, panelColor, panelDeadline];
  const items = [
    opcionPanel("Cambiar nombre", panelNombre, paneles),
    panelNombre,
    opcionPanel("Cambiar categoría", panelCategoria, paneles),
    panelCategoria,
    opcionPanel("Cambiar color", panelColor, paneles),
    panelColor
  ];
  items.push(
    opcionPanel("Cambiar deadline", panelDeadline, paneles),
    panelDeadline,
    opcionAccion("Eliminar", async () => {
      if (await confirmar("¿Eliminar esta tarea?", "confirmarTarea")) deleteDoc(ref).catch(alertar);
    }, "peligro-txt")
  );
  return botonMenu("Opciones de la tarea", items);
}

// Tareas con las anotaciones desplegadas (se recuerda mientras la página esté abierta)
const anotacionesAbiertas = new Set();

// Una anotación con su menú de tres puntos: modificar o eliminar (con confirmación)
function filaAnotacion(ref, notas, i) {
  const a = notas[i];
  const fila = el("div", "anotacion" + (a.hecha ? " hecha" : ""));

  // Casilla para marcar la anotación como lista (se tacha, como las tareas)
  const check = el("input");
  check.type = "checkbox";
  check.checked = !!a.hecha;
  check.onchange = () => {
    const nuevas = notas.map((n, j) => (j === i ? { ...n, hecha: check.checked } : n));
    updateDoc(ref, { anotaciones: nuevas }).catch(alertar);
  };
  fila.append(check, el("span", "anot-texto", a.texto));

  const panelTexto = el("div", "menu-panel");
  panelTexto.hidden = true;
  const texto = el("input");
  texto.type = "text";
  texto.value = a.texto;
  texto.onchange = () => {
    const v = texto.value.trim();
    if (!v) { texto.value = a.texto; return; }
    const nuevas = notas.map((n, j) => (j === i ? { ...n, texto: v } : n));
    updateDoc(ref, { anotaciones: nuevas }).catch(alertar);
  };
  panelTexto.appendChild(texto);

  fila.appendChild(botonMenu("Opciones de la anotación", [
    opcionPanel("Modificar", panelTexto, [panelTexto]),
    panelTexto,
    opcionAccion("Eliminar", async () => {
      if (!(await confirmar("¿Eliminar esta anotación?", "confirmarAnotacion"))) return;
      // El diálogo es asíncrono: se vuelve a leer la tarea para no pisar cambios hechos mientras tanto
      const actuales = tareas.find(x => x.id === ref.id)?.anotaciones || notas;
      const idx = actuales.findIndex(n => n.texto === a.texto && n.fecha === a.fecha);
      if (idx >= 0) updateDoc(ref, { anotaciones: actuales.filter((_, j) => j !== idx) }).catch(alertar);
    }, "peligro-txt")
  ]));
  return fila;
}

function crearTarjeta(t) {
  const ref = refTarea(t.id);
  const cat = categorias.find(c => c.id === t.categoriaId);
  const tono = t.tono ?? 0;
  const vencida = !!t.deadline && !t.hecha && t.deadline < new Date();

  const card = el("div", "tarea" + (t.hecha ? " hecha" : "") + (vencida ? " vencida" : ""));
  card.style.setProperty("--tarea-bg", colorTono(cat ? cat.hue : null, tono, oscuro()));

  // Fila del nombre: casilla, título con su círculo de tono, categoría, vence y menú de tres puntos
  const top = el("div", "tarea-top");
  const check = el("input");
  check.type = "checkbox";
  check.checked = !!t.hecha;
  check.onchange = () => updateDoc(ref, { hecha: check.checked }).catch(alertar);

  const titulo = el("span", "titulo", t.titulo);
  const filaNombre = el("div", "titulo-fila");
  filaNombre.appendChild(titulo);
  filaNombre.appendChild(selectorTono({ hue: cat ? cat.hue : null }, tono, ref));

  let badgeTexto = "Sin categoría";
  if (cat) badgeTexto = cat.nombre + (cat.eliminada ? " (papelera)" : "");
  const badge = el("span", "categoria" + (cat ? "" : " sin"), badgeTexto);

  const txtFecha = t.deadline
    ? (vencida ? "Vencida: " : "Vence: ") + fmtFecha.format(t.deadline) + " hrs"
    : "Sin deadline";
  const vence = el("span", "vence" + (vencida ? " vencida-txt" : ""), txtFecha);

  const bloqueTitulo = el("div", "titulo-bloque");
  bloqueTitulo.append(filaNombre, badge, vence);

  top.append(check, bloqueTitulo, menuTarea(t, cat, tono, ref));
  card.appendChild(top);

  // Anotaciones plegables: el botón muestra u oculta la lista y el formulario
  const notas = t.anotaciones || [];
  const panelAnot = el("div", "anot-panel");
  panelAnot.hidden = !anotacionesAbiertas.has(t.id);
  const toggle = el("button", "anot-toggle");
  toggle.type = "button";
  const pintarToggle = () => {
    const visible = !panelAnot.hidden;
    toggle.textContent = (visible ? "▾ " : "▸ ") + "Anotaciones (" + notas.length + ")";
    toggle.setAttribute("aria-expanded", String(visible));
  };
  pintarToggle();
  toggle.onclick = () => {
    panelAnot.hidden = !panelAnot.hidden;
    if (panelAnot.hidden) anotacionesAbiertas.delete(t.id); else anotacionesAbiertas.add(t.id);
    pintarToggle();
  };

  notas.forEach((_, i) => panelAnot.appendChild(filaAnotacion(ref, notas, i)));

  // Agregar anotación
  const form = el("form", "nueva-anotacion");
  const input = el("input");
  input.placeholder = "Agregar anotación";
  input.required = true;
  const btn = el("button", "", "+");
  btn.type = "submit";
  form.append(input, btn);
  form.onsubmit = e => {
    e.preventDefault();
    updateDoc(ref, {
      anotaciones: [...notas, { texto: input.value.trim(), fecha: new Date().toISOString() }]
    }).catch(alertar);
  };
  panelAnot.appendChild(form);

  card.append(toggle, panelAnot);
  return card;
}

// Aplica el tema guardado en este dispositivo antes de que llegue Firestore
aplicarTema(tema);
