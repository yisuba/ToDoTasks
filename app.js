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
let vista = "tareas";      // "tareas", "completadas" o "papelera"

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

// Color de un tono en formato #rrggbb (el selector de color nativo solo entiende ese formato)
function tonoHex(hue, tono, esOscuro) {
  const h = hue ?? 0;
  const s = (hue == null ? 0 : esOscuro ? 55 : 80) / 100;
  const l = (esOscuro ? 24 + tono * 3 : 92 - tono * 4) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = n => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Texto negro o blanco, el que mejor contraste tenga sobre un color #rrggbb
function textoSobre(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#111" : "#fff";
}

// Cierra todos los menús flotantes (color, tres puntos), salvo el indicado
function cerrarMenus(excepto) {
  document.querySelectorAll(".menu-flotante").forEach(m => { if (m !== excepto) m.hidden = true; });
}

// Panel "Repetir" que debe seguir abierto tras volver a dibujar (para marcar varios días seguidos)
let reabrirRepetir = null;

// Al hacer clic fuera de un menú flotante, se cierra
document.addEventListener("click", e => {
  document.querySelectorAll(".menu-flotante").forEach(m => {
    if (!m.parentElement.contains(e.target)) m.hidden = true;
  });
  if (!e.target.closest(".menu-wrap")) reabrirRepetir = null;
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

// ---------- Días en hora de Santiago (claves "AAAA-MM-DD") ----------
// Las cuentas de días se hacen con el mediodía UTC de cada fecha, así el cambio de horario no corre los días.
const z2 = n => String(n).padStart(2, "0");
function claveDia(ms) {
  const p = partesSantiago(ms);
  return `${p.year}-${z2(p.month)}-${z2(p.day)}`;
}
const mediodia = clave => {
  const [y, m, d] = clave.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12);
};
function sumarDias(clave, n) {
  const f = new Date(mediodia(clave) + n * 86400000);
  return `${f.getUTCFullYear()}-${z2(f.getUTCMonth() + 1)}-${z2(f.getUTCDate())}`;
}
const diaSemana = clave => new Date(mediodia(clave)).getUTCDay(); // 0 = domingo
const inicioDia = clave => santiagoAUTC(clave + "T00:00").getTime();
const fmtDiaCorto = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const textoDia = clave => fmtDiaCorto.format(new Date(mediodia(clave)));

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
  $("sw-tema").setAttribute("aria-checked", String(t === "oscuro"));
  render();
}

function elegirTema(t) {
  aplicarTema(t);
  if (uid) setDoc(refPrefs(), { tema: t }, { merge: true }).catch(alertar);
}
// Interruptor de tema: un solo toque alterna entre oscuro y claro
$("sw-tema").onclick = () => elegirTema(oscuro() ? "claro" : "oscuro");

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
// confirmarTarea / confirmarAnotacion: true = pregunta antes de eliminar. espectro: true = color libre en vez de 8 tonos.
// descriptivo: true = cada tarea muestra el nombre de su categoría (por defecto la identifica solo el color).
const prefs = { confirmarTarea: true, confirmarAnotacion: true, espectro: false, descriptivo: false };

function pintarAvanzada() {
  $("chk-conf-tarea").checked = prefs.confirmarTarea;
  $("chk-conf-anot").checked = prefs.confirmarAnotacion;
  $("chk-espectro").checked = prefs.espectro;
  $("sw-descriptivo").setAttribute("aria-checked", String(prefs.descriptivo));
}

function guardarPref(clave, valor) {
  prefs[clave] = valor;
  pintarAvanzada();
  if (clave === "espectro" || clave === "descriptivo") render();
  if (uid) setDoc(refPrefs(), { [clave]: valor }, { merge: true }).catch(alertar);
}
$("chk-conf-tarea").onchange = e => guardarPref("confirmarTarea", e.target.checked);
$("chk-conf-anot").onchange = e => guardarPref("confirmarAnotacion", e.target.checked);
$("chk-espectro").onchange = e => guardarPref("espectro", e.target.checked);
$("sw-descriptivo").onclick = () => guardarPref("descriptivo", !prefs.descriptivo);

// Diálogo de confirmación propio. "clave" es la preferencia que permite no volver a preguntar (null = siempre pregunta).
function confirmar(mensaje, clave, textoBoton = "Eliminar") {
  if (clave && prefs[clave] === false) return Promise.resolve(true);
  return new Promise(resolve => {
    const dlg = $("dlg-confirmar");
    $("confirmar-texto").textContent = mensaje;
    $("confirmar-ok").textContent = textoBoton;
    $("confirmar-no-mas").checked = false;
    $("confirmar-opcion").hidden = !clave;
    // Los botones resuelven directamente (sin esperar el evento "close") y Esc cuenta como cancelar
    const terminar = acepto => {
      dlg.close();
      if (acepto && clave && $("confirmar-no-mas").checked) guardarPref(clave, false);
      resolve(acepto);
    };
    $("confirmar-ok").onclick = () => terminar(true);
    $("confirmar-cancelar").onclick = () => terminar(false);
    dlg.oncancel = e => {
      e.preventDefault();
      terminar(false);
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
    const cambioVista = prefs.espectro !== (d.espectro === true) || prefs.descriptivo !== (d.descriptivo === true);
    prefs.espectro = d.espectro === true;
    prefs.descriptivo = d.descriptivo === true;
    pintarAvanzada();
    if (cambioVista) render();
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
      return { id: d.id, ...v, deadline: toDate(v.deadline), completada: toDate(v.completada), cronoInicio: toDate(v.cronoInicio) };
    });
    revisarRecurrentes();
    sincronizarCompletadas();
    programarArchivo();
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

// ---------- Completadas ----------
// Una tarea está completa si está hecha y todas sus anotaciones también.
// Al quedar completa se guarda la fecha en "completada"; si se desmarca algo, se borra.
// Pasada una hora desde esa fecha, la tarea sale de la lista normal y se ve en la vista "Completadas".
const PLAZO_COMPLETADAS = 60 * 60 * 1000;
const estaCompleta = t => !!t.hecha && (t.anotaciones || []).every(a => a.hecha);
const archivada = t => !!t.completada && Date.now() - t.completada.getTime() >= PLAZO_COMPLETADAS;

// Pone o quita la fecha de completado según el estado actual. Usa la hora del dispositivo
// (no serverTimestamp), para que la escritura local ya traiga la fecha y no se repita.
// En las recurrentes, además anota el día en "historial" (sirve para la racha y el resumen semanal).
function sincronizarCompletadas() {
  for (const t of tareas) {
    const completa = estaCompleta(t);
    if (completa && !t.completada) {
      t.completada = new Date();
      const cambios = { completada: t.completada };
      if (esRecurrente(t)) {
        t.historial = [...new Set([...(t.historial || []), claveDia(t.completada.getTime())])].sort();
        cambios.historial = t.historial;
      }
      updateDoc(refTarea(t.id), cambios).catch(alertar);
    } else if (!completa && t.completada) {
      const cambios = { completada: null };
      if ((t.historial || []).length) {
        const dia = claveDia(t.completada.getTime());
        t.historial = t.historial.filter(k => k !== dia);
        cambios.historial = t.historial;
      }
      t.completada = null;
      updateDoc(refTarea(t.id), cambios).catch(alertar);
    }
  }
}

// ---------- Recurrentes y hábitos ----------
// "repetir" guarda los días de la semana en que toca la tarea (0 = domingo ... 6 = sábado). Vacío = no se repite.
// Al completarla pasa a Completadas (después de la hora de siempre) y a las 00:00 del día que vuelve a tocar
// queda pendiente otra vez: se desmarca, se desmarcan sus anotaciones y su deadline pasa a ese día.
const DIAS = [
  { n: 1, letra: "L", nombre: "lun" }, { n: 2, letra: "M", nombre: "mar" }, { n: 3, letra: "X", nombre: "mié" },
  { n: 4, letra: "J", nombre: "jue" }, { n: 5, letra: "V", nombre: "vie" }, { n: 6, letra: "S", nombre: "sáb" },
  { n: 0, letra: "D", nombre: "dom" }
];
const repeticion = t => (Array.isArray(t.repetir) ? t.repetir : []);
const esRecurrente = t => repeticion(t).length > 0;
const tocaEl = (t, clave) => repeticion(t).includes(diaSemana(clave));

// Primer día después de "clave" en que vuelve a tocar la tarea
function proximoDia(t, clave) {
  for (let i = 1; i <= 7; i++) {
    const c = sumarDias(clave, i);
    if (tocaEl(t, c)) return c;
  }
  return null;
}

function textoRepetir(t) {
  const dias = repeticion(t);
  if (dias.length === 7) return "Todos los días";
  if (dias.length === 5 && [1, 2, 3, 4, 5].every(d => dias.includes(d))) return "Lunes a viernes";
  return DIAS.filter(d => dias.includes(d.n)).map(d => d.nombre).join(", ");
}

// Racha: días seguidos (de los que tocan) en que se cumplió. Hoy, si toca y todavía no se hace, no la corta.
function racha(t) {
  const hechos = new Set(t.historial || []);
  let dia = claveDia(Date.now());
  if (tocaEl(t, dia) && !hechos.has(dia)) dia = sumarDias(dia, -1);
  let n = 0;
  for (let i = 0; i < 400; i++, dia = sumarDias(dia, -1)) {
    if (!tocaEl(t, dia)) continue;
    if (!hechos.has(dia)) break;
    n++;
  }
  return n;
}

// Devuelve a pendiente las recurrentes completadas cuyo próximo día ya empezó
function revisarRecurrentes() {
  const ahora = Date.now();
  for (const t of tareas) {
    if (!esRecurrente(t) || !t.completada) continue;
    let vuelve = proximoDia(t, claveDia(t.completada.getTime()));
    if (!vuelve || ahora < inicioDia(vuelve)) continue;
    // Si pasaron varios días sin abrir la app, se usa el último día que tocó (hoy o antes)
    for (let sig = proximoDia(t, vuelve); sig && inicioDia(sig) <= ahora; sig = proximoDia(t, sig)) vuelve = sig;
    const cambios = {
      hecha: false,
      completada: null,
      anotaciones: (t.anotaciones || []).map(a => ({ ...a, hecha: false }))
    };
    if (t.deadline) {
      const p = partesSantiago(t.deadline.getTime());
      cambios.deadline = santiagoAUTC(`${vuelve}T${z2(p.hour)}:${z2(p.minute)}`);
    }
    Object.assign(t, cambios);
    updateDoc(refTarea(t.id), cambios).catch(alertar);
  }
}

// Si la página queda abierta, vuelve a dibujar cuando una tarea cumple su hora (pasa a Completadas)
// o cuando una recurrente vuelve a tocar
let timerArchivo = null;
function programarArchivo() {
  clearTimeout(timerArchivo);
  const ahora = Date.now();
  const faltan = [
    ...tareas.filter(t => t.completada && !archivada(t)).map(t => t.completada.getTime() + PLAZO_COMPLETADAS - ahora),
    ...tareas.filter(t => esRecurrente(t) && t.completada).map(t => {
      const v = proximoDia(t, claveDia(t.completada.getTime()));
      return v ? inicioDia(v) - ahora : Infinity;
    })
  ].filter(ms => ms > 0 && ms < Infinity);
  if (faltan.length) {
    timerArchivo = setTimeout(() => {
      revisarRecurrentes();
      render();
      programarArchivo();
    }, Math.max(1000, Math.min(...faltan) + 1000));
  }
}

// ---------- Prioridad (estrellas) ----------
// 1 = no prioritaria (una estrella), 2 = media (dos, una al lado de otra), 3 = prioritaria (tres en triángulo)
const prioridadDe = t => ([1, 2, 3].includes(t.prioridad) ? t.prioridad : 1);
const NOMBRES_PRIORIDAD = { 1: "No prioritaria", 2: "Media", 3: "Prioritaria" };
const ESTRELLA = '<polygon points="5,0 6.2,3.6 10,3.8 7,6.1 8.1,10 5,7.8 1.9,10 3,6.1 0,3.8 3.8,3.6"/>';
function svgEstrellas(n) {
  const e = (x, y) => `<g transform="translate(${x} ${y}) scale(1.1)">${ESTRELLA}</g>`;
  if (n === 3) return `<svg viewBox="0 0 26 22" width="26" height="22" fill="currentColor" aria-hidden="true">${e(7.5, 0)}${e(1, 11)}${e(14, 11)}</svg>`;
  if (n === 2) return `<svg viewBox="0 0 24 11" width="24" height="11" fill="currentColor" aria-hidden="true">${e(0, 0)}${e(13, 0)}</svg>`;
  return `<svg viewBox="0 0 11 11" width="11" height="11" fill="currentColor" aria-hidden="true">${e(0, 0)}</svg>`;
}

// ---------- Cronómetro por tarea ----------
// "tiempoPorDia" guarda los milisegundos registrados por día ({ "2026-12-11": 1500000 }); el total es la suma.
// "cronoInicio" es la hora en que se inició el cronómetro (null = detenido). Pueden correr varios a la vez.
const tiempoGuardado = t => Object.values(t.tiempoPorDia || {}).reduce((a, b) => a + b, 0);
const tiempoEnCurso = t => (t.cronoInicio ? Math.max(0, Date.now() - t.cronoInicio.getTime()) : 0);

// Suma el tramo [desde, hasta] al mapa por día, cortándolo en cada medianoche de Santiago
function sumarTiempo(mapa, desde, hasta) {
  const m = { ...mapa };
  let s = desde;
  while (s < hasta) {
    const dia = claveDia(s);
    let fin = Math.min(hasta, inicioDia(sumarDias(dia, 1)));
    if (fin <= s) fin = hasta;
    m[dia] = (m[dia] || 0) + (fin - s);
    s = fin;
  }
  return m;
}

// Mapa por día incluyendo lo que lleva corriendo el cronómetro
const tiempoConCurso = t => (t.cronoInicio ? sumarTiempo(t.tiempoPorDia || {}, t.cronoInicio.getTime(), Date.now()) : { ...(t.tiempoPorDia || {}) });

const camposDetener = t => ({ cronoInicio: null, tiempoPorDia: tiempoConCurso(t) });

function fmtDuracion(ms) {
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return m + " min";
  return m ? `${h} h ${m} min` : `${h} h`;
}
function fmtReloj(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${z2(Math.floor(s / 60) % 60)}:${z2(s % 60)}`;
}
const fmtHorasMin = ms => {
  const min = Math.round(ms / 60000);
  return `${Math.floor(min / 60)}:${z2(min % 60)}`;
};

// "1:25" (horas:minutos), "85" o "85 min" (minutos), "2 h" o "1 h 25 min" -> milisegundos (null si no se entiende)
function leerDuracion(texto) {
  const s = texto.trim().toLowerCase();
  let m;
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return (Number(m[1]) * 60 + Number(m[2])) * 60000;
  if ((m = s.match(/^(\d+)\s*h(?:oras?)?(?:\s*(\d+)\s*(?:m|min|minutos?)?)?$/))) return (Number(m[1]) * 60 + Number(m[2] || 0)) * 60000;
  if ((m = s.match(/^(\d+)\s*(?:m|min|minutos?)?$/))) return Number(m[1]) * 60000;
  return null;
}

// Corrige el total a mano: la diferencia se suma a hoy o se descuenta desde el día más reciente.
// Si el cronómetro corre, sigue corriendo desde este momento.
function camposAjuste(t, nuevoMs) {
  const mapa = tiempoConCurso(t);
  let delta = nuevoMs - Object.values(mapa).reduce((a, b) => a + b, 0);
  const hoy = claveDia(Date.now());
  if (delta >= 0) {
    mapa[hoy] = (mapa[hoy] || 0) + delta;
  } else {
    for (const k of Object.keys(mapa).sort().reverse()) {
      const q = Math.min(mapa[k], -delta);
      mapa[k] -= q;
      delta += q;
      if (mapa[k] <= 0) delete mapa[k];
      if (delta >= 0) break;
    }
  }
  return { tiempoPorDia: mapa, cronoInicio: t.cronoInicio ? new Date() : null };
}

// Relojes visibles que corren: se actualizan cada segundo sin volver a dibujar todo
let relojes = [];
setInterval(() => relojes.forEach(f => f()), 1000);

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
// En PC, hacer clic en el campo de fecha del formulario solo enfoca el texto: se pide el selector
$("deadline").onclick = () => abrirSelectorFecha($("deadline"));

// ---------- Barra lateral y diálogos ----------
$("chk-todas").onchange = () => {
  const marcar = $("chk-todas").checked;
  ocultas = new Set(marcar ? [] : idsFiltro());
  guardarOcultas();
  vista = "tareas";
  render();
};
// Menú ☰: abre o cierra la barra. Cerrada, no ocupa espacio: en computador el contenido usa todo el ancho.
// En celular la barra va arriba, dentro del flujo: al abrirse empuja el contenido hacia abajo (no lo tapa).
const celular = window.matchMedia("(max-width: 700px)");
function mostrarBarra(abierta) {
  $("contenido-barra").hidden = !abierta;
  $("pantalla-app").classList.toggle("barra-cerrada", !abierta);
}
// En celular, elegir otra vista cierra la barra para ver el resultado
const cerrarBarraCelular = () => { if (celular.matches) mostrarBarra(false); };

$("nav-papelera").onclick = () => { vista = "papelera"; cerrarBarraCelular(); render(); };
$("nav-completadas").onclick = () => { vista = "completadas"; cerrarBarraCelular(); render(); };
$("titulo-app").onclick = () => { ocultas = new Set(); guardarOcultas(); vista = "tareas"; cerrarBarraCelular(); render(); };
$("btn-menu").onclick = e => {
  e.stopPropagation();
  mostrarBarra($("contenido-barra").hidden);
};

// En celular la barra empieza cerrada; en computador empieza abierta
mostrarBarra(!celular.matches);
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
    const nombreEl = el("span", "nombre", c.nombre);
    lbl.append(cb, punto, nombreEl, el("span", "conteo", String(pendientes)));
    fila.append(lbl, menuCategoria(c, nombreEl));
    nav.appendChild(fila);
  });

  const eliminadas = categorias.filter(c => c.eliminada).length;
  $("cnt-papelera").textContent = String(eliminadas);
  $("nav-papelera").classList.toggle("activo", vista === "papelera");
  $("cnt-completadas").textContent = String(tareas.filter(t => archivada(t) && esVisible(t)).length);
  $("nav-completadas").classList.toggle("activo", vista === "completadas");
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

// Botón de tres puntos con un menú desplegable; "items" son las opciones del menú.
// Solo puede haber un menú abierto a la vez.
function botonMenu(titulo, items) {
  const wrap = el("div", "menu-wrap");
  const btn = botonIcono(ICONO_PUNTOS, "menu-btn", titulo);
  const menu = el("div", "menu-flotante menu-lista");
  menu.hidden = true;
  menu.append(...items);
  btn.onclick = e => {
    e.stopPropagation();
    reabrirRepetir = null;
    cerrarMenus(menu);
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

// Convierte un texto en un campo editable en el mismo lugar donde está, con botones para guardar (✓) y cancelar (✕).
// Enter o salir del campo guarda; Esc cancela (en celular no hay Esc, por eso los botones).
function editarEnLugar(textoEl, valor, maxLength, alGuardar) {
  cerrarMenus();
  const caja = el("span", "edit-caja");
  const inp = el("input", "edit-inline");
  inp.type = "text";
  inp.value = valor;
  if (maxLength) inp.maxLength = maxLength;

  const ok = el("button", "edit-btn edit-ok", "✓");
  ok.type = "button";
  ok.title = "Guardar";
  const cancelar = el("button", "edit-btn edit-cancelar", "✕");
  cancelar.type = "button";
  cancelar.title = "Cancelar";
  caja.append(inp, ok, cancelar);

  let terminado = false;
  let botonPulsado = false; // el pointerdown del botón llega antes que el blur del campo: así tocar ✕ no guarda
  const cerrar = guardar => {
    if (terminado) return;
    terminado = true;
    const v = inp.value.trim();
    caja.replaceWith(textoEl);
    if (guardar && v && v !== valor) alGuardar(v);
  };
  [ok, cancelar].forEach(b => b.addEventListener("pointerdown", () => { botonPulsado = true; }));
  ok.onclick = () => cerrar(true);
  cancelar.onclick = () => cerrar(false);
  inp.onkeydown = e => {
    if (e.key === "Enter") {
      e.preventDefault();
      cerrar(true);
    } else if (e.key === "Escape") {
      cerrar(false);
    }
  };
  inp.onblur = () => { if (!botonPulsado) cerrar(true); };
  textoEl.replaceWith(caja);
  inp.focus();
  inp.select();
}

// Menú de tres puntos de una categoría: cambiar color, cambiar nombre (en la misma fila), eliminar
function menuCategoria(c, nombreEl) {
  const panelColor = el("div", "menu-panel");
  panelColor.hidden = true;
  panelColor.appendChild(swatches(c.hue, h => updateDoc(refCat(c.id), { hue: h }).catch(alertar)));

  const paneles = [panelColor];
  const n = tareas.filter(t => t.categoriaId === c.id).length;
  return botonMenu("Opciones de la categoría", [
    opcionPanel("Cambiar color", panelColor, paneles),
    panelColor,
    opcionAccion("Cambiar nombre", () => {
      editarEnLugar(nombreEl, c.nombre, 30, v => updateDoc(refCat(c.id), { nombre: v }).catch(alertar));
    }),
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

const porPrioridad = (a, b) => prioridadDe(b) - prioridadDe(a) || porDeadline(a, b);

// ---------- Resumen semanal (arriba de Completadas) ----------
// Semana de lunes a domingo en hora de Santiago. 0 = esta semana, -1 = la anterior, etc.
let semanaOffset = 0;
const lunesDe = clave => sumarDias(clave, -((diaSemana(clave) + 6) % 7));

function datosSemana() {
  const hoy = claveDia(Date.now());
  const lunes = sumarDias(lunesDe(hoy), semanaOffset * 7);
  const dias = [...Array(7)].map((_, i) => sumarDias(lunes, i));
  const enSemana = new Set(dias);
  const porCat = new Map();
  let completadas = 0, tiempo = 0, habitosHechos = 0, habitosTotal = 0;

  for (const t of tareas.filter(esVisible)) {
    const n = esRecurrente(t)
      ? (t.historial || []).filter(k => enSemana.has(k)).length
      : (t.completada && enSemana.has(claveDia(t.completada.getTime())) ? 1 : 0);
    const mapa = tiempoConCurso(t);
    const ms = Object.entries(mapa).filter(([k]) => enSemana.has(k)).reduce((a, [, v]) => a + v, 0);

    if (esRecurrente(t)) {
      const creada = claveDia(msDe(t.creada));
      const hechos = new Set(t.historial || []);
      dias.filter(k => k <= hoy && k >= creada && tocaEl(t, k)).forEach(k => {
        habitosTotal++;
        if (hechos.has(k)) habitosHechos++;
      });
    }
    if (!n && !ms) continue;
    completadas += n;
    tiempo += ms;
    const cat = categorias.find(c => c.id === t.categoriaId);
    const id = cat ? cat.id : SIN_CAT;
    if (!porCat.has(id)) porCat.set(id, { nombre: cat ? cat.nombre : "Sin categoría", hue: cat ? cat.hue : null, n: 0, ms: 0 });
    const fila = porCat.get(id);
    fila.n += n;
    fila.ms += ms;
  }
  return { dias, completadas, tiempo, habitosHechos, habitosTotal, cats: [...porCat.values()].sort((a, b) => b.n - a.n || b.ms - a.ms) };
}

function bloqueResumen() {
  const d = datosSemana();
  const caja = el("div", "resumen");

  const nav = el("div", "resumen-nav");
  const ant = el("button", "resumen-flecha", "◀");
  ant.type = "button";
  ant.title = "Semana anterior";
  ant.onclick = () => { semanaOffset--; renderVista(); };
  const sig = el("button", "resumen-flecha", "▶");
  sig.type = "button";
  sig.title = "Semana siguiente";
  sig.onclick = () => { if (semanaOffset < 0) { semanaOffset++; renderVista(); } };
  sig.style.visibility = semanaOffset < 0 ? "visible" : "hidden";
  const texto = "Semana " + textoDia(d.dias[0]) + " – " + textoDia(d.dias[6]);
  nav.append(ant, el("span", "resumen-semana", semanaOffset === 0 ? texto + " (esta semana)" : texto), sig);
  caja.appendChild(nav);

  const metricas = el("div", "resumen-metricas");
  [["Completadas", String(d.completadas)], ["Tiempo", fmtDuracion(d.tiempo)]].forEach(([nombre, valor]) => {
    const m = el("div", "metrica");
    m.append(el("span", "metrica-nombre", nombre), el("span", "metrica-valor", valor));
    metricas.appendChild(m);
  });
  caja.appendChild(metricas);

  if (d.cats.length) {
    caja.appendChild(el("div", "resumen-sub", "Por categoría"));
    const grilla = el("div", "resumen-cats");
    const maxN = Math.max(...d.cats.map(c => c.n));
    const maxMs = Math.max(...d.cats.map(c => c.ms));
    d.cats.forEach(c => {
      const fondo = el("div", "res-bar-fondo");
      const barra = el("div", "res-bar");
      const parte = maxN ? c.n / maxN : (maxMs ? c.ms / maxMs : 0);
      barra.style.width = Math.max(4, Math.round(parte * 100)) + "%";
      barra.style.background = colorTono(c.hue, 7, oscuro());
      fondo.appendChild(barra);
      const datos = el("div", "res-datos");
      datos.append(fondo, el("span", "res-dato", c.n + " · " + fmtDuracion(c.ms)));
      grilla.append(el("span", "res-nombre", c.nombre), datos);
    });
    caja.appendChild(grilla);
  } else {
    caja.appendChild(el("p", "muted resumen-vacio", "Sin tareas completadas ni tiempo registrado esta semana."));
  }

  if (d.habitosTotal) {
    caja.appendChild(el("div", "resumen-habitos", `Hábitos: ${d.habitosHechos} de ${d.habitosTotal} días cumplidos`));
  }
  return caja;
}

function renderVista() {
  const enPapelera = vista === "papelera";
  const enCompletadas = vista === "completadas";
  $("form-tarea").hidden = enPapelera || enCompletadas;
  $("barra-orden").hidden = enPapelera || enCompletadas;
  const lista = $("lista");
  lista.innerHTML = "";
  relojes = [];
  if (!enCompletadas) semanaOffset = 0;

  // Completadas: resumen de la semana y tareas completas hace una hora o más, de la más reciente a la más antigua
  if (enCompletadas) {
    $("titulo-vista").textContent = "Completadas";
    lista.appendChild(bloqueResumen());
    const hechas = tareas.filter(t => archivada(t) && esVisible(t))
      .sort((a, b) => b.completada - a.completada);
    if (hechas.length === 0) {
      lista.appendChild(el("p", "muted vacio", "Todavía no hay tareas completadas."));
      return;
    }
    hechas.forEach(t => lista.appendChild(crearTarjeta(t)));
    return;
  }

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
  const comparar = orden === "deadline" ? porDeadline
    : orden === "prioridad" ? porPrioridad
    : (a, b) => msDe(b.creada) - msDe(a.creada);
  const mostrar = tareas.filter(t => esVisible(t) && !archivada(t)).sort(comparar);
  if (mostrar.length === 0) {
    lista.appendChild(el("p", "muted vacio", "No hay tareas para mostrar."));
    return;
  }
  mostrar.forEach(t => lista.appendChild(crearTarjeta(t)));
}

// Iconos SVG en línea (sin emojis)
const ICONO_CARPETA = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/></svg>';
const ICONO_FUEGO = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10.94c2.33-3.3.17-7.82-1-8.94 0 3.4-2.24 5.3-3.67 6.71C5.9 10.11 5 12.32 5 14.29 5 18 8.13 21 12 21s7-3 7-6.71c0-1.71-1.23-4.4-2.33-5.59-2.08 3.35-3.26 3.35-4.67 2.24"/></svg>';
const ICONO_NOTAS = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18H5z"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>';
const ICONO_PUNTOS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

// Botón que solo muestra un icono SVG
function botonIcono(svg, clase, titulo) {
  const b = el("button", clase);
  b.type = "button";
  b.title = titulo;
  b.innerHTML = svg;
  return b;
}

// Selector de color: los 8 tonos de la categoría o, si se activó en Configuración > Avanzada, un espectro libre
function contenidoColor(hue, tono, colorLibre, ref) {
  const cont = el("div", "color-contenido");

  if (prefs.espectro) {
    const inp = el("input", "espectro-input");
    inp.type = "color";
    inp.title = "Elegir color";
    inp.value = colorLibre || tonoHex(hue, tono, oscuro());
    inp.onchange = () => updateDoc(ref, { colorLibre: inp.value }).catch(alertar);
    cont.appendChild(inp);
    if (colorLibre) {
      cont.appendChild(opcionAccion("Volver a los tonos", () => updateDoc(ref, { colorLibre: null }).catch(alertar)));
    }
    return cont;
  }

  const grilla = el("div", "tono-grid");
  for (let i = 0; i < TONOS; i++) {
    const op = el("button", i === tono && !colorLibre ? "tono-op actual" : "tono-op");
    op.type = "button";
    op.style.background = colorTono(hue, i, oscuro());
    op.onclick = () => {
      if (i === tono && !colorLibre) return;
      updateDoc(ref, colorLibre ? { tono: i, colorLibre: null } : { tono: i }).catch(alertar);
    };
    grilla.appendChild(op);
  }
  cont.appendChild(grilla);
  return cont;
}

// Abre el selector de fecha del navegador. En PC, hacer clic en el campo solo enfoca el texto: hay que pedirlo.
function abrirSelectorFecha(inp) {
  try { inp.showPicker(); } catch { /* el navegador ya lo abrió o no lo permite */ }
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
  inp.onclick = () => abrirSelectorFecha(inp);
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

// Panel de prioridad dentro del menú de la tarea: una, dos o tres estrellas
function panelPrioridad(t, ref) {
  const panel = el("div", "menu-panel");
  panel.hidden = true;
  const actual = prioridadDe(t);
  [3, 2, 1].forEach(p => {
    const b = el("button", "menu-op con-estrellas" + (p === actual ? " actual" : ""));
    b.type = "button";
    const icono = el("span", "estrellas-icono");
    icono.innerHTML = svgEstrellas(p); // SVG fijo, sin datos del usuario
    b.append(icono, el("span", "", NOMBRES_PRIORIDAD[p]));
    b.onclick = () => { if (p !== actual) updateDoc(ref, { prioridad: p }).catch(alertar); };
    panel.appendChild(b);
  });
  return panel;
}

// Panel "Repetir": no se repite, todos los días o días sueltos de la semana
function panelRepetir(t, ref) {
  const panel = el("div", "menu-panel");
  panel.hidden = true;
  const dias = repeticion(t);
  const guardar = nuevos => {
    reabrirRepetir = t.id;
    updateDoc(ref, { repetir: [...nuevos].sort() }).catch(alertar);
  };
  panel.append(
    opcionAccion("No se repite", () => guardar([]), dias.length ? "" : "actual"),
    opcionAccion("Todos los días", () => guardar([0, 1, 2, 3, 4, 5, 6]), dias.length === 7 ? "actual" : "")
  );
  const grilla = el("div", "dias-grid");
  DIAS.forEach(d => {
    const b = el("button", "dia-op" + (dias.includes(d.n) ? " activo" : ""), d.letra);
    b.type = "button";
    b.title = d.nombre;
    b.setAttribute("aria-pressed", String(dias.includes(d.n)));
    b.onclick = () => guardar(dias.includes(d.n) ? dias.filter(x => x !== d.n) : [...dias, d.n]);
    grilla.appendChild(b);
  });
  panel.appendChild(grilla);
  return panel;
}

// Menú de tres puntos de la tarea: nombre (en la misma fila), categoría, color, deadline, prioridad, repetir y eliminar
function menuTarea(t, cat, tono, ref, tituloEl) {
  const hue = cat ? cat.hue : null; // sin categoría: tonos grises

  const panelColor = el("div", "menu-panel");
  panelColor.hidden = true;
  panelColor.appendChild(contenidoColor(hue, tono, t.colorLibre, ref));

  // Mover la tarea a otra categoría (o a "Sin categoría", con id vacío), mostrando el color de cada una
  const panelCategoria = el("div", "menu-panel");
  panelCategoria.hidden = true;
  const actualId = cat ? cat.id : "";
  [{ id: "", nombre: "Sin categoría" }, ...categoriasActivas()].forEach(c => {
    const b = el("button", "menu-op con-punto" + (c.id === actualId ? " actual" : ""));
    b.type = "button";
    const punto = el("span", "punto");
    punto.style.background = colorTono(c.hue ?? null, 2, oscuro());
    b.append(punto, el("span", "", c.nombre));
    b.onclick = () => {
      if (c.id !== actualId) updateDoc(ref, { categoriaId: c.id }).catch(alertar);
    };
    panelCategoria.appendChild(b);
  });

  const panelDeadline = panelFecha(t, ref);
  const panelPrio = panelPrioridad(t, ref);
  const panelRep = panelRepetir(t, ref);
  const panelInfo = el("div", "menu-panel menu-info");
  panelInfo.hidden = true;
  const lunes = lunesDe(claveDia(Date.now()));
  const semana = Object.entries(tiempoConCurso(t)).filter(([k]) => k >= lunes).reduce((s, [, v]) => s + v, 0);
  panelInfo.append(
    el("div", "", "Creada: " + fmtFecha.format(new Date(msDe(t.creada))) + " hrs"),
    el("div", "", "Tiempo esta semana: " + fmtDuracion(semana)),
    el("div", "", "Se repite: " + (esRecurrente(t) ? textoRepetir(t) : "no"))
  );
  const paneles = [panelCategoria, panelColor, panelDeadline, panelPrio, panelRep, panelInfo];
  const menu = botonMenu("Opciones de la tarea", [
    opcionAccion("Cambiar nombre", () => {
      editarEnLugar(tituloEl, t.titulo, 200, v => updateDoc(ref, { titulo: v }).catch(alertar));
    }),
    opcionPanel("Cambiar categoría", panelCategoria, paneles),
    panelCategoria,
    opcionPanel("Cambiar color", panelColor, paneles),
    panelColor,
    opcionPanel("Cambiar deadline", panelDeadline, paneles),
    panelDeadline,
    opcionPanel("Cambiar prioridad", panelPrio, paneles),
    panelPrio,
    opcionPanel("Repetir", panelRep, paneles),
    panelRep,
    opcionPanel("Información", panelInfo, paneles),
    panelInfo,
    opcionAccion(t.cronoInicio ? "Detener cronómetro" : "Iniciar cronómetro", () => {
      cerrarMenus();
      updateDoc(ref, t.cronoInicio ? camposDetener(t) : { cronoInicio: new Date() }).catch(alertar);
    }),
    opcionAccion("Eliminar", async () => {
      const msg = "¿Eliminar esta tarea?\nNo se puede deshacer: las tareas no pasan por la papelera.";
      if (await confirmar(msg, "confirmarTarea")) deleteDoc(ref).catch(alertar);
    }, "peligro-txt")
  ]);
  // Tras marcar un día, el menú se vuelve a abrir en "Repetir" para poder marcar otro
  if (reabrirRepetir === t.id) {
    menu.querySelector(".menu-flotante").hidden = false;
    panelRep.hidden = false;
  }
  return menu;
}

// Tareas con las anotaciones desplegadas (se recuerda mientras la página esté abierta)
const anotacionesAbiertas = new Set();

// Una anotación con su casilla de lista y su menú de tres puntos: modificar (en la misma fila) o eliminar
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

  const textoEl = el("span", "anot-texto", a.texto);
  fila.append(check, textoEl);

  fila.appendChild(botonMenu("Opciones de la anotación", [
    opcionAccion("Modificar", () => {
      editarEnLugar(textoEl, a.texto, null, v => {
        const nuevas = notas.map((n, j) => (j === i ? { ...n, texto: v } : n));
        updateDoc(ref, { anotaciones: nuevas }).catch(alertar);
      });
    }),
    opcionAccion("Eliminar", async () => {
      const msg = "¿Eliminar esta anotación?\nNo se puede deshacer: las anotaciones no pasan por la papelera.";
      if (!(await confirmar(msg, "confirmarAnotacion"))) return;
      // El diálogo es asíncrono: se vuelve a leer la tarea para no pisar cambios hechos mientras tanto
      const actuales = tareas.find(x => x.id === ref.id)?.anotaciones || notas;
      const idx = actuales.findIndex(n => n.texto === a.texto && n.fecha === a.fecha);
      if (idx >= 0) updateDoc(ref, { anotaciones: actuales.filter((_, j) => j !== idx) }).catch(alertar);
    }, "peligro-txt")
  ]));
  return fila;
}

// Estrellas de prioridad en la fila del nombre: tocarlas pasa de 1 a 2 a 3 estrellas (y vuelve a 1)
function botonEstrellas(t, ref) {
  const p = prioridadDe(t);
  const b = el("button", "estrellas-btn");
  b.type = "button";
  b.title = `Prioridad: ${NOMBRES_PRIORIDAD[p]} (tocar para cambiar)`;
  b.setAttribute("aria-label", b.title);
  b.innerHTML = svgEstrellas(p); // SVG fijo, sin datos del usuario
  b.onclick = () => updateDoc(ref, { prioridad: p === 3 ? 1 : p + 1 }).catch(alertar);
  return b;
}

// Cronómetro: un toque en ▶ inicia, otro en ■ detiene y suma el tramo al total.
// Para corregir el total a mano se toca el texto del tiempo (no hay otro botón, para no recargar la tarjeta).
function filaCrono(t, ref, enDetalles) {
  const corre = !!t.cronoInicio;
  if (!corre && (!enDetalles || !tiempoGuardado(t))) return null;
  const fila = el("div", "crono");
  const btn = el("button", "crono-btn" + (corre ? " corriendo" : ""), corre ? "■" : "▶");
  btn.type = "button";
  btn.title = corre ? "Detener el cronómetro" : "Iniciar el cronómetro";
  btn.setAttribute("aria-label", btn.title);
  btn.onclick = () => updateDoc(ref, corre ? camposDetener(t) : { cronoInicio: new Date() }).catch(alertar);

  const txt = el("button", "crono-txt");
  txt.type = "button";
  txt.title = "Tocar para corregir el tiempo";
  const pintar = () => {
    const total = tiempoGuardado(t) + tiempoEnCurso(t);
    if (!enDetalles) { txt.textContent = fmtReloj(tiempoEnCurso(t)); return; }
    txt.textContent = total ? "Tiempo total: " + fmtDuracion(total) : "Sin tiempo registrado";
  };
  pintar();
  if (corre) relojes.push(pintar);

  txt.onclick = () => {
    const total = tiempoGuardado(t) + tiempoEnCurso(t);
    editarEnLugar(txt, fmtHorasMin(total), 12, v => {
      const ms = leerDuracion(v);
      if (ms == null) {
        alert("Escribe el tiempo total como horas:minutos (1:25) o en minutos (85).");
        return;
      }
      updateDoc(ref, camposAjuste(t, ms)).catch(alertar);
    });
  };
  fila.append(btn, txt);
  return fila;
}

// Bloque de fecha a la izquierda (como una agenda): día de la semana, número y hora del deadline
const fmtDiaSemana = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "short" });
function bloqueFecha(t, vencida) {
  const p = partesSantiago(t.deadline.getTime());
  const b = el("div", "fecha-bloque" + (vencida ? " vencida-txt" : ""));
  b.title = (vencida ? "Vencida: " : "Vence: ") + fmtFecha.format(t.deadline) + " hrs";
  b.append(
    el("span", "fecha-dia", fmtDiaSemana.format(t.deadline).replace(".", "")),
    el("span", "fecha-num", String(p.day)),
    el("span", "fecha-hora", `${z2(p.hour)}:${z2(p.minute)}`)
  );
  return b;
}

function crearTarjeta(t) {
  const ref = refTarea(t.id);
  const cat = categorias.find(c => c.id === t.categoriaId);
  const tono = t.tono ?? 0;
  const hue = cat ? cat.hue : null;
  const vencida = !!t.deadline && !t.hecha && t.deadline < new Date();

  const card = el("div", "tarea" + (t.hecha ? " hecha" : "") + (vencida ? " vencida" : ""));
  card.style.setProperty("--tarea-bg", t.colorLibre || colorTono(hue, tono, oscuro()));
  // Con un color libre, el texto pasa a negro o blanco según el contraste
  if (t.colorLibre) card.style.setProperty("--tarea-texto", textoSobre(t.colorLibre));

  // Fila: casilla con estrellas, bloque de fecha (si hay deadline), nombre, línea de íconos y menú ⋮
  const top = el("div", "tarea-top");
  const check = el("input");
  check.type = "checkbox";
  check.checked = !!t.hecha;
  // Al marcarla como hecha, su cronómetro se detiene
  check.onchange = () => updateDoc(ref, check.checked && t.cronoInicio
    ? { hecha: true, ...camposDetener(t) }
    : { hecha: check.checked }).catch(alertar);

  // Detalles (tiempo total y anotaciones): se abren tocando el nombre o el ícono de anotaciones
  const notas = t.anotaciones || [];
  const panelAnot = el("div", "anot-panel");
  panelAnot.hidden = !anotacionesAbiertas.has(t.id);
  const alternar = () => {
    panelAnot.hidden = !panelAnot.hidden;
    if (panelAnot.hidden) anotacionesAbiertas.delete(t.id); else anotacionesAbiertas.add(t.id);
  };

  const titulo = el("span", "titulo", t.titulo);
  card.addEventListener("click", e => {
    if (e.target.closest("button, input, select, textarea, a, label, form, .menu-wrap, .anot-panel, .edit-caja")) return;
    if (String(window.getSelection?.() || "")) return; // en PC, seleccionar texto no la abre
    alternar();
  });
  const filaNombre = el("div", "titulo-fila");
  filaNombre.appendChild(titulo);

  // Línea de íconos: solo los datos que la tarea tiene
  const meta = el("div", "meta");
  const dato = (icono, texto, titulo, alClic) => {
    const s = el(alClic ? "button" : "span", "meta-item");
    if (alClic) { s.type = "button"; s.onclick = alClic; }
    s.title = titulo;
    if (icono) {
      const i = el("span", "meta-icono");
      i.innerHTML = icono; // SVG fijo, sin datos del usuario
      s.appendChild(i);
    }
    s.appendChild(el("span", "", texto));
    meta.appendChild(s);
  };
  if (prefs.descriptivo) {
    dato(ICONO_CARPETA, cat ? cat.nombre + (cat.eliminada ? " (papelera)" : "") : "Sin categoría", "Categoría");
  }
  const crono = filaCrono(t, ref); // solo existe mientras el cronómetro corre
  if (crono) meta.appendChild(crono);
  if (esRecurrente(t)) dato(ICONO_FUEGO, String(racha(t)), "Racha: días seguidos cumplidos");
  if (notas.length) dato(ICONO_NOTAS, String(notas.length), "Anotaciones (tocar para ver)", alternar);
  if (t.completada) {
    // La fecha de completada es dato descriptivo: solo con "Menú descriptivo" (la casilla marcada ya dice que está hecha)
    if (prefs.descriptivo) dato("", "[OK] " + fmtFecha.format(t.completada) + " hrs", "Completada");
    const vuelve = esRecurrente(t) && proximoDia(t, claveDia(t.completada.getTime()));
    if (vuelve) dato("", "↻ Vuelve " + textoDia(vuelve), "Vuelve a estar pendiente ese día");
  }

  const bloqueTitulo = el("div", "titulo-bloque");
  bloqueTitulo.appendChild(filaNombre);
  if (meta.childElementCount) bloqueTitulo.appendChild(meta);

  // Columna izquierda: casilla arriba y estrellas abajo, alineadas con la hora del bloque de fecha
  const col = el("div", "col-check");
  const estrellas = botonEstrellas(t, ref);
  estrellas.classList.add("bajo-casilla");
  col.append(check, estrellas);
  top.appendChild(col);
  if (t.deadline) top.appendChild(bloqueFecha(t, vencida));
  top.append(bloqueTitulo, menuTarea(t, cat, tono, ref, titulo));
  card.appendChild(top);

  const filaTiempo = filaCrono(t, ref, true);
  if (filaTiempo) {
    const datos = el("div", "detalles");
    datos.appendChild(filaTiempo);
    panelAnot.appendChild(datos);
  }
  // Anotaciones: cada una en su propio cuadro ("tarjetitas"), con el campo para agregar al final
  const caja = el("div", "anot-caja");
  notas.forEach((_, i) => caja.appendChild(filaAnotacion(ref, notas, i)));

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
  caja.appendChild(form);
  panelAnot.appendChild(caja);

  card.appendChild(panelAnot);
  return card;
}

// Aplica el tema guardado en este dispositivo antes de que llegue Firestore
aplicarTema(tema);
