# ToDoTasks: contexto para Claude

App de tareas personal (universidad, personal, proyectos) con anotaciones, categorías editables, modo oscuro y deadlines en hora de Santiago. Se publica con GitHub Pages y usa Firebase (Authentication con Google y Firestore).

Este archivo es el contexto de trabajo: mantenerlo al día cuando cambie algo importante. El tutorial para replicar el proyecto está en `GUIA-CONFIGURACION.md`.

## Preferencias de trabajo

- Si pido enumerar cambios para evaluar si entendiste, enuméralos y espera mi confirmación antes de tocar archivos.
- Después de cada implementación pedida, responde en este orden:
  1. Lo que entendiste, resumido.
  2. Preguntas o propuestas, solo si hay ambigüedad.
  3. Al final, siempre: **¿QUIERES QUE HAGA COMMIT Y PUSH A MAIN?**
- Hago commit y push a `main` sin preguntar solo si el cambio se puede deshacer con `git revert` y no toca cómo se guardan tus datos (tareas, anotaciones, categorías, ajustes en Firestore). Si puede afectar esos datos, o si no estoy seguro, pregunto antes con **¿QUIERES QUE HAGA COMMIT Y PUSH A MAIN?** y espero tu "si".
- Antes de pedir permiso de borrado en una carpeta, pregunta: **¿QUIERES QUE PIDA PERMISO DE BORRADO EN LA CARPETA?** El borrado es permanente, sin papelera.
- Los commits no llevan línea de coautoría de Claude ni línea `Claude-Session`.
- Responde siempre en español, incluido el texto visible de la interfaz.
- Cuando pregunto "¿QUIERES QUE HAGA COMMIT Y PUSH A MAIN?", "si", "yes" o "dale" significan commit y push.
- Antes de hacer push, traigo los cambios remotos con `git fetch`. Si hay commits remotos que no tengo, los integro con un merge normal y lo aviso. Nunca hago force push sin autorización explícita.
- Antes de commitear, reviso que `app.js` no tenga errores de escritura con `node --check app.js` (revisa el código sin ejecutarlo). Como la app pide login, no puedo ver la pantalla: te digo qué revisar en celular y computador.
- Las horas van en formato de 24 horas con el sufijo "hrs", por ejemplo "Vence: sáb 7 nov, 18:00 hrs".
- No cambio el selector de fecha nativo del sistema: su formato lo decide el dispositivo.

## Archivos

- `index.html`: estructura. Cabecera con el título (clicable) y el botón ☰; layout con barra lateral (`aside.barra`) y contenido principal (`main`); un `<dialog>` para crear categorías (`dlg-crear`). Incluye un pequeño script en `<head>` que aplica el tema guardado antes de pintar.
- `app.js`: toda la lógica (Firebase, render, filtro por categoría, migración). Módulo ES cargado desde `index.html`.
- `style.css`: estilos. Colores en variables CSS en `:root` (oscuro) y `[data-tema="claro"]`. Bajo 700 px, la barra lateral pasa arriba en horizontal.
- `favicon.png`: ícono de la pestaña del navegador (arte de Psyduck, uso personal; el repo es público).
- No hay build, ni npm, ni dependencias locales. Firebase se carga desde gstatic.com.

## Modelo de datos (Firestore)

Todo lo del usuario vive bajo `usuarios/{uid}`:

- `usuarios/{uid}/categorias/{id}`
  - `nombre` (string, máx. 30)
  - `hue` (número, uno de `HUES` en app.js: 215, 150, 335, 265, 25, 50, 190, 165)
  - `eliminada` (bool). Las categorías en papelera tienen `true`.
  - `creada` (timestamp)
- `usuarios/{uid}/tareas/{id}`
  - `titulo` (string), `categoriaId` (id de categoría; vacío = "Sin categoría"), `tono` (0 a 7, índice en `TONOS`), `hecha` (bool)
  - `creada` (timestamp), `deadline` (timestamp o null)
  - `anotaciones` (array de `{ texto, fecha, hecha }`; `hecha` es opcional)
- `usuarios/{uid}/ajustes/prefs`
  - `tema` ("oscuro" o "claro"), `migrado` (bool), `confirmarTarea` y `confirmarAnotacion` (bool; `false` = no preguntar antes de eliminar; si faltan, se pregunta)
- `tareas` (raíz): datos de la versión 1. Solo los lee `migrar()` y nunca se escriben. Se pueden borrar desde la consola una vez verificada la migración.

Reglas de Firestore (publicadas en la consola, no están en el repo): solo el correo del dueño puede acceder, y dentro de `usuarios/{uid}` solo el propio `uid`. Si cambias rutas, actualiza las reglas en la consola; si no, la app recibe "Missing or insufficient permissions".

## Decisiones tomadas

- **Modo oscuro por defecto.** El tema se elige en el desplegable "Configuración > Tema: Oscuro / Claro". Se guarda en `ajustes/prefs` (sincroniza entre dispositivos) y en `localStorage` como copia para el primer pintado.
- **Barra lateral:** casilla "Todas las tareas" (marca o desmarca todas); sección **Categorías** desplegable con "+ Crear categoría" arriba, una fila fija "Sin categoría" (sin menú de tres puntos; sus tareas usan tonos grises) y una casilla por categoría (con punto de color con contorno fino, conteo de pendientes y un botón ⋮ con las opciones: cambiar color, cambiar nombre y eliminar, que la manda a la papelera); "Papelera" (cambia la vista principal); y sección **Configuración** desplegable con el selector de tema. El punto de color lleva un contorno fino blanco en modo oscuro y negro en modo claro (token `--contorno`). Todas las casillas empiezan marcadas. Las categorías desmarcadas se guardan en `ocultas` (Set) y en `localStorage` (clave `todotasks-ocultas`), así que se conservan al recargar (F5) en este dispositivo; no se sincronizan entre dispositivos. Destacadas se eliminó por no tener función. No hay botón de cerrar sesión por ahora.
- **Título clicable:** vuelve a "Todas las tareas" con todas las categorías marcadas y sale de la papelera.
- **Menú ☰:** muestra u oculta la barra lateral. En computador empieza abierto; en celular (700 px o menos) empieza cerrado y se abre como panel encima del contenido, y se cierra al tocar fuera. No se guarda entre recargas.
- **Vista Papelera:** muestra las categorías en papelera (Restaurar / Eliminar definitivamente) y solo las tareas de esas categorías. Oculta el formulario de nueva tarea y la fila de orden.
- **Categorías por usuario, editables.** Las tareas guardan el id de categoría, así que renombrar no rompe nada. Borrar manda la categoría a la papelera (`eliminada: true`) tras confirmar. Las tareas de una categoría en papelera no aparecen en la vista normal. Al eliminar definitivamente, sus tareas quedan "Sin categoría" y se muestran en la vista normal.
- **Tonos por tarea.** Cada tarea elige uno de 8 tonos dentro del matiz de su categoría. En la tarjeta se ve un círculo (`button.tono-btn`) con el tono actual; al hacer clic despliega una cuadrícula de 4 columnas (`.tono-menu`) solo con colores, sin números. Los colores se generan con HSL: claro usa luminosidad 92 a 64 con saturación 80; oscuro usa 24 a 45 con saturación 55. Cambiar el matiz de la categoría actualiza todas sus tareas. El círculo (con un asterisco blanco y borde blanco) va en la fila del nombre, a su derecha; la categoría va debajo del nombre.
- **Deadline opcional, en hora de Santiago.** Se guarda como timestamp (instante UTC). Al ingresar, se convierte la hora de Santiago con `Intl` (`santiagoAUTC`). La tarjeta muestra debajo de la categoría "Vence: sáb 7 nov, 18:00 hrs" (formato de 24 horas, con el sufijo "hrs"). El deadline se cambia o quita desde el menú de tres puntos de la tarea ("Cambiar deadline"). Las vencidas y no hechas tienen borde rojo; el texto "Vencida:" conserva el color normal del título.
- **Menú de tres puntos de la tarea:** cambiar nombre, cambiar categoría (incluye "Sin categoría"), cambiar color (la misma gama de tonos), cambiar deadline y eliminar. Eliminar pide confirmación.
- **Anotaciones plegables:** cada tarea tiene el botón "▸ Anotaciones (n)" que muestra u oculta la lista y el formulario para agregar. Cada anotación tiene una casilla para marcarla como lista (se tacha, como las tareas) y su propio menú de tres puntos: modificar o eliminar (con confirmación). Se recuerda qué tareas están desplegadas mientras la página esté abierta.
- **Confirmación al eliminar:** un diálogo propio (`#dlg-confirmar`, función `confirmar()`) reemplaza a `confirm()`. Para tareas y anotaciones muestra la casilla "No volver a preguntar", que guarda la preferencia en `ajustes/prefs`; se puede reactivar en Configuración > Avanzada. Las categorías (mover a la papelera y eliminar definitivamente) siempre piden confirmación. Al confirmar la eliminación de una anotación se vuelve a leer la tarea, para no pisar cambios hechos mientras el diálogo estaba abierto.
- **Orden predeterminado: deadline próximo primero** (dentro de cada lista, la más próxima arriba; sin deadline al final). La otra opción es "Más recientes". La fila "Ordenar por" va alineada a la izquierda, debajo de una línea separadora.
- **Migración:** `migrar()` copia las tareas de la raíz a la estructura nueva una sola vez (controlada por `migrado`).

## Convenciones

- Textos de interfaz en español.
- No usar emojis en la interfaz. Los iconos van en SVG en línea (`ICONO_PUNTOS` en app.js) o con símbolos de texto simples (☰, ✎, ✕).
- Nunca insertar datos del usuario con `innerHTML` (interpreta el texto como HTML, y un texto malicioso podría ejecutar código). Usar `el()`, una función de `app.js` que crea el elemento y pone el texto tal cual con `textContent`.
- Los errores de Firestore se muestran con `alertar`.
- Todo color que cambie entre modo claro y oscuro va como token (variable CSS) en las dos secciones del inicio de `style.css` (`:root` y `[data-tema="claro"]`); las reglas solo usan `var(--token)`. Excepción: el círculo de tono de la tarea es siempre blanco.

## Pendientes y limitaciones conocidas

- Más ajustes de personalización en Configuración > Avanzada (por definir cuáles). Son campos en `ajustes/prefs`: no pesan en cómputo, almacenamiento ni hosting.
- Selección por pulsación larga (mantener pulsada una tarea para abrir su menú o seleccionar varias): se puede detectar con eventos de puntero y un temporizador de unos 500 ms, pero en celular choca con la selección de texto y el desplazamiento, y en iOS no existe el evento `contextmenu`; habría que desactivar la selección de texto en las tarjetas. Dejado para escalamiento futuro; en PC bastaría el clic derecho.
- Ideas por evaluar: instalar como app (PWA) con avisos de deadlines; deshacer en vez de confirmar al eliminar; colores de tema con `light-dark()` (una sola definición por token, requiere navegadores recientes); buscar y filtrar; reordenar arrastrando; subtareas; vista de calendario.
- Subir archivos (jpg, pdf, mp4, etc.): límite de 10 MB por archivo y 5 archivos por persona (propuesta, por confirmar). Para uso personal, almacenamiento en Google (Firebase Storage o Google Cloud Storage, a confirmar: puede requerir el plan Blaze). Para otra persona hace falta una opción gratuita, por definir. Hoy las reglas de Firestore solo dejan entrar al correo del dueño.
- No hay pruebas automatizadas; la verificación es manual en el celular y el computador.
- Si la migración se ejecuta en dos dispositivos al mismo tiempo, podría duplicar tareas. Para un uso personal, es un riesgo bajo.
- Las tareas no tienen papelera: eliminarlas es definitivo (solo las categorías tienen papelera).
- Sin cerrar sesión por ahora: la sesión queda iniciada en el navegador.
- Sin notificaciones de deadlines (requeriría PWA y permisos).
- Crear tarea no espera (`await`) a `addDoc`: con mala red móvil la promesa se cuelga y el formulario parecía no responder. Los errores se muestran con `alertar`.
- Las anotaciones se guardan reescribiendo el array completo. Con un solo usuario no hay problema, pero dos dispositivos editando la misma tarea a la vez podrían pisarse.
- La restricción de la clave de Google Cloud (Paso 5 de la guía) y la alerta de secret scanning en GitHub son pasos manuales que pueden seguir pendientes.
