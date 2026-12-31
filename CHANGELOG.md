# Changelog — Thiscloud Mod Herdr

[Inicio](README.md) · [Documentación](docs/README.md)

Registro reconstruido desde el historial oficial de Git de `Thiscloud Mod Herdr`, organizado por versión y módulo.

## [0.13.1] — 2026-12-30

### Arranque TUI limpio sin avisos tardíos y documentación/créditos de Telegram TinyASR (`TMH-88`, `TMH-89`)
- **Corrección (`thiscloud-herdr-tui-sync.js`)**: filtra avisos ruidosos tardíos que Pi y extensiones inyectan después del limpiado inicial (`Package Updates Available`, `Warning: Gentle Vim unsupported`, `el Gentleman applied saved model config`, toasts de bridges/emotes) cuando `cleanSessionScreen` está activo, manteniendo el fast-path de cero asignaciones en frames normales del chat y preservando divisores horizontales normales (`TMH-89`).
- **Documentación y licencias (`THIRD_PARTY_NOTICES.md`, `README*.md`, `docs/`, `RECIPE.md`, `skill/`)**: agrega los créditos legales completos de **Telegram TinyASR** (`dkaraush/tinyasr`, Apache-2.0 §4), **Silero VAD** (MIT) y **YODAS v3 / ESPnet** (CC BY 3.0), actualiza badges, recetas de Herdr Gallery, skill portable y diagramas Mermaid de arquitectura y flujo dual `F8` / adjuntos `📎` con tabla comparativa de motores (`TMH-88`).

## [0.13.0] — 2026-12-30

### Telegram TinyASR INT4 nativo para dictado por voz (`F8`) y transcripción de adjuntos (`📎`) (`TMH-87`)
- **Nuevo (Binario nativo Rust `thiscloud-tinyasr`, ~1.8 MB, cero dependencias externas)**: implementa `extensions/thiscloud-tinyasr/` (Apache 2.0 sobre `dkaraush/tinyasr`) con subcomandos `serve-stdio` (protocolo NDJSON de dictado en vivo con streaming real, Silero VAD, detección de fin de turno EOU, *context biasing* BPE nativo, hot-reload de `thiscloud-voice-replacements.tsv` y voseo rioplatense) y `transcribe-file` (contrato `thiscloud.transcribe-job/v1`, streaming `ffmpeg` con ~2–3 MiB de buffer constante, detección automática de idioma `tinylid`, separación de párrafos `tinypar` y fail-closed ante archivos corruptos).
- **Rendimiento (Reducción de ~12–15× en RAM y ~17× en disco)**: en modo `auto`, `F8` y adjuntos priorizan **TinyASR INT4 · CPU** (~45 MB totales en disco, ~90 MiB de RAM pico, `0 MB` de VRAM, `0 MB` retenida en reposo, arranque en ~150 ms) frente a Parakeet TDT 0.6B v3 (`745 MB` en disco, `~1.15 GiB` RAM, `~1.6 s` de arranque), manteniendo fallback automático y transparente a Parakeet y `faster-whisper large-v3`.
- **Nuevo (Selector de motor e idioma en Configuración y setup multiplataforma)**: agrega la card **Motor de voz y transcripción local** en *Configuración → Dictado y onda de voz* (`voice-settings-model.js`, `settings-modal-view.js`, `main.js`) para elegir motor de `F8`, motor de adjuntos `📎` e idioma (`es`/`en`/`pt`/`it`/`auto`), actualiza `runtime/setup-voice.mjs` con descargas puras en Node restringidas a URLs estáticas verificadas y limpieza de `build/`, y empaqueta `thiscloud-tinyasr` en `tools/install.mjs`, `tools/build-release.mjs` e `installer/mod_install.go`.

## [0.12.4] — 2026-12-29

### Eliminación de picos de CPU y syscalls durante turnos activos (`status=working`) en `herdr-app` y `pi` (`TMH-86`)
- **Rendimiento (Header de pane sin loop VSync)**: reemplaza el mod built-in `sheet-pane` (que ejecutaba un spinner VSync continuo en `working`) en `presets/layouts/thiscloud-herdr.json` y `herdr/layouts/thiscloud-herdr.json` por el modo `pane-header` multiplataforma y sin `.spin()` dentro de `mods/thiscloud-tabs` (`mods/thiscloud-tabs/domain/pane-header.js`), y retira los `.spin(1200)` residuales en `usage-modal-view.js`. En benchmark reproducible `Xvfb`, el pane en `working` cayó de `24.10%–26.99%` a `0.40%–0.70%` CPU (`syscw/s: 58–68 → 19.5–21.0`) manteniendo `0.50%` en reposo e `inotify=10`.
- **Rendimiento (Mascota del composer aislada en `View` hoja)**: elimina el loop VSync `.loop("top")` en `composer-view.js`, aísla la mascota en la entidad hoja retenida `ComposerMascotView` (`cx.new` + `cx.notify(entity)` sin invalidar el composer completo), ajusta `MASCOT_ACTIVE_FRAME_INTERVAL_MS` a `600 ms` y libera el handle de `mascotSyncTimer` en `this._timers` (`0.50%–1.40%` CPU con composer visible y mascota activa).
- **Rendimiento (Watchdog oculto de `80 ms` en `pi`)**: pausa el watchdog de `80 ms` (`12.5 Hz`) del prompt oculto de Gentle Shell en `extensions/thiscloud-herdr-tui-sync.js` mientras `editorSuppressed === true` (`syscw/s: 12.0–17.6 → 0.0`), con restauración segura protegida por `!child.disposed` y `watchdogSuppressed`.

## [0.12.3] — 2026-12-29

### Reducción radical de CPU del main thread, syscalls y watchers `inotify` en `herdr-app` (`TMH-85`)
- **Rendimiento (VSync y main thread — `-95.7%` CPU en vivo)**: elimina los loops continuos `.spin(900)` de GPUI en `mods/thiscloud-sidebar/ui/agents.js` y `mods/thiscloud-tabs/main.js`, acota `mascotTimer` (`120 → 240 ms` con gating de visibilidad incluyendo ancestros), voz (`85 → 110 ms`) y timers de modales/inspectores sin perder streaming en vivo de `JobInspector` ni log viewer sin foco. En medición real sobre `herdr-app`, el CPU cayó de `11.49%` a `0.50%` (`main_tid: 10.00% → 0.50%`).
- **Rendimiento (Watchers y zero-churn en `desktop/` y `tui-sync`)**: limita watchers `.git` a espacios activos/con agente vivo y watchers de subdirectorios a homes con sesiones vivas (`inotify_fds: 44 → 10–13`, `threads: 131 → 63–69`), implementa caché raw/digest separado (`lightDigest`/`heavyDigest`) con fallback de `15 s` cuando los watchers están listos, y desacopla `refreshFromDisk` de `syncExtensionStatuses(false)` en `extensions/thiscloud-herdr-tui-sync.js` eliminando la tormenta de reescrituras de `thiscloud-statuses/*.json` (`syscw/s: 382–447/s → 23/s`).
- **Corrección (`Agents` card)**: alinea el badge `working` vs `idle` en `mods/thiscloud-gentle-panel/features/agents/agents-model.js` durante turnos activos entre tools sin agregar polling ni inflar el badge del rail.

## [0.12.2] — 2026-12-28

### Limpieza nativa post-actualización en UI y CLI: apagado seguro de `voice_server.py`, barrido `desktop/` y caché (`TMH-82`)
- **Nuevo (`voice_server.py`)**: incorpora el comando atómico `SERVER_SHUTDOWN` sobre el socket Unix (si hay un dictado en curso responde `busy` y nunca interrumpe; si está inactivo responde `shutdown` y cierra limpio liberando RAM/swap) y archivo `server.pid` (`0600`) limpiado al salir.
- **Nuevo (Higiene automática de punta a punta)**: agrega `cleanupPostUpdateRuntimeState()` en `runtime/herdr-stack-updater.mjs` y la invoca automáticamente tanto al finalizar una actualización desde la UI (`finalize-versions`, con trazabilidad en `RUN SUMMARY`) como al ejecutar `tools/install.mjs` / `npm run install:herdr` (con guarda de sandbox `/tmp` para aislar pruebas). Limpia caché `jiti`, barre directorios/snapshots huérfanos de sesiones muertas en `desktop/` de todos los homes sin tocar sesiones vivas, poda adjuntos temporales >24 h y detiene cualquier `voice_server.py` inactivo viejo (con fallback seguro para daemons pre-`v0.12.2`) para que el próximo dictado arranque siempre con el código actualizado.

## [0.12.1] — 2026-12-28

### Optimización integral de CPU/RAM y latencia de sesiones en panel, TUI, sidebar y voz (`TMH-81`)
- **Rendimiento (P0 — `thiscloud-gentle-panel` y `thiscloud-tabs`)**: corta el fall-through en `composerMode.init()` (eliminando inputs GPUI, timers y watchers duplicados), centraliza `SHARED_FEED_CACHE` vía `core/perf-coordinator.js` (1 solo set de watchers por root, caché compartida de PIDs con TTL de `15 s`, debounce trailing-edge de `150 ms` y fix del bypass de `needsMcp`), saca side-effects periódicos de `render()` (`gentle-ai` TTL `5 m`, historial `30 s`, transcripción solo con job activo y ventana enfocada) y memoiza `syncPanel()`/`savedPanels()` en `thiscloud-tabs`.
- **Rendimiento (P1 — Latencia de envío y streaming TUI)**: `filterYoloBannerLines` aplica fast-path zero-copy + memoización por referencia en `wrappedChatRender`, se retira `syncExtensionStatuses(false)` de `widget.render()`, se elimina el doble `readFileSync + JSON.parse` en el inbox de `tui-sync`, se acotan los timeouts locales de fallback en `handleComposerSubmit` (evitando `hc get` bloqueante cuando el `cwd` es único) y el polling redundante con `fs.watch` activo pasa a `2.5 s` (`15 s` para estado MCP).
- **Rendimiento (P2 — Higiene `desktop/` y `git` storm en `thiscloud-sidebar`)**: extiende `sweepStaleComposerDirs` a los 6 directorios IPC por sesión y snapshots `thiscloud-jobs/*.json` de PIDs muertos, suma limpieza en `session_shutdown` en `thiscloud-herdr-jobs.js` y `thiscloud-herdr-mcp.js`, y en `mods/thiscloud-sidebar/ui/spaces.js` relaja el loop de `250 ms` → `1 s`, combina `rev-parse`, agrega `--no-optional-locks`, debounce en watchers `.git` y TTLs escalonados hasta `5 min` en spaces inactivos.
- **Rendimiento (P3 — Motor de voz offline)**: baja el idle timeout por defecto en `voice_server.py` de `90` a `15` minutos (respetando `PI_VOICE_IDLE_MINUTES`) para liberar ~850 MB RSS + swap antes tras dictar, y ajusta `update_interval` en `bridge.py` de `0.5 s` a `0.8 s` (configurable vía `PI_VOICE_UPDATE_INTERVAL`).

## [0.12.0] — 2026-12-28

### Nueva card «Notas» tipo post-it inline, persistencia durable, alcance por espacio/agente y exportación (`TMH-80`)
- **Nuevo (Notas post-it inline en Activity Rail)**: incorpora la sección **Notas** (`mods/thiscloud-gentle-panel/features/notes/`) justo debajo de **To Do** con tarjetas tipo post-it apilables una debajo de la otra (fijadas con `★` arriba), sin pantalla secundaria. Al hacer clic en el título o cuerpo de una tarjeta se despliega su mini-ribbon inline con negrita (`B` / `Ctrl+B`), itálica (`I` / `Ctrl+I`), subrayado (`U` / `Ctrl+U`), tachado (`S`), viñetas (`•`), numeración (`1.`), tamaños `S/M/L/XL`, paleta de color de fuente y 7 colores de post-it, más botones inline de **Copiar**, **Pegar**, **Fijar** y **Eliminar** en la cabecera.
- **Nuevo (Contraste adaptativo del cursor GPUI)**: `resolvePostitColorPalette` y `resolveNoteTextColorPalette` adaptan automáticamente la luminancia de los 7 post-its y sus colores de fuente al tema activo de Herdr (oscuro o claro) para garantizar que el cursor titilante nativo de GPUI sea siempre visible.
- **Nuevo (Alcance por Espacio de trabajo + Agente)**: cada tarjeta se correlaciona estrictamente al espacio y agente activo (`workspaceKey` + `agentKey`, siguiendo sesiones reanudadas por `sessionId` y adoptando de forma segura notas previas sin alcance).
- **Nuevo (Persistencia durable y exportación Markdown)**: persistencia de doble capa (`localStorage` + `<appHome>/data/thiscloud-notes/notes.json` con escritura CAS y tombstones `deletedIds`) y botón **Exportar** debajo de **+ Nueva** que exporta las tarjetas del espacio/agente activo a `thiscloud-notas-YYYYMMDD-HHMMSS.md` con accesos directos **Abrir** y **Copiar**.

## [0.11.6] — 2026-12-27

### Sonda cross-platform para `gentle-shell` autocontenido, UI honesta de actualizaciones y selector de modelos multi-home (`TMH-79`)
- **Nuevo (`--probe-versions` y `gentle-shell` autocontenido)**: agrega `probeLocalStackVersions`, `resolveBundledGentleAiBinary`, `resolveGentleAiBinaryWithSource` y `resolveBundledEngramBinary` en `runtime/herdr-stack-updater.mjs` (con `pathMod` `win32`/POSIX, soporte de shims `.cmd` en Windows, detección de `gentle-ai` y `engram` embebidos dentro de `gentle-pi/.gentle-ai/v*/` y `%LOCALAPPDATA%\gentle-shell\versions\...`, y resolución de ruta real de `Lanzador`). `checkStackUpdates` en `mods/thiscloud-gentle-panel/main.js` reemplaza `exec("gentle-shell")` crudo por `--probe-versions`, invalida cachés pre-`TMH-79` y actualiza `Lanzador` en vivo.
- **Corrección (UI honesta y cero redundancias)**: `stack-updates-model.js` y `settings-modal-view.js` distinguen `Incluido en Gentle Shell` de `sin verificar`, nunca muestran badge verde `Al día` ni *«Todo el stack está actualizado»* cuando `Gentle Shell` no pudo verificarse (`hasUnverifiedCore`), y en **Integraciones → Instalación y módulos** marcan `Pi standalone` como `Incluido` cuando `gentle-shell` ya está instalado.
- **Corrección (Cero `which` y aislamiento de tests)**: elimina todos los `which` restantes en `runtime/herdr-stack-updater.mjs`, agrega aislamiento fail-closed en `resolveRuntimeBin` y `gentle-ai-sync`, y refuerza la guarda estática en `tests/repo/architecture.test.mjs`.
- **Corrección (Multi-home en extensiones y modelos/bridges CLI)**: `resolveAgentDir` / `resolveDefaultAgentDir` en `thiscloud-herdr-tui-sync.js`, `thiscloud-herdr-mcp.js` y `thiscloud-herdr-jobs.js` prioriza `PI_CODING_AGENT_DIR` → directorio padre de `import.meta.url` (`<agentDir>/extensions/...`, ignorando checkouts de repo) → fallback, evitando cruces entre `~/.pi/agent` y `~/.gentle-shell/agent`; `tui-sync` refresca `thiscloud-models/<slug>.json` en `resources_discover` y en diferido (`600ms`/`2500ms`) para bridges CLI (`Codex CLI`, etc.); se filtra el centinela `unknown/unknown` como `"Sin modelo"` en `composer-model.js`, `model-picker-model.js` y `settings-modal-model.js`; y `handleComposerPickModel` muestra un aviso claro ante cualquier fallo de `set_model`.

## [0.11.5] — 2026-12-23

### Imágenes multimodales en sesiones remotas y blindaje de `thiscloud-inbox` multi-sesión (`TMH-78`)
- **Corrección (Imágenes en sesiones SSH remotas)**: agrega `buildLocalImagesToBase64Command` en `mods/thiscloud-gentle-panel/core/platform-exec.js` para codificar en base64 las imágenes pegadas o adjuntadas localmente (omitiendo la ruta local inaccesible para compatibilidad inmediata incluso con servidores remotos `v0.11.x`), y extiende la escritura atómica por chunks (`0600`, symlinks bloqueados, `createOnly`, cálculo exacto de `maxBytes` y limpieza segura `initCreated`) de `writeTextAtomic` en `mods/thiscloud-gentle-panel/core/host-transport.js` a Linux, macOS y Windows.
- **Corrección (Rutas Windows y contrato multimodal)**: `buildMultimodalSubmitAction` en `mods/thiscloud-gentle-panel/core/actions.js` acepta `data` base64 y/o `path`, y todos los constructores `build*Path` recortan tanto `/` como `\` finales en `agentDir`.
- **Corrección (`thiscloud-inbox` multi-sesión y cero pérdida silenciosa)**: `sweepStaleComposerDirs` en `extensions/thiscloud-herdr-tui-sync.js` preserva los directorios vacíos de sesiones hermanas vivas (`desktop/sessions/*.json` con PID activo), `drainComposerInbox` auto-repara `activeInboxDir` ante `ENOENT`, `buildMultimodalUserContent` cae de `path` a `data` y falla explícitamente con `images_unreadable` si ninguna imagen pudo leerse, y `handleComposerSubmit` en `mods/thiscloud-gentle-panel/main.js` bloquea todo fallback solo-texto cuando hay imágenes adjuntas restaurando borrador y adjuntos con aviso visible.

## [0.11.4] — 2026-12-23

### Fix sistémico Windows (`.cmd`/`which`/bootstrap/voz/proveedores) y pestañas locales desde espacios remotos (`TMH-77`)
- **Corrección (Windows `.cmd`/`.exe`)**: agrega el ejecutor multiplataforma `prepareCrossPlatformSpawn` / `execCommandSync` en `runtime/herdr-stack-updater.mjs` (resolución `Path`/`PATHEXT`, escape endurecido `cmd.exe /d /s /c` contra `\r`/`\n`/`\0`, barras finales y expansión `%VAR%`) y lo adopta en `runtime/bootstrap.mjs` y `runtime/setup-voice.mjs`. Elimina los falsos negativos *«No detectado en esta máquina»* en **Integraciones → Instalación y módulos** y el error `spawnSync npm ENOENT` al instalar perfiles en Windows; suma detección de `gentle-ai.exe` en instalaciones bundled (`%LOCALAPPDATA%\gentle-shell\versions\...`) y `.venv\Scripts\python.exe` en Windows.
- **Corrección (Proveedores en Windows)**: elimina por completo las llamadas a `which` en `mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs`, agrega resolución multiplataforma de binarios y `node_modules` globales de Windows (`%APPDATA%\npm`, `%LOCALAPPDATA%\pnpm`, `%LOCALAPPDATA%\gentle-shell\bin`) y envuelve shims `.cmd`/`.bat` tanto en `execFileSync` como en `spawn` interactivo.
- **Corrección (Espacios remotos + Voz)**: agrega `resolveLocalHostTabAction()` en `mods/thiscloud-gentle-panel/core/host-transport.js` para que las acciones locales de Configuración (**Instalar perfil**, **Configurar voz offline**, **Iniciar sesión en GitHub**) abran siempre en un espacio local (`tab.new` con `space` + `folder` local, o `space.new` con `machine: ""`), evitando enviar rutas Windows locales a servidores Linux remotos. Empaqueta `runtime/setup-voice.mjs` en `tools/install.mjs`, `tools/build-release.mjs` e `installer/mod_install.go`.
- **Nuevo (Guarda estática)**: `tests/repo/architecture.test.mjs` prohíbe `which` y `execFileSync` desnudo sobre `npm`/`pnpm`/`gentle-shell`/`pi` en `runtime/`, `mods/` y `extensions/`.

## [0.11.3] — 2026-12-23

### Actualizador adaptativo multiusuario, trazabilidad completa y validación nativa multi-OS (`TMH-75`, `TMH-76`)
- **Nuevo (Actualizador adaptativo)**: `runtime/herdr-stack-updater.mjs` ya no depende de un repositorio Git local ni de configuración de desarrollador: resuelve automáticamente `checkout local` → **binario oficial de GitHub Releases** verificado con `SHA256SUMS.txt` (`crypto.timingSafeEqual`, borrando y abortando ante mismatch) → fallback a `tarball_url` + `tools/install.mjs` para arquitecturas sin binario precompilado. Preserva `discoverAgentDirs()` multi-home al instalar en el directorio estándar de Herdr.
- **Nuevo (Trazabilidad diagnóstica segura)**: cada `stack-update-*.log` escribe `DIAGNOSTIC HEADER` (OS/arch, Node, manifiesto, homes, binarios en PATH y estrategia), trazas `[CMD]`/`[CMD END]` en todos los scopes, resultados `[OK]`/`[FAILED]`/`[SKIPPED]` + `[HINT]`, `RUN SUMMARY` con sesiones recargadas/omitidas y redacción automática de secretos/ANSI antes de persistir a disco.
- **Nuevo (UI de Configuración)**: agrega botón de un clic **Copiar log** (`settings-updates-copy-log-btn`) y corrige la resolución de rutas Windows con `\` en `openStackUpdateLog`.
- **Corrección (Windows / Headless)**: endurece `installer/mod_install.go` con reintentos/backoff ante locks transitorios NTFS/antivirus/file-watcher y agrega validación estática ESM (`node --check`) de respaldo cuando `herdr-app check` corre en entornos headless sin servidor gráfico (manteniendo fallo estricto ante errores reales de JS o `ENOENT`).
- **Nuevo (CI pre-release macOS Apple Silicon)**: agrega matriz reusable `tools/verify-updater-matrix.mjs` (6 escenarios aislados M0–M5) y workflow `.github/workflows/macos-prerelease-verify.yml` en `macos-15` (ARM64) validado antes de publicar.

## [0.11.2] — 2026-12-23

### Actualizador multiplataforma Windows, `/reload` seguro y fin del bucle de caché (`TMH-74`)
- **Corrección (Windows)**: reemplaza la dependencia obligatoria del CLI externo `sqlite3` en `engram-backup` por respaldo atómico nativo vía `node:sqlite` (`VACUUM INTO` + `PRAGMA integrity_check;` con `busy_timeout` y fallback WAL) cuando `sqlite3` no está en `PATH`.
- **Corrección (Windows)**: reemplazo seguro de `engram.exe` en ejecución (`replaceBinarySafely` con renombrado `.old`/`.old.<pid>.<ts>` + rollback ante fallo), gestión condicional del daemon vía `engram ps`/`stop`/`restart`/`run -d` (sin iniciar un daemon si no corría ni llamar a `systemctl`) y healthcheck con `fetch()` nativo de Node.
- **Corrección (Windows / Progreso)**: enriquece `buildUpdaterEnv()` con rutas estándar de Windows (`%APPDATA%\npm`, `%LOCALAPPDATA%\pnpm`, `%LOCALAPPDATA%\gentle-shell\bin`, `Go\bin`, `nodejs`), agrega reintentos NTFS en `writeAtomicJson()` y emite heartbeat de progreso en vivo para etapas silenciosas largas (`gentle-shell upgrade --channel main`).
- **Corrección (Bucle y cachés)**: pasa SHAs esperados (`--expect-shell-sha`, `--expect-ai-sha`) con reintento/diagnóstico ante el desfase CDN de 60 s de GitHub (aceptando commits aún más nuevos en `main`), invalida `_resolvedGentleAiBin` viejo frente a `channel.json` (`prioritizeGentleAiCandidates()`), elimina la carrera lost-update en `fetchGithubApi()`, compacta payloads `/compare/` en `github-client-model.js` y resuelve el tag semver base real de Engram vía `git ls-remote --tags --refs`.
- **Nuevo**: `finalize-versions` ejecuta la recarga no destructiva post-update (`hc ls --json` → `hc send <addr> "/reload"` solo en sesiones `idle`/`done`, omitiendo `working`).

## [0.11.1] — 2026-12-23

### Hotfix crítico de actualizaciones y guarda estática `no-undef` (`TMH-73`)
- **Corrección**: restaura la lectura de `~/.pi/gentle-ai/channel.json` (`const channelInfo = parseChannelStateJson(channelRaw)`) dentro de `checkStackUpdates()` en `mods/thiscloud-gentle-panel/main.js`, eliminando el error `No se pudo consultar GitHub: channelInfo is not defined` y el bucle infinito de actualizaciones (el caché de versiones quedaba congelado tras completar el actualizador).
- **Corrección**: importa `home` desde `"herdr"` en `mods/thiscloud-sidebar/ui/agents.js` para que la guarda multiplataforma de `readLocalProcessEnv()` nunca dependa de un identificador sin declarar.
- **Nuevo**: agrega guarda estática repo-wide `no-undef` (AST con `acorn` + `eslint-scope` sobre todos los `.js`/`.mjs` de `mods/`, `extensions/`, `runtime/` y `tools/`, más aserciones explícitas para CI sin dependencias) en `tests/repo/architecture.test.mjs` para impedir que cualquier identificador sin declarar vuelva a pasar pruebas o CI.

## [0.11.0] — 2026-12-23

### Paridad completa de conexiones remotas sobre Herdr (`TMH-72`)
- **Nuevo**: transporte hexagonal local/remoto (`mods/thiscloud-gentle-panel/core/host-transport.js`) sobre `{ on: machine }` nativo de Herdr (`herdr.d.ts` + `hc`) con polling batched en un solo RPC, filtrado de PIDs muertos y symlinks (`lstatSync`), escrituras atómicas `0600` (`O_CREAT | O_EXCL`) con `utf8ToBase64` puro compatible con QuickJS (sin `Buffer`), soporte `createOnly` (`expected === null`) y chunking base64 (POSIX multi-argv `48 KiB` + Windows remoto streaming) para archivos `>96 KiB` sin `E2BIG`.
- **Nuevo**: aislamiento estricto por máquina (`SHARED_FEED_CACHE.remoteByMachine`, `fetchTerminalMeta` para `<machine>/<tX>`, `stripMachinePrefix`, `collectOtherTerminalPids` filtrado por máquina y coalescing `bucket.pendingForce`), eliminando fugas de modelos, perfiles, MCP, tareas o popovers locales hacia espacios remotos.
- **Nuevo**: paridad remota completa en Composer (envío, stop, modelo, effort, permisos, historial, `@files`), selector de modelos/perfiles, Modo de revisión (`gentle-ai` remoto), Files, Changes/Diff Inspector, File Viewer, Sessions (listar/renombrar/papelera), Usage, Settings, Job Inspector y MCP Inspector.
- **Nuevo**: sincronización remota de `herdr-panel-state.json` en `mods/thiscloud-tabs/` (con expansión `~/`, `lstatSync`, escritura `0600` atómica, dedup por máquina y reintento ante fallos transitorios) para ocultar el editor TUI duplicado también en servidores remotos.

### Soporte nativo multiplataforma Windows y personalización del Composer (`TMH-71`)
- **Nuevo**: ejecución 100 % multiplataforma (Linux, Windows y macOS) vía `core/platform-exec.js` sin `sh` ni utilidades Unix (`files-ops.js`, `herdr-stack-updater.mjs`, `new-menu-model.js`, `panel-state.js` y descubrimiento de `gentle-ai.exe` bundled en `%LOCALAPPDATA%\gentle-shell\versions\...` con ordenamiento semver numérico).
- **Nuevo**: pegado nativo `Ctrl+V` / `Cmd+V` en el Composer (`thiscloud_composer_paste`) con soporte de texto e imágenes en Windows/Linux/macOS y personalización del robot y diseño del Composer en **Configuración → Apariencia → Composer y diseño** (ocultar/mostrar robot, posición izquierda/derecha y ancho compacto/centrado/ancho completo).
- **Corrección**: elimina el botón duplicado «Gentle Shell» en la barra superior cuando existe el Activity Rail y evita que el preview flotante de adjuntos se superponga sobre los popups del composer (`COMPOSER_OVERLAY_POPUP_SHARED_KEY`).
- **Pruebas**: suite ampliada a `257` pruebas offline en `15` suites + `docs:check` + `go test ./...`, dos verificaciones independientes en verde y gate LabSecurity PASS.

## [0.10.0] — 2026-12-22

### Instalador nativo multiplataforma en Go (`TMH-68`)
- **Nuevo**: instalador binario autocontenido sin dependencias en `installer/` (`npm run build:release`) para **Linux (`amd64`/`arm64`)**, **Windows (`amd64`)** y **macOS (`arm64`)** con `release/SHA256SUMS.txt`.
- **Nuevo**: detección automática de Herdr Desktop contra `https://releases.herdr.dev/app/latest.json` (allowlist HTTPS + TLS 1.2+): instala o actualiza Herdr mediante su instalador oficial cuando falta o está viejo, despliega el mod completo y activa el layout `thiscloud-herdr` por defecto.

### Arquitectura limpia modular, capturas frescas y documentación accesible (`TMH-70`)
- **Cambio**: limpieza total del repositorio (elimina 10 carpetas fantasma vacías en `mods/`, copias duplicadas de `gpui-kit.d.ts` y basura local) y reorganización en **Clean + Screaming Architecture**:
  - `mods/thiscloud-gentle-panel/` separado en `core/` (con `feature-registry.js`), `shared/ui/`, `shell/` y 13 *vertical slices* en `features/`.
  - `mods/thiscloud-sidebar/` y `mods/thiscloud-tabs/` separados en `domain/` y `ui/`.
  - `scripts/` separado por responsabilidad en `runtime/`, `tools/` y `tests/` (incluyendo `tests/repo/architecture.test.mjs` con guardas de dependencia unidireccional), y `layouts/` + `themes/` agrupados bajo `presets/`.
- **Nuevo**: capturas en vivo actualizadas en `Xvfb`, guía desde cero para usuarios sin experiencia (`docs/getting-started.md` + `.en.md`), 6 guías detalladas por módulo en `docs/modules/`, `README.md` / `README.en.md` reescritos con **recuadro copiar-y-pegar de prompt único** y `skill/thiscloud-mod-herdr/` actualizada al instalador binario.

### Streaming de Jobs, Agentes vs Tools, Menús Contextuales y Actualizaciones (`TMH-65`–`TMH-67`, `TMH-69`)
- **Nuevo**: cierre persistente multi-sesión del banner de actualización completada (`current-run.json` CAS `dismissedAt`) y botón **`Último log`** en `Novedades y changelog` (`TMH-65`).
- **Nuevo**: streaming en vivo de salida en **Job Inspector** (`500 ms` + indicador `● En vivo` + vista previa en la card Jobs + `PYTHONUNBUFFERED=1`), diagnóstico real de salud en **General → Gentle Shell** (`models.json` opcional) y desacople agnóstico de bridges/proveedores (`TMH-66`).
- **Corrección**: fix sistémico de recorte de menús contextuales y popovers anclados en todos los mods (`computeContextMenuHeight`, auto-flip/viewport clamping con `readHerdrZoom(settings())` y scroll garantizado en `Files`, `AgentContextMenu` y `SpaceContextMenu`) (`TMH-67`).
- **Corrección**: separa claramente **tool calls** (`kind: "tool"`) de **subagentes reales** (`kind: "subagent"`) en el Avatar del composer (`count: 0` para tools), Activity Rail y card `Agents` (`2 tools` / `N running · M tools` + limpieza automática de entradas fantasma en `idle`) (`TMH-69`).

## [0.9.0] — 2026-12-22

### Panel de Jobs hexagonal, Inspector flotante y Aviso al Agente (`TMH-64`)
- **Nuevo**: arquitectura hexagonal de **Jobs** (`JobsPort` + `capabilities` en `cards/jobs-model.js`, `cards/jobs-view.js` y `cards/job-inspector-view.js`) montada debajo de **Agents** en la sección **Agentes**, con badge integrado en el Activity Rail y ventana flotante redimensionable para salida en vivo.
- **Nuevo**: extensión Pi dedicada `extensions/thiscloud-herdr-jobs.js` (sin mutar `gentle-pi` ni `pi`) que descubre `gentle:desktop:jobs-service/v1`, vincula `bash_background`/`monitor` a su grupo de procesos Linux (`PGID`) con guardia fail-closed por `startTimeJiffies`, soporta **Pausar (`SIGSTOP`)**, **Reanudar (`SIGCONT`)**, **Cancelar** (`SIGCONT` previo a `service.cancel` + fallback nativo `desktop/inbox`), **Relanzar vía agente** y notifica al agente en cada acción vía `pi.sendMessage` (`steer`).
- **Nuevo**: control real de **Pausar / Reanudar / Cancelar / Relanzar / Ver salida** en transcripciones Whisper (`extensions/thiscloud-herdr-transcribe/{runner.mjs,herdr-transcribe.py}`) preservando `pid`, `pgid`, `startTimeJiffies` y `unitName`.

### MCP sin caché, Bridges CLI multi-home, Voz Wayland y Actualizaciones (`TMH-57`–`TMH-63`)
- **Nuevo**: detección y actualización de paquetes de extensiones Pi multi-home (`--check-extensions`, `--scope extensions`) en Configuración → Actualizaciones (`TMH-57`).
- **Nuevo**: registro unificado multi-home de bridges CLI (`agy-cli`, `claude-bridge`, `opencode`, `codex`) con ícono compacto de inicio de sesión (`log-in.svg`) en **Integraciones**, sección **BRIDGES CLI** en **Proveedores** e ícono oficial `opencode.svg` (`TMH-61`).
- **Corrección**: reconexión forzada sin caché de servidores MCP (`mcp.json`, `authStorage.reload()` y `clearConfigValueCache()`), fix de timeout de 3.2 s y throttle de 1800 ms en GUI + botones inline de recarga y login en filas MCP (`TMH-63`).
- **Corrección**: elimina parpadeo Wayland/Vulkan en la barra superior de voz migrando **Spectrum Glow** a Quads nativos GPUI (`TMH-58`), corrige crash `startsWith(null)` al enviar solo adjuntos (`TMH-59`), alinea la clave compartida `thiscloud.new-menu.homes.v1` en `thiscloud-sidebar` (`TMH-60`) y precalienta el catálogo multi-home en arranque en frío desde `thiscloud-tabs` (`TMH-62`).
- **Pruebas**: suite ampliada a `231` pruebas en `12` suites + `docs:check`, verificación independiente en seguridad de señales `PGID`, sandbox aislado `Xvfb` y gate LabSecurity PASS (`0` bloqueantes, `0` secretos, `0` CVEs).

## [0.8.0] — 2026-12-20

### Dictado por voz, Diccionario nativo y Telemetría (`TMH-52`, `TMH-53`, `TMH-55`)
- **Nuevo**: streaming en vivo sin retrocesos al finalizar dictado (`carryover` en `scripts/herdr-voice-bridge.mjs` y limpieza de archivos huérfanos), límite ampliado a **15 minutos** (`900 s`) con cierre limpio en lugar de abortar y diccionario nativo de reemplazos `<appHome>/data/thiscloud-voice-replacements.tsv` con hot-reload por `mtime` en `extensions/thiscloud-herdr-voice/bridge.py` + `postprocess.py`.
- **Nuevo**: pantalla CRUD + probador en vivo de **Reemplazos de voz** en Configuración (`settings-modal-view.js` + `voice-replacements-model.js`) con pack genérico curado de **66 reglas** dev e IA afinadas desde telemetría real.
- **Corrección**: corrige `ReferenceError: spokenLines is not defined` en `finish()` de `scripts/herdr-voice-bridge.mjs`, suma telemetría privada por toma (`takes.jsonl`) + manejadores fatales y registra/expone `stderr` en `mods/thiscloud-gentle-panel/main.js`.

### Estabilidad QuickJS y Composer / TUI (`TMH-50`, `TMH-51`, `TMH-54`, `TMH-56`)
- **Nuevo**: supervisor no intrusivo de **auto-scroll al fondo** en `extensions/thiscloud-herdr-tui-sync.js` + `terminal.scroll` en `mods/thiscloud-gentle-panel/main.js`: baja al fondo al enviar instrucciones desde el composer, respeta scroll manual o selección activa y retorna automáticamente al fondo tras 5 minutos de inactividad arriba.
- **Corrección**: elimina OOM de QuickJS (`out of memory` → `Null"null"` en todas las vistas de Herdr) podando snapshots `desktop/thiscloud-mcp/*.json` de PIDs muertos en `extensions/thiscloud-herdr-mcp.js`, filtrando por sesiones vivas, deduplicando lecturas con `SHARED_FEED_CACHE`, serializando el polling de voz (`85 ms`) y cerrando timers/watchers en `close()` en los 3 mods (`thiscloud-gentle-panel`, `thiscloud-sidebar` y `thiscloud-tabs`).
- **Corrección**: bloquea pegado de imágenes/texto, tipeo suelto, historial, yank y editor externo en el editor TUI suprimido de Gentle Shell cuando el composer GPUI está activo (`thiscloud-herdr-tui-sync.js`), preservando diálogos modales y `/reload`.
- **Corrección**: corrige el recorte inferior del popover **Modo de revisión** (`review-mode-view.js` + `gentle-window-kit.js`) cuando `uiFontSize` sube a `14 px`+.
- **Pruebas**: suite ampliada a `211` pruebas en `11` suites + `docs:check`, stress test OOM con 120 archivos en `Xvfb :97` y gate LabSecurity PASS (`0` bloqueantes, `0` secretos).

## [0.7.0] — 2026-12-18

### Barra lateral izquierda (`thiscloud-sidebar`)
- **Nuevo**: nuevo mod autocontenido `mods/thiscloud-sidebar/` (sin mutar `sheet-side`), cableado en `layouts/thiscloud-herdr.json` (`sidebar-top`, `spaces` y `agents`) y desplegado automáticamente por `scripts/install.mjs`.
- **Quitado**: elimina la barra superior `Search or run` dejando el encabezado superior limpio con la marca `Thiscloud` y el botón para contraer/expandir la barra lateral.
- **Nuevo**: agrupa los spaces en **Activos** (detectados en vivo 1:1 desde `agents()`, siempre arriba y en orden alfabético natural case-insensitive compatible con QuickJS, manteniendo los worktrees vinculados junto a su checkout principal) e **Inactivos** (minimizables a una sola fila compacta desde el botón de ojo junto a `+` o clickeando el encabezado `Inactivos`, con estado persistido).
- **Nuevo**: buscador inline dentro de **Spaces** (`Buscar space...`) que filtra por nombre, repo, rama o carpeta mostrando coincidencias tanto activas como inactivas aunque los inactivos estén ocultos (`Escape` o `×` limpia y restaura el filtro; `Enter` salta al primer resultado).
- **Nuevo**: menú contextual con clic derecho en **Agents** (`Nueva sesión aquí` con `/new` o `/clear` en Claude Code, `Duplicar en nueva pestaña` preservando directorio y perfil multi-home sin crear worktree, `Interrumpir` cuando está en `working`, `Fijar arriba`/`Desfijar`, `Renombrar pestaña` y `Cerrar agente` según cantidad de panes) y menú contextual propio en **Spaces** (`Nueva sesión` en 1 clic, `Elegir agente` con perfiles multi-home y agentes instalados, `/new` + duplicar en spaces activos, `Nueva terminal`, `Renombrar`, `Worktrees`, `Color` y `Cerrar space`).
- **Pruebas**: nueva suite `scripts/test-thiscloud-sidebar.mjs` (`202` pruebas en `11` suites + guard tipográfico repo-wide y verificación en vivo en `Xvfb :97`).

## [0.6.3] — 2026-12-18

### Modales y Popovers
- **Corrección**: corrige el handler `onClose` de los overlays **Perfiles** (`profilesModal`) y **Esfuerzo** (`effortPopover`) en `mods/thiscloud-gentle-panel/main.js`, que referenciaban una variable `sm` inexistente (`ReferenceError`) antes de llamar a `closeOverlay(props().overlay)`, impidiendo cerrarlos con `×` o `Cerrar`.
- **Pruebas**: guard estático en `scripts/test-gentle-composer.mjs` que audita todas las ramas de modales/popovers de `render()` para evitar referencias indebidas a `sm.` / `settingsModal` (`190` pruebas en `10` suites).

## [0.6.2] — 2026-12-17

### Telemetría forward-compatible y To Do
- **Corrección**: `parseDesktopSnapshot()` y los parsers de feeds auxiliares en `feed.js` aceptan versiones menores forward-compatible (`v1.<minor>`) y preservan campos aditivos (`statuses`, `integrations`) con fusión deduplicada en `integrations-model.js`.
- **Corrección**: la card **To Do** (`todos-model.js`) y el **Activity Rail** (`rail-model.js`) soportan `dropped`/`abandoned`/`obsolete` y `status` de `gentle-shell 5.4.0+`, calculan el denominador planificado (`done + open`) sin contar tareas descartadas y confían en `todo.progress.open` ante futuros estados terminales.
- **Corrección**: aislamiento multi-terminal unificado (`buildMatchTarget` con `excludeTerminalPids`) en todos los llamados a `matchSessionSnapshot` (drawer, rail, composer y refresh) para evitar enganchar snapshots de terminales hermanas en el mismo repositorio, y watchers reactivos agregados para `desktop/thiscloud-statuses` y `desktop/thiscloud-commands`.
- **Corrección**: el fallback de Pi puro (`buildVanillaDesktopFeedSnapshot` en `thiscloud-herdr-tui-sync.js`) emite `context.window` y reconstruye `todo` desde la rama activa con `progress: { done, total, open }`; `stats-model.js` y `composer-model.js` aceptan `context.window ?? context.contextWindow` y `composer-model.js` interpreta `review.state` de `desktop-feed/v1`.

### Menú `+` multi-home y pantalla limpia de sesión
- **Nuevo**: menú `+` personalizado en `mods/thiscloud-tabs/` (`new-menu-model.js` + `main.js`, sin mutar `mods/new-menu` de Herdr) con autodetección 100 % genérica de todos los homes existentes de Gentle Shell y Pi (`~/.gentle-shell/config.json`, hermanos `~/.gentle-shell*`/`~/.pi*` y `<appHome>/gentle-shell-roots.json`), lanzamiento 1-clic con soporte automático de wrappers de shell (`gs-personal`, `gs-work`, `gs-<slug>`, `pi-<slug>`) o `gentle-shell --isolated` / `--home=<ruta>` / `PI_CODING_AGENT_DIR=... pi` directo, atajos `1..9`, íconos oficiales y formulario inline **`+ Home`** para agregar/quitar homes personalizados con persistencia CAS sincronizada con `feed.js` y `panel-state.js`.
- **Nuevo**: **Pantalla limpia de sesión** (activa por defecto dentro de Herdr y configurable desde Configuración → General → Gentle Shell): `thiscloud-herdr-tui-sync.js` suprime el banner inicial y los listados `[Context]`/`[Skills]`/`[Extensions]`/`[Skill warnings]` sin mutar `gentle-pi` ni `pi-coding-agent`, y limpia pantalla completa + scrollback de forma cross-platform (Linux, macOS y Windows) al iniciar nueva sesión (`/new`) o salir (`/quit`).
- **Nuevo**: selector **`Esta sesión | Global`** en la card **MCP Servers** (más botón rápido `Quitar de Global` / `Hacer Global` en el drawer) con acción atómica lossless `set_global_enabled` (`0o600`) sobre `<agentDir>/mcp.json` en `extensions/thiscloud-herdr-mcp.js`, permitiendo deshabilitar MCPs globales sin borrarlos y prenderlos bajo demanda por sesión.
- **Corrección**: aislamiento de borrador del composer (texto, adjuntos y posición de cursor) por terminal/pestaña al cambiar entre sesiones o espacios, evitando que el borrador escrito en una sesión aparezca en otra.
- **Nuevo**: envío (`steer`, `Enter`) y encolado en segundo plano (`followUp`, `Alt+Enter` o botón **`+ Cola`**) mientras el orquestador está en `Working` sin tapar el botón de detener (`×`), conectado directo a `pi.sendUserMessage(..., { deliverAs })` vía `thiscloud-inbox`.

### Voz y Pruebas
- **Corrección**: `scripts/herdr-voice-bridge.mjs` conecta `telemetry.mjs` (`starts.jsonl`) de forma tolerante a fallos en el callback `started` de `Controller` para registrar tiempos de arranque de dictado `F8`.
- **Pruebas**: suite ampliada a `189` pruebas en `10` suites cubriendo compatibilidad forward de telemetría, To Do `dropped`, aislamiento multi-terminal, menú `+` multi-home, pantalla limpia (`/new` y `/quit`), control global/sesión de MCP, borrador aislado y `followUp`/`steer` del composer, fallback Pi puro y `starts.jsonl`.

## [0.6.1] — 2026-12-15

### Apariencia y Tipografía en vivo
- **Nuevo**: escalador tipográfico proporcional en vivo (`scaleUiFontSize`, `createUiFontScaler` y `resolveUiFontScaler` en `typography-model.js`) con identidad exacta en la línea base de `13 px`, sincronización reactiva de `thiscloud-tabs` vía `shared("thiscloud.typographyPrefs.v1")` y guard estático repo-wide que impide reintroducir literales `.text_size(<número>)` fijos en `mods/`.
- **Corrección**: todas las cards de la barra lateral derecha (`agents`, `changes`, `todos`, `stats`, `integrations`, `mcp`, `sessions`, `files`), el header/footer del panel, el activity rail, el composer (`Textarea` + 7 popovers), todos los modales/inspectores y las subpáginas de Configuración ahora escalan en vivo con `uiFontSize` y propagan `uiFont`/`monoFont`.
- **Corrección**: ajuste `flex_initial()` en `#composer-model-pill` para que `$ 0.00`, el anillo de contexto y el botón enviar nunca se recorten al subir el tamaño tipográfico en paneles angostos.

### Motor de voz y Pruebas
- **Nuevo**: suite unitaria offline dedicada en `scripts/test-herdr-voice.mjs` (registrada en `npm run test`, llevando la suite a `169` pruebas en `9` suites) que valida los módulos internos JS y Python de `extensions/thiscloud-herdr-voice/` (`engines.mjs`, `FallbackTransport`, `Controller`, `LineDecoder`, `pcmBands`/`LevelMeter`, `capture`, `Transport`, `pvrecorder-resolve`, `telemetry`, `postprocess.py`, `parakeet_engine.py`, `bridge.py` y sesión `AF_UNIX` de `voice_server.py` con rechazo `busy` concurrente).

## [0.6.0] — 2026-12-15

### Composer y Pi puro
- **Nuevo**: menú desplegable hacia arriba de acciones rápidas en la toolbar del composer (`Nueva sesión`, `Recargar`, `Configuración`, `Salir`).
- **Nuevo**: soporte adaptable para Pi puro (`@earendil-works/pi-coding-agent` standalone sin Gentle Shell) con fallback `desktop-feed/v1` (`0600`) dormido bajo Gentle Shell, auto-descubrimiento de `~/.pi/agent` y resolución standalone de proveedores.
- **Corrección**: rotación multi-agente del avatar (`snapshot.agents.items` y `companion.activity.active`) con badge numérico dedicado en la esquina inferior derecha y lectura de sesiones `>1 MiB`.
- **Corrección**: aislamiento de `herdr-panel-state.json` frente a sandboxes e instancias secundarias de Herdr (`exclusive: true` y guardia de rutas temporales).

### Apariencia, Tipografía y Marca
- **Nuevo**: 9 presets de temas estilo Gentle GPUI (`Rosefall Pink`, `Gentleman-Cute`, `Gentleman-Sexy`, `Gentle`, `Gentle Light`, `Studio`, `Studio Light`, `Clay`, `Clay Light`) aplicados en vivo vía `app.theme` con 0 % de overhead GPU/RAM.
- **Nuevo**: editor rápido de acento en vivo, Importar/Exportar JSON (compatible con Herdr y Gentle GPUI), controles live de tamaño UI (`10–20 px`) y monospace (`10–28 px`), selectores de fuentes instaladas y **Mesa de lectura** interactiva en Tipografía.
- **Nuevo**: 32 íconos oficiales del kit de artes gráficas para apps, CLIs y proveedores de terceros en Integraciones, Actualizaciones, Novedades, Proveedores y card lateral.

### Voz offline y Transcripción
- **Nuevo**: motor de dictado de voz offline autocontenido en `extensions/thiscloud-herdr-voice/` (`Parakeet TDT 0.6B v3 int8` CPU / `Whisper NPU-GPU` / `Moonshine`) y bootstrap guiado `npm run setup:voice`.
- **Corrección**: `runner.mjs` omite ruedas CUDA automáticamente en equipos sin GPU NVIDIA y maneja rutas con espacios.

### Proveedores, MCP, Actualizaciones y Documentación
- **Nuevo**: sección **Bridges CLI** (`Antigravity CLI` vía `agy login`/`logout` sin tocar `auth.json`) y acción rápida en `INTEGRATIONS`.
- **Nuevo**: panel interactivo e inspector flotante de **MCP Servers** por sesión (`thiscloud-herdr-mcp.js`) con catálogo multi-home y modo `codemode`.
- **Nuevo**: actualizador estructurado por UI (`herdr-stack-updater.mjs`) con barra de progreso en vivo, consola streaming con `Seguir EOF`, ventana flotante de log completo, reintento, cierre `✕`, soporte dedicado para **Actualizar Thiscloud Mod** sin terminal (y persistencia de página ante hot-reload) y autenticación oficial vía `GitHub CLI` (`5.000 req/h` con caché ETag `304`).
- **Nuevo**: documentación bilingüe renovada (`README.md`, `README.en.md`, `docs/architecture.md/.en.md`), portada hero oficial, galería de 6 capturas en instancia aislada y skill portable en `skill/thiscloud-mod-herdr/`.

## [0.5.0] — 2026-12-15

### Configuración y Actualizaciones
- **Nuevo**: vista `Configuración → Actualizaciones` y badge de estado sobre el control de zoom en el Activity Rail.
- **Corrección**: interceptación de `Tab`, historial `↑`/`↓` en GPUI (`> Input`) y auto-scroll en dictado multilínea.

## [0.4.0] — 2026-12-14

### Ventanas flotantes y Visor de archivos
- **Nuevo**: conversión de todos los modales a ventanas flotantes arrastrables y redimensionables (`kind: window`, `frame: none`) con kit tipográfico `IBM Plex Sans + Lilex`.
- **Nuevo**: visor de archivos con vista previa de imágenes, SVG, Markdown/HTML, soft-wrap y formateador determinista.
- **Nuevo**: streaming en vivo del dictado con 3 ondas espectrales `paint_path` y mascota RGBA sin bordes con animación eléctrica.

## [0.3.0] — 2026-12-14

### Composer e Integraciones
- **Nuevo**: comandos slash sin límite, historial persistente por sesión, popovers separados de `Contexto` y `$ Uso`, estados de extensiones en `INTEGRATIONS` y descubrimiento multi-home.
- **Corrección**: aislamiento por PID de múltiples sesiones en el mismo repositorio y atajo global `F8` aislado en `pi-voice.slice`.

## [0.2.0] — 2026-12-14

### Panel lateral, Modelos y Proveedores
- **Nuevo**: Activity Rail de 8 secciones, selector de modelos en vivo, gestor de perfiles lossless, modal nativo de Proveedores, modal de Uso (`Suscripción` + `Estadísticas locales`), popover de Esfuerzo y popover de Permisos.
- **Seguridad**: endurecimiento de validación, permisos `0600` y aislamiento de credenciales.

## [0.1.0] — 2026-11-20

### Base inicial
- **Nuevo**: creación del repositorio `Thiscloud Mod Herdr` basado en Gentle Shell (`herdr/`), layout `thiscloud-herdr`, tema `rosefall-pink`, política de PR, CI y avisos de terceros.
