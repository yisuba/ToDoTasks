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
- `style.css`: estilos. Colores en variables CSS en `:root` (oscuro) y `[data-tema="claro"]`. Bajo 700 px, la barra lateral pasa arriba en horizontal. Al final está la sección "Diseño Retro", que se impone a las reglas anteriores.
- `favicon.png`: ícono de la pestaña del navegador (arte de Psyduck, uso personal; el repo es público).
- No hay build, ni npm, ni dependencias locales. Firebase se carga desde gstatic.com y las fuentes (Pixelify Sans e IBM Plex Mono) desde Google Fonts, enlazadas en `index.html`.

## Modelo de datos (Firestore)

Todo lo del usuario vive bajo `usuarios/{uid}`:

- `usuarios/{uid}/categorias/{id}`
  - `nombre` (string, máx. 30)
  - `hue` (número, uno de `HUES` en app.js: 215, 150, 335, 265, 25, 50, 190, 165)
  - `eliminada` (bool). Las categorías en papelera tienen `true`.
  - `creada` (timestamp)
- `usuarios/{uid}/tareas/{id}`
  - `titulo` (string), `categoriaId` (id de categoría; vacío = "Sin categoría"), `tono` (0 a 7, índice en `TONOS`), `hecha` (bool)
  - `creada` (timestamp), `deadline` (timestamp o null), `colorLibre` (string `#rrggbb`, opcional: si existe reemplaza al tono)
  - `anotaciones` (array de `{ texto, fecha, hecha }`; `hecha` es opcional)
  - `completada` (timestamp o null): cuándo la tarea quedó completa (hecha y con todas sus anotaciones hechas). La app lo pone y lo quita sola al leer las tareas (`sincronizarCompletadas`), con la hora del dispositivo.
- `usuarios/{uid}/ajustes/prefs`
  - `tema` ("oscuro" o "claro"), `migrado` (bool), `confirmarTarea` y `confirmarAnotacion` (bool; `false` = no preguntar antes de eliminar; si faltan, se pregunta) y `espectro` (bool; `true` = el color de las tareas se elige en un espectro libre)
- `tareas` (raíz): datos de la versión 1. Solo los lee `migrar()` y nunca se escriben. Se pueden borrar desde la consola una vez verificada la migración.

Reglas de Firestore (publicadas en la consola, no están en el repo): solo el correo del dueño puede acceder, y dentro de `usuarios/{uid}` solo el propio `uid`. Si cambias rutas, actualiza las reglas en la consola; si no, la app recibe "Missing or insufficient permissions".

## Decisiones tomadas

- **Diseño Retro (nov 2026).** Ventanas con barra de título (`.ventana-titulo` en `index.html` para el menú y el login; `main h2` y `dialog h3` usan el mismo estilo), bordes de 2 px, esquinas rectas y sombra dura. Oscuro = paleta de consola de 4 verdes (#071A07, #0F380F, #8BAC0F, #9BBC0F); claro = "Platino" (gris con puntos, ventanas blancas, bordes negros y barras de título a rayas). Las tarjetas siguen tomando el color de su tono; su texto usa el token `--tarea-txt`. Las vencidas llevan rayas diagonales rojas (`--rayas`), borde y sombra roja, y el prefijo "[!]" en la fecha. Las anotaciones se dibujan como árbol (├─ └─). Las propuestas de diseño están en el lienzo "ToDoTasks: propuestas de diseño" (https://claude.ai/artifact/8WYSNuysRScgMuj6Wy2AQX).
- **Modo oscuro por defecto.** El tema se cambia con el interruptor "Modo oscuro" de Configuración (un solo toque, con transición). Se guarda en `ajustes/prefs` (sincroniza entre dispositivos) y en `localStorage` como copia para el primer pintado.
- **Barra lateral:** casilla "Todas las tareas" (marca o desmarca todas); sección **Categorías** desplegable con "+ Crear categoría" arriba, una fila fija "Sin categoría" (sin menú de tres puntos; sus tareas usan tonos grises) y una casilla por categoría (con punto de color con contorno fino, conteo de pendientes y un botón ⋮ con las opciones: cambiar color, cambiar nombre y eliminar, que la manda a la papelera); "Papelera" (cambia la vista principal); y sección **Configuración** desplegable con el selector de tema. El punto de color lleva un contorno fino blanco en modo oscuro y negro en modo claro (token `--contorno`). Todas las casillas empiezan marcadas. Las categorías desmarcadas se guardan en `ocultas` (Set) y en `localStorage` (clave `todotasks-ocultas`), así que se conservan al recargar (F5) en este dispositivo; no se sincronizan entre dispositivos. Destacadas se eliminó por no tener función. No hay botón de cerrar sesión por ahora.
- **Título clicable:** vuelve a "Todas las tareas" con todas las categorías marcadas y sale de la papelera.
- **Menú ☰:** muestra u oculta la barra lateral. En computador empieza abierto; en celular (700 px o menos) empieza cerrado y se abre como panel encima del contenido, y se cierra al tocar fuera. No se guarda entre recargas.
- **Completadas (dic 2026):** una tarea hecha y con todas sus anotaciones hechas guarda la fecha en `completada`; 24 horas después sale de la lista normal y pasa a la vista **Completadas** (en la barra lateral, sobre la Papelera, con su conteo). No es la papelera: se guardan siempre, se ordenan de la más reciente a la más antigua y respetan las casillas de categoría. Desmarcar la tarea o una anotación (o agregarle una anotación nueva) borra la fecha y la devuelve a la lista. Las tarjetas muestran "[OK] Completada: … hrs" desde que quedan completas. Si la página está abierta, un temporizador (`programarArchivo`) la vuelve a dibujar cuando una tarea cumple las 24 horas. La vista oculta el formulario y la fila de orden.
- **Vista Papelera:** muestra las categorías en papelera (Restaurar / Eliminar definitivamente) y solo las tareas de esas categorías. Oculta el formulario de nueva tarea y la fila de orden.
- **Categorías por usuario, editables.** Las tareas guardan el id de categoría, así que renombrar no rompe nada. Borrar manda la categoría a la papelera (`eliminada: true`) tras confirmar. Las tareas de una categoría en papelera no aparecen en la vista normal. Al eliminar definitivamente, sus tareas quedan "Sin categoría" y se muestran en la vista normal.
- **Tonos por tarea.** Cada tarea elige uno de 8 tonos dentro del matiz de su categoría. En la tarjeta se ve un círculo (`button.tono-btn`) con el tono actual; al hacer clic despliega una cuadrícula de 4 columnas (`.tono-menu`) solo con colores, sin números. Los colores se generan con HSL: claro usa luminosidad 92 a 64 con saturación 80; oscuro usa 24 a 45 con saturación 55. Cambiar el matiz de la categoría actualiza todas sus tareas. El botón de tono (un cuadrado con asterisco, del color del texto de la tarjeta) va en la fila del nombre, a su derecha; la categoría va debajo del nombre.
- **Deadline opcional, en hora de Santiago.** Se guarda como timestamp (instante UTC). Al ingresar, se convierte la hora de Santiago con `Intl` (`santiagoAUTC`). La tarjeta muestra debajo de la categoría "Vence: sáb 7 nov, 18:00 hrs" (formato de 24 horas, con el sufijo "hrs"). El deadline se cambia o quita desde el menú de tres puntos de la tarea ("Cambiar deadline"). En PC el selector de fecha se abre con `showPicker()`, porque hacer clic en el campo solo enfoca el texto. Las vencidas y no hechas tienen borde rojo; el texto "Vencida:" conserva el color normal del título.
- **Menús de tres puntos** (categorías, tareas y anotaciones): solo puede haber uno abierto a la vez. "Cambiar nombre" (en anotaciones, "Modificar") convierte el texto en un campo en el mismo lugar donde está; Enter o el botón ✓ guardan; Esc o el botón ✕ cancelan (los botones existen para el celular, que no tiene Esc). Salir del campo también guarda. En la tarea: cambiar nombre, cambiar categoría (cada opción muestra el color de la categoría), cambiar color, cambiar deadline y eliminar.
- **Color de la tarea:** por defecto, 8 tonos de la categoría. Si se activa "Elegir el color de las tareas en un espectro" en Configuración > Avanzada, el círculo y "Cambiar color" abren el selector de color nativo; el color se guarda en `colorLibre` y el texto de la tarjeta pasa a negro o blanco según el contraste (`--tarea-texto`). Elegir un tono, o "Volver a los tonos", borra `colorLibre`.
- **Anotaciones plegables:** cada tarea tiene el botón "▸ Anotaciones (n)" que muestra u oculta la lista y el formulario para agregar. Cada anotación tiene una casilla para marcarla como lista (se tacha, como las tareas) y su propio menú de tres puntos: modificar o eliminar (con confirmación). Se recuerda qué tareas están desplegadas mientras la página esté abierta.
- **Confirmación al eliminar:** un diálogo propio (`#dlg-confirmar`, función `confirmar()`) reemplaza a `confirm()`. Para tareas y anotaciones muestra la casilla "No volver a preguntar", que guarda la preferencia en `ajustes/prefs`; se puede reactivar en Configuración > Avanzada. Las categorías (mover a la papelera y eliminar definitivamente) siempre piden confirmación. Los mensajes de tareas y anotaciones aclaran que no pasan por la papelera. Los botones del diálogo resuelven directamente, sin depender del evento `close`. Al confirmar la eliminación de una anotación se vuelve a leer la tarea, para no pisar cambios hechos mientras el diálogo estaba abierto.
- **Orden predeterminado: deadline próximo primero** (dentro de cada lista, la más próxima arriba; sin deadline al final). La otra opción es "Más recientes". La fila "Ordenar por" va alineada a la izquierda, debajo de una línea separadora.
- **Migración:** `migrar()` copia las tareas de la raíz a la estructura nueva una sola vez (controlada por `migrado`).

## Convenciones

- Textos de interfaz en español.
- No usar emojis en la interfaz. Los iconos van en SVG en línea (`ICONO_PUNTOS` en app.js) o con símbolos de texto simples (☰, ✎, ✕).
- Nunca insertar datos del usuario con `innerHTML` (interpreta el texto como HTML, y un texto malicioso podría ejecutar código). Usar `el()`, una función de `app.js` que crea el elemento y pone el texto tal cual con `textContent`.
- Los errores de Firestore se muestran con `alertar`.
- Todo color que cambie entre modo claro y oscuro va como token (variable CSS) en las dos secciones del inicio de `style.css` (`:root` y `[data-tema="claro"]`); las reglas solo usan `var(--token)`.

## Pendientes y limitaciones conocidas

- Decisión por tomar: al eliminar tareas y anotaciones, ¿papelera o "deshacer" (un aviso con botón "Deshacer" durante unos segundos)? Hoy eliminar es definitivo y el diálogo lo avisa. Podría ser un ajuste en Configuración > Avanzada.
- Pruebas automáticas de interfaz: se probó con un entorno local (Firebase simulado en memoria con Playwright, sin login; se usó de nuevo para el diseño Retro), pero ese entorno no está guardado en el repo. Falta dejarlo en `tests/` y automatizarlo (por ejemplo con Playwright y los emuladores de Firebase). Limitación de ese entorno: en un navegador sin ventana visible no corren los fotogramas de animación y los diálogos no disparan `close`.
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
