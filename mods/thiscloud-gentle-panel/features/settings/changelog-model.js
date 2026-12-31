/**
 * Pure changelog data & GitHub release/commit normalizer modeled after Thiscloud Center's
 * `WhatsNewPage` (2-column editorial layout, version marks, module grouping, fixed kind badges).
 */

import { compareCommitSha, extractMainShaFromVersion } from "./stack-updates-model.js";

export const CHANGE_KIND_LABELS = {
  added: "Nuevo",
  changed: "Cambio",
  fixed: "Corrección",
  security: "Seguridad",
  removed: "Quitado",
};

export const CHANGELOG_PRODUCTS = [
  {
    id: "thiscloud-mod",
    label: "Thiscloud Mod",
    repo: "mdesantis1984/thiscloud-mod-herdr",
    apiKind: "bundled",
    sourceLabel: "Historial oficial del repositorio",
  },
  {
    id: "gentle-shell",
    label: "Gentle Shell",
    repo: "Gentleman-Programming/gentle-shell",
    apiKind: "github-releases-or-commits",
    sourceLabel: "github.com/Gentleman-Programming/gentle-shell",
  },
  {
    id: "gentle-ai",
    label: "Gentle AI",
    repo: "Gentleman-Programming/gentle-ai",
    apiKind: "github-releases-or-commits",
    sourceLabel: "github.com/Gentleman-Programming/gentle-ai",
  },
  {
    id: "engram",
    label: "Engram",
    repo: "Gentleman-Programming/engram",
    apiKind: "github-releases-or-commits",
    sourceLabel: "github.com/Gentleman-Programming/engram",
  },
  {
    id: "pi",
    label: "Pi",
    repo: "earendil-works/pi",
    apiKind: "github-releases-or-commits",
    sourceLabel: "github.com/earendil-works/pi",
  },
  {
    id: "herdr",
    label: "Herdr",
    repo: null,
    apiKind: "herdr-native",
    sourceLabel: "herdr.dev (app.whats_new)",
  },
];

export const THISCLOUD_MOD_CHANGELOG = [
  {
    version: "0.13.1",
    date: "2026-12-30",
    dateLabel: "30 dic 2026",
    title: "Arranque TUI limpio sin avisos tardíos y documentación/créditos completos de TinyASR",
    modules: [
      {
        section: "panel",
        label: "TUI Sync y Pantalla Limpia",
        items: [
          { kind: "fixed", text: "Filtra avisos ruidosos tardíos al iniciar sesión (`Package Updates Available`, `Gentle Vim unsupported`, `el Gentleman applied saved model config`, toasts de bridges/emotes) cuando «Pantalla limpia de sesión» está activa, manteniendo cero asignaciones en frames normales y preservando divisores del chat." },
        ],
      },
      {
        section: "voice",
        label: "Documentación, Flujos y Créditos de Voz",
        items: [
          { kind: "changed", text: "Actualiza `README` (ES/EN), recetas oficiales de Herdr Gallery, diagramas Mermaid de arquitectura y flujo `F8`/adjuntos `📎`, tabla comparativa de motores y skill portable para reflejar **Telegram TinyASR INT4**." },
          { kind: "added", text: "Incorpora los créditos y licencias completos en `THIRD_PARTY_NOTICES.md` para **Telegram TinyASR** (Apache-2.0 §4), **Silero VAD** (MIT) y **YODAS v3** (CC BY 3.0)." },
        ],
      },
    ],
  },
  {
    version: "0.13.0",
    date: "2026-12-30",
    dateLabel: "30 dic 2026",
    title: "Telegram TinyASR INT4 nativo para dictado por voz (F8) y transcripción de adjuntos",
    modules: [
      {
        section: "voice",
        label: "Dictado por voz (F8), Adjuntos y Configuración",
        items: [
          { kind: "added", text: "Integra el binario nativo Rust `thiscloud-tinyasr` (`1.8 MB`, cero dependencias externas) con `serve-stdio` (streaming real + Silero VAD + EOU + context biasing BPE + reemplazos hot-reload + voseo) y `transcribe-file` (`tinylid` auto-idioma, párrafos `tinypar` y fail-closed en `ffmpeg`)." },
          { kind: "changed", text: "Prioriza `TinyASR INT4 · CPU` en modo `auto` reduciendo ~12–15× el consumo de RAM (`~1.15 GiB → ~90 MiB` pico, `0 MB` retenida en reposo) y ~17× el disco (`745 MB → ~45 MB`), manteniendo fallback automático a Parakeet y `faster-whisper large-v3`." },
          { kind: "added", text: "Agrega la card «Motor de voz y transcripción local» en *Configuración → Dictado y onda de voz* (selector de motor `F8`, motor de adjuntos `📎` e idioma `es`/`en`/`pt`/`it`/`auto`) y soporte multiplataforma en `setup-voice.mjs` e instaladores Linux/Windows/macOS." },
        ],
      },
    ],
  },
  {
    version: "0.12.4",
    date: "2026-12-29",
    dateLabel: "29 dic 2026",
    title: "Eliminación de picos de CPU y syscalls en turnos activos (working) en herdr-app y pi",
    modules: [
      {
        section: "panel",
        label: "Tabs, Composer y TUI Sync",
        items: [
          { kind: "changed", text: "Reemplaza el header built-in `sheet-pane` por el modo `pane-header` multiplataforma sin loop VSync en `thiscloud-tabs`, bajando el CPU en `working` de `24.10%–26.99%` a `0.40%–0.70%` y manteniendo `0.50%` en reposo (`inotify=10`)." },
          { kind: "changed", text: "Aísla la mascota del composer en la entidad hoja retenida `ComposerMascotView` (`cx.new` + `cx.notify(entity)`), elimina `.loop(\"top\")` VSync y ajusta su cadencia a `600 ms` sin invalidar el composer completo." },
          { kind: "changed", text: "Pausa el watchdog de `80 ms` (`12.5 Hz`) del prompt oculto de Gentle Shell en `thiscloud-herdr-tui-sync.js` mientras `editorSuppressed` está activo (`-100%` write syscalls del prompt oculto), con restauración segura por `!child.disposed`." },
        ],
      },
    ],
  },
  {
    version: "0.12.3",
    date: "2026-12-29",
    dateLabel: "29 dic 2026",
    title: "Reducción radical de CPU del main thread, syscalls y watchers inotify en herdr-app",
    modules: [
      {
        section: "panel",
        label: "Panel, Sidebar, Tabs y TUI Sync",
        items: [
          { kind: "changed", text: "Elimina loops VSync `.spin(900)` continuos en `agents.js` y `thiscloud-tabs`, acota `mascotTimer` (`240 ms` con gating de visibilidad de ancestros), voz (`110 ms`) y modales/inspectores, bajando el CPU de `herdr-app` de `11.49%` a `0.50%`." },
          { kind: "changed", text: "Limita watchers `.git` y de subdirectorios a espacios/homes vivos (`inotify_fds: 44 → 10–13`), agrega memoización raw/digest (`lightDigest`/`heavyDigest`) con fallback `15 s` y desacopla `thiscloud-statuses` en `thiscloud-herdr-tui-sync.js` (`syscw/s: 382–447 → 23/s`)." },
          { kind: "fixed", text: "Alinea el badge `working` vs `idle` en la card `Agents` durante turnos activos entre tools sin sumar polling ni inflar el rail." },
        ],
      },
    ],
  },
  {
    version: "0.12.2",
    date: "2026-12-28",
    dateLabel: "28 dic 2026",
    title: "Limpieza nativa post-actualización: apagado seguro de voice_server.py, barrido desktop/ y caché",
    modules: [
      {
        section: "updates",
        label: "Actualizador y Motor de voz offline",
        items: [
          { kind: "added", text: "Nuevo comando atómico `SERVER_SHUTDOWN` + `server.pid` en `voice_server.py`: responde `busy` sin interrumpir si estás dictando y cierra limpio liberando RAM/swap si está en reposo." },
          { kind: "added", text: "Limpieza automática post-actualización (`cleanupPostUpdateRuntimeState`) en `herdr-stack-updater.mjs` (UI) y `tools/install.mjs` (CLI): limpia caché `jiti`, barre huérfanos muertos en `desktop/` de todos los homes sin tocar sesiones vivas, poda adjuntos >24 h y detiene daemons viejos de voz en reposo." },
        ],
      },
    ],
  },
  {
    version: "0.12.1",
    date: "2026-12-28",
    dateLabel: "28 dic 2026",
    title: "Optimización integral de CPU/RAM y latencia de sesiones en panel, TUI, sidebar y voz",
    modules: [
      {
        section: "panel",
        label: "Panel, Composer y Tabs (P0)",
        items: [
          { kind: "fixed", text: "Corte del fall-through en `composerMode.init()` y coordinador único `SHARED_FEED_CACHE` (`core/perf-coordinator.js`): 1 solo set de watchers por root, caché compartida de PIDs con TTL de `15 s`, debounce trailing-edge de `150 ms` y fix del bypass de `needsMcp`." },
          { kind: "fixed", text: "Eliminación de side-effects periódicos en `render()` (`gentle-ai` TTL `5 m`, historial `30 s`, transcripción solo con job activo y ventana enfocada) y memoización de `syncPanel()`/`savedPanels()` en `thiscloud-tabs`." },
        ],
      },
      {
        section: "composer",
        label: "Latencia TUI, Extensiones, Sidebar y Voz (P1–P3)",
        items: [
          { kind: "fixed", text: "Fast-path zero-copy + memoización en `filterYoloBannerLines`, salida de `syncExtensionStatuses` de `widget.render()`, eliminación del doble `JSON.parse` en el inbox, timeouts de fallback acotados en el composer y polling redundante con `fs.watch` relajado a `2.5 s` (`15 s` en estado MCP)." },
          { kind: "fixed", text: "Limpieza automática en `session_shutdown` y barrido unificado de huérfanos en `desktop/thiscloud-{jobs,mcp}*` y `thiscloud-outbox`, más throttling del loop/git (`--no-optional-locks`, `rev-parse` combinado, debounce y TTLs escalonados hasta `5 m`) en `thiscloud-sidebar`." },
          { kind: "changed", text: "Idle timeout por defecto en `voice_server.py` reducido de `90` a `15` min (override vía `PI_VOICE_IDLE_MINUTES`) y cadencia de decodificación streaming ajustada a `0.8 s` en `bridge.py` (`PI_VOICE_UPDATE_INTERVAL`)." },
        ],
      },
    ],
  },
  {
    version: "0.12.0",
    date: "2026-12-28",
    dateLabel: "28 dic 2026",
    title: "Card «Notas» tipo post-it inline, contraste adaptativo, alcance espacio/agente y exportación",
    modules: [
      {
        section: "panel",
        label: "Notas (Post-its inline en Activity Rail)",
        items: [
          { kind: "added", text: "Nueva sección **Notas** debajo de **To Do** con tarjetas tipo post-it apiladas verticalmente, edición 100% inline con mini-ribbon desplegable (`B`, `I`, `U`, `S`, `•`, `1.`, tamaños `S/M/L/XL`, color de fuente y 7 colores de post-it) y botones de **Copiar**, **Pegar**, **Fijar** y **Eliminar** en cabecera." },
          { kind: "added", text: "Paletas de post-it y color de fuente adaptadas automáticamente al tema oscuro o claro de Herdr para mantener el cursor titilante de GPUI siempre visible." },
          { kind: "added", text: "Aislamiento estricto por **espacio de trabajo + agente** (con seguimiento de sesiones reanudadas por `sessionId`), persistencia durable CAS en `<appHome>/data/thiscloud-notes/notes.json` y botón **Exportar** a Markdown con acciones **Abrir** y **Copiar**." },
        ],
      },
    ],
  },
  {
    version: "0.11.6",
    date: "2026-12-27",
    dateLabel: "27 dic 2026",
    title: "Sonda cross-platform gentle-shell autocontenido, UI honesta y modelos multi-home",
    modules: [
      {
        section: "updates",
        label: "Actualizaciones, Windows y Gentle Shell autocontenido",
        items: [
          { kind: "added", text: "Nueva sonda `--probe-versions` en `herdr-stack-updater.mjs` que detecta `gentle-shell` (incluyendo shims `.cmd` en Windows), `pi`, `gentle-ai` embebido en `gentle-pi/.gentle-ai/v*/`, `engram` y la ruta real del lanzador en **General / Gentle Shell**." },
          { kind: "fixed", text: "Estado honesto en Actualizaciones e Integraciones: distingue `Incluido en Gentle Shell` de `sin verificar`, nunca pinta badge verde `Al día` si `Gentle Shell` no pudo verificarse y marca `Pi standalone` como `Incluido` cuando `gentle-shell` está instalado." },
          { kind: "fixed", text: "Eliminados los últimos `which` del actualizador con aislamiento fail-closed y guarda estática reforzada para Windows." },
        ],
      },
      {
        section: "composer",
        label: "Extensiones multi-home y Selector de modelos",
        items: [
          { kind: "fixed", text: "`resolveAgentDir` en `tui-sync`, `mcp` y `jobs` deriva el home desde su propia carpeta `extensions/` (`import.meta.url`), evitando que sesiones en `~/.pi/agent` escriban o escuchen en `~/.gentle-shell/agent`." },
          { kind: "fixed", text: "Refresco automático de `thiscloud-models` en `resources_discover` y diferido post-arranque para bridges CLI (`Codex CLI`), filtrado de centinelas `unknown/unknown` como «Sin modelo» y avisos visibles si falla `set_model`." },
        ],
      },
    ],
  },
  {
    version: "0.11.5",
    date: "2026-12-23",
    dateLabel: "23 dic 2026",
    title: "Imágenes multimodales en sesiones remotas y blindaje de thiscloud-inbox",
    modules: [
      {
        section: "composer",
        label: "Composer Multimodal y Sesiones Remotas",
        items: [
          { kind: "fixed", text: "Las imágenes pegadas o adjuntadas en el Composer desde una sesión SSH remota ahora se codifican localmente en base64 y viajan por escritura atómica chunked (Linux, macOS y Windows) sin depender de rutas locales inaccesibles en el servidor." },
          { kind: "fixed", text: "`sweepStaleComposerDirs` preserva los directorios `thiscloud-inbox` y `thiscloud-outbox` de sesiones hermanas activas (`desktop/sessions/*.json` con PID vivo) y `drainComposerInbox` auto-repara su carpeta ante `ENOENT`." },
          { kind: "fixed", text: "Cero degradación silenciosa cuando hay imágenes adjuntas: `buildMultimodalUserContent` devuelve `images_unreadable` si no logra decodificarlas y el Composer bloquea fallbacks solo-texto restaurando borrador y adjuntos con aviso claro." },
        ],
      },
    ],
  },
  {
    version: "0.11.4",
    date: "2026-12-23",
    dateLabel: "23 dic 2026",
    title: "Fix sistémico Windows (.cmd/which/bootstrap/voz/proveedores) y pestañas locales",
    modules: [
      {
        section: "updates",
        label: "Compatibilidad Windows y Espacios Remotos",
        items: [
          { kind: "fixed", text: "Ejecución nativa de shims `.cmd`/`.exe` en `herdr-bootstrap.mjs`, `setup-voice.mjs` y `providers-helper.mjs` (con escape endurecido `cmd.exe /d /s /c`, cero `which`, detección de `gentle-ai.exe` bundled y `.venv\\Scripts\\python.exe`), eliminando falsos negativos «No detectado» y `spawnSync npm ENOENT` en Windows." },
          { kind: "fixed", text: "Las acciones locales de Configuración (instalar perfil, configurar voz offline, iniciar sesión en GitHub) ahora abren siempre en un espacio local (`space` + `folder` local o `space.new` con `machine: \"\"`) incluso cuando se disparan desde un espacio SSH remoto." },
          { kind: "added", text: "Empaquetado de `setup-voice.mjs` en todos los instaladores y nueva guarda estática repo-wide en `architecture.test.mjs` que impide regresiones de `which` o `execFileSync` desnudo en Windows." },
        ],
      },
    ],
  },
  {
    version: "0.11.3",
    date: "2026-12-23",
    dateLabel: "23 dic 2026",
    title: "Actualizador adaptativo multiusuario, trazabilidad completa y verificación macOS ARM64",
    modules: [
      {
        section: "updates",
        label: "Actualizador Adaptativo y Diagnóstico",
        items: [
          { kind: "added", text: "Auto-actualización multiusuario sin repositorio Git local: cadena adaptativa `repo local` → binario oficial de GitHub Releases verificado con `SHA256SUMS.txt` (`timingSafeEqual`) → fallback a `tarball_url`, preservando multi-home de extensiones Pi." },
          { kind: "added", text: "Trazabilidad completa y saneada en cada `stack-update-*.log` (`DIAGNOSTIC HEADER`, trazas `[CMD]` en todos los scopes, `[HINT]`, `RUN SUMMARY` con sesiones y redacción de secretos en disco) + botón **Copiar log** en Configuración con soporte de rutas Windows." },
          { kind: "fixed", text: "Reintentos/backoff ante locks transitorios de Windows NTFS en el instalador nativo Go y validación estática ESM (`node --check`) de respaldo cuando `herdr-app check` corre en entornos headless." },
          { kind: "added", text: "Matriz reusable `tools/verify-updater-matrix.mjs` y workflow pre-release en `macos-15` (Apple Silicon ARM64) validando el binario nativo antes de cada release." },
        ],
      },
    ],
  },
  {
    version: "0.11.2",
    date: "2026-12-23",
    dateLabel: "23 dic 2026",
    title: "Actualizador multiplataforma Windows, /reload seguro y fin del bucle de caché",
    modules: [
      {
        section: "updates",
        label: "Actualizaciones Multiplataforma y Caché",
        items: [
          { kind: "fixed", text: "Backup SQLite de Engram 100 % multiplataforma con `node:sqlite` (`VACUUM INTO` + `PRAGMA integrity_check;`) cuando falta `sqlite3` en `PATH` (Windows), reemplazo seguro de `engram.exe` en uso (`.old` + rollback), reinicio condicional vía `engram` CLI + `fetch()` `/health` y heartbeat de progreso en vivo." },
          { kind: "fixed", text: "Elimina falsos bucles por caché CDN de 60 s de GitHub (`--expect-shell-sha`/`--expect-ai-sha` con reintento y exit `75`), invalida `_resolvedGentleAiBin` viejo frente a `channel.json`, serializa el guardado de `githubApiCache` compactando `/compare/` y resuelve el tag semver real de Engram." },
          { kind: "added", text: "Recarga segura automática al finalizar actualizaciones: envía `/reload` vía `hc` solo a sesiones `idle`/`done` sin interrumpir sesiones `working`." },
        ],
      },
    ],
  },
  {
    version: "0.11.1",
    date: "2026-12-23",
    dateLabel: "23 dic 2026",
    title: "Hotfix crítico de actualizaciones (channelInfo) y guarda estática no-undef",
    modules: [
      {
        section: "updates",
        label: "Actualizaciones y Estabilidad",
        items: [
          { kind: "fixed", text: "Restaura `channelInfo` en `checkStackUpdates()` eliminando `No se pudo consultar GitHub: channelInfo is not defined` y el bucle infinito al refrescar versiones tras actualizar el stack." },
          { kind: "fixed", text: "Importa `home` desde `herdr` en `thiscloud-sidebar/ui/agents.js` y suma una guarda estática AST `no-undef` en `npm run check` sobre todo el repositorio." },
        ],
      },
    ],
  },
  {
    version: "0.11.0",
    date: "2026-12-23",
    dateLabel: "23 dic 2026",
    title: "Paridad completa de conexiones remotas, soporte nativo Windows y diseño del Composer",
    modules: [
      {
        section: "remote",
        label: "Conexiones remotas sobre Herdr ({ on: machine })",
        items: [
          { kind: "added", text: "Transporte hexagonal local/remoto con polling batched en un solo RPC, escrituras atómicas `0600` QuickJS-safe con chunking `>96 KiB` y aislamiento estricto por máquina (sin fugas de modelos ni sesiones locales)." },
          { kind: "added", text: "Paridad completa en espacios remotos para Composer, selector de modelos/perfiles, Modo de revisión, Files, Diff Inspector, File Viewer, Sessions, Usage, Settings, Job Inspector y MCP Inspector." },
          { kind: "added", text: "Sincronización remota de `herdr-panel-state.json` en `thiscloud-tabs` para ocultar el editor TUI duplicado también en servidores SSH." },
        ],
      },
      {
        section: "composer",
        label: "Soporte nativo Windows y Composer personalizable",
        items: [
          { kind: "added", text: "Ejecución 100 % multiplataforma sin `sh` ni comandos Unix en Windows/Linux/macOS (actualizador, Files, menú `+`, papelera y descubrimiento automático de `gentle-ai.exe` bundled)." },
          { kind: "added", text: "Pegado `Ctrl+V`/`Cmd+V` de texto e imágenes en el Composer y nueva sección **Apariencia → Composer y diseño** (mostrar/ocultar robot, posición izquierda/derecha y ancho del input)." },
          { kind: "fixed", text: "Quita el botón duplicado «Gentle Shell» en la barra superior cuando está el Activity Rail y evita superposición del preview de adjuntos sobre popups del Composer." },
        ],
      },
    ],
  },
  {
    version: "0.10.0",
    date: "2026-12-22",
    dateLabel: "22 dic 2026",
    title: "Instalador binario multiplataforma, Clean Architecture modular, Jobs en vivo y fixes de UI",
    modules: [
      {
        section: "installer",
        label: "Instalador Multiplataforma y Clean Architecture",
        items: [
          { kind: "added", text: "Instalador binario nativo en Go para Linux, Windows y macOS (`release/`) que detecta e instala/actualiza Herdr oficialmente y deja `thiscloud-herdr` por defecto." },
          { kind: "changed", text: "Reorganización del repositorio en Clean + Screaming Architecture (`core/`, `shared/`, `shell/`, 13 vertical slices en `features/`, `runtime/`, `presets/`, `tools/` y `tests/`) con guardas arquitectónicas TDD." },
          { kind: "added", text: "Documentación completa para principiantes (`docs/getting-started.md`), 6 guías en `docs/modules/`, capturas frescas en vivo, `skill/thiscloud-mod-herdr/` actualizada y prompt único copiar-y-pegar." },
        ],
      },
      {
        section: "agents",
        label: "Jobs en vivo, Agentes vs Tools, Menús Contextuales y Actualizaciones",
        items: [
          { kind: "added", text: "Streaming en vivo en Job Inspector (`● En vivo` cada 500 ms + vista previa en la card), cierre persistente del cartel de actualización completada y botón `Último log` en Changelog." },
          { kind: "fixed", text: "Corrige recorte de menús contextuales y popovers en todos los mods con auto-flip/viewport clamping por zoom real y scroll garantizado." },
          { kind: "fixed", text: "Separa tool calls de subagentes reales en Avatar, Activity Rail y card Agents (`2 tools` vs `N running`), eliminando entradas fantasma en `idle`, y corrige salud real de Gentle Shell cuando `models.json` es opcional." },
        ],
      },
    ],
  },
  {
    version: "0.9.0",
    date: "2026-12-22",
    dateLabel: "22 dic 2026",
    title: "Panel de Jobs hexagonal con control PGID, MCP sin caché y bridges CLI multi-home",
    modules: [
      {
        section: "jobs",
        label: "Panel de Jobs y Control de Procesos",
        items: [
          { kind: "added", text: "Card Jobs hexagonal debajo de Agents con matriz de capacidades (`GentleJobsAdapter` + `TranscribeJobsAdapter`), Job Inspector flotante en vivo y badge integrado en Activity Rail." },
          { kind: "added", text: "Extensión `thiscloud-herdr-jobs.js` con pausa/reanudación `SIGSTOP`/`SIGCONT` sobre `PGID` (guardia fail-closed `startTimeJiffies`), cancelación segura, relanzado vía agente y notificaciones `steer` al agente." },
          { kind: "added", text: "Controles reales de pausar, reanudar, cancelar y relanzar transcripciones Whisper en `thiscloud-herdr-transcribe`." },
        ],
      },
      {
        section: "mcp",
        label: "MCP, Bridges CLI, Voz Wayland y Actualizaciones",
        items: [
          { kind: "added", text: "Actualización multi-home de paquetes de extensiones Pi (`--scope extensions`) y login directo para bridges CLI en Integraciones y Proveedores." },
          { kind: "fixed", text: "Reconexión forzada sin caché de servidores MCP con botones inline y corrección de timeout/throttle en GUI." },
          { kind: "fixed", text: "Elimina parpadeo Wayland/Vulkan en la barra de voz (Quads GPUI nativos), corrige envío con solo adjuntos y unifica la clave multi-home en `thiscloud-sidebar` + `thiscloud-tabs`." },
        ],
      },
    ],
  },
  {
    version: "0.8.0",
    date: "2026-12-20",
    dateLabel: "20 dic 2026",
    title: "Estabilidad QuickJS anti-OOM, voz 15 min con diccionario nativo y auto-scroll TUI",
    modules: [
      {
        section: "voice",
        label: "Dictado por voz y Diccionario nativo",
        items: [
          { kind: "added", text: "Streaming en vivo sin retrocesos al finalizar dictado, límite ampliado a 15 minutos con cierre limpio y diccionario nativo `thiscloud-voice-replacements.tsv` con hot-reload." },
          { kind: "added", text: "Editor CRUD y probador en vivo de Reemplazos de voz en Configuración con pack curado de 66 reglas dev e IA." },
          { kind: "fixed", text: "Corrige ReferenceError de `spokenLines` al finalizar dictado y suma telemetría privada `takes.jsonl` y diagnósticos `stderr`." },
        ],
      },
      {
        section: "composer",
        label: "Estabilidad QuickJS, Composer y TUI",
        items: [
          { kind: "added", text: "Auto-scroll no intrusivo al fondo al enviar instrucciones desde el composer, respetando lectura manual y volviendo tras 5 minutos de inactividad arriba." },
          { kind: "fixed", text: "Elimina OOM de QuickJS (`Null\"null\"`) podando snapshots MCP de PIDs muertos, deduplicando lecturas con caché compartida y cerrando timers/watchers en `close()` en los 3 mods." },
          { kind: "fixed", text: "Bloquea pegado y tipeo accidental en el editor TUI suprimido cuando el composer GPUI está activo y corrige el recorte del popover Modo de revisión." },
        ],
      },
    ],
  },
  {
    version: "0.7.0",
    date: "2026-12-18",
    dateLabel: "18 dic 2026",
    title: "Barra lateral thiscloud-sidebar: Activos/Inactivos, buscador y menús contextuales",
    modules: [
      {
        section: "sidebar",
        label: "Barra lateral izquierda (thiscloud-sidebar)",
        items: [
          { kind: "removed", text: "Elimina el buscador superior 'Search or run' dejando la cabecera superior limpia y arrastrable junto al botón de contraer." },
          { kind: "added", text: "Agrupa Spaces en Activos (siempre arriba y en orden alfabético case-insensitive) e Inactivos minimizables desde el botón de ojo o desde su encabezado." },
          { kind: "added", text: "Buscador inline dentro de Spaces que muestra coincidencias activas e inactivas aunque los inactivos estén ocultos." },
          { kind: "added", text: "Menú contextual con clic derecho en Agents (/new, duplicar en nueva pestaña preservando home/directorio, interrumpir, fijar, renombrar y cerrar) y en Spaces (nueva sesión 1-clic, elegir agente multi-home, nueva terminal, worktrees, color y cerrar)." },
        ],
      },
    ],
  },
  {
    version: "0.6.3",
    date: "2026-12-18",
    dateLabel: "18 dic 2026",
    title: "Hotfix de cierre en modales Perfiles y Esfuerzo",
    modules: [
      {
        section: "panel",
        label: "Modales y Popovers",
        items: [
          { kind: "fixed", text: "Corrige el cierre (`×` y botón `Cerrar`) de los overlays Perfiles y Esfuerzo eliminando una referencia indefinida a `sm` en `onClose`." },
        ],
      },
    ],
  },
  {
    version: "0.6.2",
    date: "2026-12-17",
    dateLabel: "17 dic 2026",
    title: "Telemetría forward-compatible, menú '+' multi-home y fix de To Do",
    modules: [
      {
        section: "panel",
        label: "Telemetría, To Do y Menú '+' multi-home",
        items: [
          { kind: "fixed", text: "Compatibilidad forward en desktop-feed (v1.x + statuses/integrations aditivos), soporte de estado dropped en To Do y contador del rail basado en progress.open." },
          { kind: "added", text: "Menú '+' en thiscloud-tabs con autodetección genérica de todos los homes de Gentle Shell y Pi, lanzamiento 1-clic (wrappers de shell o --home directo) y formulario inline '+ Home'." },
          { kind: "added", text: "Pantalla limpia de sesión (configurable en General → Gentle Shell): oculta el banner y los listados iniciales al arrancar el agente y limpia pantalla + scrollback cross-platform en /new y /quit." },
          { kind: "added", text: "Selector 'Esta sesión | Global' en la card MCP Servers (y botón rápido en drawer) para deshabilitar/habilitar MCPs en mcp.json de forma atómica y lossless dejándolos disponibles bajo demanda por sesión." },
          { kind: "fixed", text: "Composer ahora aísla el borrador (texto, adjuntos y cursor) por pestaña/terminal y permite enviar (steer / Enter) o encolar (+ Cola / Alt+Enter · followUp) mientras el orquestador está en Working sin tapar el botón de detener." },
          { kind: "fixed", text: "Aislamiento multi-terminal (excludeTerminalPids) unificado en drawer, rail y composer, más watchers reactivos para thiscloud-statuses y thiscloud-commands." },
          { kind: "fixed", text: "Fallback de Pi puro alineado con context.window y replay de todo; stats-model y composer-model tolerantes a window/contextWindow y review.state." },
        ],
      },
      {
        section: "voice",
        label: "Motor de voz",
        items: [
          { kind: "fixed", text: "herdr-voice-bridge conecta telemetry.mjs (starts.jsonl) para registrar tiempos reales de arranque F8 sin bloquear el dictado." },
        ],
      },
    ],
  },
  {
    version: "0.6.1",
    date: "2026-12-15",
    dateLabel: "15 dic 2026",
    title: "Escalado tipográfico live total y suite unitaria offline de voz",
    modules: [
      {
        section: "themes",
        label: "Apariencia y Tipografía",
        items: [
          { kind: "added", text: "Escalador tipográfico proporcional en vivo (scaleUiFontSize/resolveUiFontScaler) sincronizado con thiscloud-tabs y guard estático repo-wide." },
          { kind: "fixed", text: "Todas las cards laterales, el composer (Textarea + 7 popovers), modales, inspectores, rail y pestañas escalan en vivo con uiFontSize y uiFont/monoFont." },
          { kind: "fixed", text: "Selector de modelo del composer usa flex_initial() para preservar siempre visibles costo, contexto y botón enviar al aumentar la tipografía." },
        ],
      },
      {
        section: "voice",
        label: "Motor de voz y Pruebas",
        items: [
          { kind: "added", text: "Suite unitaria offline tests/extensions/voice.test.mjs cubriendo el runtime JS y Python de extensions/thiscloud-herdr-voice/ (169 tests en 9 suites)." },
        ],
      },
    ],
  },
  {
    version: "0.6.0",
    date: "2026-12-15",
    dateLabel: "15 dic 2026",
    title: "Pi puro, motor de voz integrado, temas live y menú rápido",
    modules: [
      {
        section: "composer",
        label: "Composer y Pi puro",
        items: [
          { kind: "added", text: "Menú desplegable hacia arriba de acciones rápidas (Nueva sesión, Recargar, Configuración, Salir)." },
          { kind: "added", text: "Soporte completo para Pi puro (~/.pi/agent) con fallback desktop-feed/v1 (0600) dormido bajo Gentle Shell." },
          { kind: "fixed", text: "Rotación multi-agente del avatar con badge numérico inferior derecho y lectura de sesiones >1 MiB." },
        ],
      },
      {
        section: "themes",
        label: "Apariencia y Temas",
        items: [
          { kind: "added", text: "9 presets de temas estilo Gentle GPUI aplicados en vivo vía app.theme con 0 % overhead GPU/RAM." },
          { kind: "added", text: "Editor de acento live, Importar/Exportar JSON (Herdr y Gentle GPUI) y Mesa de lectura en Tipografía." },
        ],
      },
      {
        section: "voice",
        label: "Voz offline y Proveedores",
        items: [
          { kind: "added", text: "Motor de dictado offline autocontenido (Parakeet CPU / Whisper NPU-GPU / Moonshine) y npm run setup:voice." },
          { kind: "added", text: "Bridges CLI (Antigravity CLI vía agy login/logout fuera de auth.json), MCP por sesión y actualizador con progreso." },
        ],
      },
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-15",
    dateLabel: "15 dic 2026",
    title: "Actualizaciones en rama main y estabilidad GPUI",
    modules: [
      {
        section: "updates",
        label: "Configuración y Composer",
        items: [
          { kind: "added", text: "Apartado Configuración → Actualizaciones e indicador sobre el control de zoom en el Activity Rail." },
          { kind: "fixed", text: "Atajos Tab, historial ↑/↓ en GPUI y auto-scroll del textarea durante dictado multilínea." },
        ],
      },
    ],
  },
  {
    version: "0.4.0",
    date: "2026-12-14",
    dateLabel: "14 dic 2026",
    title: "Ventanas flotantes, visor de archivos y ondas de voz GPU",
    modules: [
      {
        section: "ui",
        label: "Escritorio y Visor",
        items: [
          { kind: "added", text: "Modales flotantes arrastrables y redimensionables (kind: window) con kit IBM Plex Sans + Lilex." },
          { kind: "added", text: "Visor de archivos con vista previa de imágenes, SVG, Markdown/HTML y formateo determinista." },
          { kind: "added", text: "Streaming en vivo del dictado con 3 ondas paint_path y mascota RGBA sin bordes." },
        ],
      },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-12-14",
    dateLabel: "14 dic 2026",
    title: "Historial, popovers de Contexto/$ Uso y multi-home",
    modules: [
      {
        section: "composer",
        label: "Composer e Integraciones",
        items: [
          { kind: "added", text: "Comandos slash sin tope, historial persistente, popovers separados de Contexto y $ Uso, e instalador multi-home." },
          { kind: "fixed", text: "Aislamiento por PID de múltiples sesiones en el mismo repo y voz aislada en pi-voice.slice." },
        ],
      },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-12-14",
    dateLabel: "14 dic 2026",
    title: "Activity Rail, Modelos, Perfiles, Proveedores y Uso",
    modules: [
      {
        section: "panel",
        label: "Panel lateral y Modales",
        items: [
          { kind: "added", text: "Barra lateral de 8 secciones, selector de modelos en vivo, gestor de perfiles, Proveedores, Uso, Esfuerzo y Permisos." },
          { kind: "security", text: "Endurecimiento de permisos 0600, validación de payloads y aislamiento de secretos." },
        ],
      },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-11-20",
    dateLabel: "20 nov 2026",
    title: "Base inicial de Thiscloud Mod Herdr",
    modules: [
      {
        section: "core",
        label: "Base del repositorio",
        items: [
          { kind: "added", text: "Layout thiscloud-herdr, tema rosefall-pink, política de PR, CI y avisos de terceros sobre Gentle Shell." },
        ],
      },
    ],
  },
];

export function classifyChangeKind(text) {
  const s = typeof text === "string" ? text.trim().toLowerCase() : "";
  if (/^(?:fix|bug|hotfix|corrig|arregl|solucion)/.test(s) || /\bfix\b/.test(s)) return "fixed";
  if (/^(?:sec|security|cve|seguridad|harden|endurec)/.test(s) || /\bsecurity\b/.test(s)) return "security";
  if (/^(?:remove|drop|delete|quit|deprecat)/.test(s)) return "removed";
  if (/^(?:feat|add|new|nuevo|agrega|incorpora|implement)/.test(s)) return "added";
  return "changed";
}

export function formatShortDateEs(isoDate) {
  if (typeof isoDate !== "string" || !isoDate.trim()) return "—";
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate.slice(0, 10);
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${Number(m[3])} ${months[monthIdx]} ${m[1]}`;
}

export function stripProductVersionPrefix(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .replace(/^(?:gentle-shell|gentle-ai|engram|herdr-app|herdr|pi)\s+/i, "")
    .trim();
}

export function normalizeVersionTag(raw) {
  return stripProductVersionPrefix(raw).replace(/^v/i, "");
}

/**
 * Parses a leading semver triple (`major.minor.patch`) plus optional prerelease suffix.
 * Rejects non-semver prefixed tags (e.g. `pi-v0.8.0`) or bare commit SHAs.
 */
export function parseSemverCore(raw) {
  const norm = normalizeVersionTag(raw);
  if (!norm) return null;
  const m = norm.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ?? "",
  };
}

/**
 * Compares two version strings (`a` vs `b`).
 * Returns `1` if `a > b`, `-1` if `a < b`, `0` if equal or same core where a `main`/pseudo
 * build is post-tag, and `null` if either string is not semver.
 */
export function compareSemver(a, b) {
  const pa = parseSemverCore(a);
  const pb = parseSemverCore(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.prerelease === pb.prerelease) return 0;
  // In Gentle Shell / Gentle AI / Engram, `-main.<sha>` and Go pseudo-versions (`-0.<ts>-<sha>`)
  // are post-release main-branch builds, so the matching base tag is never newer than them.
  const isPostTagMain = (pre) => /^main\./i.test(pre) || /^0\.\d{14}-[0-9a-f]{7,}/i.test(pre);
  if (!pa.prerelease && isPostTagMain(pb.prerelease)) return 0;
  if (isPostTagMain(pa.prerelease) && !pb.prerelease) return 0;
  if (!pa.prerelease) return 1;
  if (!pb.prerelease) return -1;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

/**
 * Parses GitHub `/releases` JSON (or `/commits` JSON fallback) into Thiscloud Center
 * 2-column changelog entries.
 */
export function parseGitHubReleasesToChangelog(rawJson, productLabel = "Stack") {
  let data;
  try {
    data = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
  } catch {
    return [];
  }
  if (!Array.isArray(data) || data.length === 0) return [];

  // GitHub /releases shape
  if (typeof data[0]?.tag_name === "string") {
    return data.slice(0, 8).map((rel) => {
      const version = normalizeVersionTag(rel.tag_name) || "release";
      const date = String(rel.published_at || rel.created_at || "").slice(0, 10);
      const bodyLines = String(rel.body || "")
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*•]\s*/, "").replace(/^#+\s*/, "").trim())
        .filter((l) => l.length > 4 && !/^full changelog/i.test(l) && !/^https?:\/\//.test(l))
        .slice(0, 8);
      const items = bodyLines.length > 0
        ? bodyLines.map((line) => ({ kind: classifyChangeKind(line), text: line.slice(0, 180) }))
        : [{ kind: "changed", text: rel.name || `Release ${rel.tag_name} publicada en GitHub.` }];
      return {
        version,
        date,
        dateLabel: formatShortDateEs(date),
        title: (rel.name && rel.name !== rel.tag_name ? rel.name : `${productLabel} ${rel.tag_name}`).slice(0, 96),
        modules: [{ section: "official", label: `Cambios oficiales (${productLabel})`, items }],
      };
    });
  }

  // GitHub /commits fallback (grouped by date)
  if (data[0]?.commit && typeof data[0]?.sha === "string") {
    const byDate = new Map();
    for (const c of data.slice(0, 18)) {
      const sha = String(c.sha).slice(0, 8);
      const msg = String(c.commit?.message || "").split(/\r?\n/)[0].trim();
      if (!msg || /^merge pull request/i.test(msg)) continue;
      const date = String(c.commit?.author?.date || c.commit?.committer?.date || "").slice(0, 10) || "reciente";
      if (!byDate.has(date)) byDate.set(date, { sha, date, items: [] });
      byDate.get(date).items.push({ kind: classifyChangeKind(msg), text: `${msg.slice(0, 160)} (${sha})` });
    }
    return [...byDate.values()].slice(0, 6).map((group) => ({
      version: group.sha,
      date: group.date,
      dateLabel: formatShortDateEs(group.date),
      title: `Últimos commits en main (${productLabel})`,
      modules: [{ section: "main", label: "Rama main", items: group.items.slice(0, 6) }],
    }));
  }

  return [];
}

export function buildChangelogViewModel({
  productId = "thiscloud-mod",
  installedVersions = {},
  remoteByProduct = {},
  stackUpdatesState = null,
  loading = false,
  error = null,
} = {}) {
  const product = CHANGELOG_PRODUCTS.find((p) => p.id === productId) ?? CHANGELOG_PRODUCTS[0];
  const rawRunningVersion = installedVersions?.[product.id] ?? null;
  const cleanRunningVersion = stripProductVersionPrefix(rawRunningVersion || "");
  let releases = [];
  let source = "bundled";

  if (product.id === "thiscloud-mod") {
    releases = THISCLOUD_MOD_CHANGELOG;
    source = "bundled";
  } else if (product.id === "herdr") {
    source = "native";
    releases = [
      {
        version: cleanRunningVersion || "instalada",
        date: "",
        dateLabel: "App nativa",
        title: "Novedades oficiales de Herdr Desktop",
        modules: [
          {
            section: "herdr",
            label: "Notas de lanzamiento integradas",
            items: [
              {
                kind: "changed",
                text: "Herdr publica sus notas de versión directamente desde el comando nativo app.whats_new.",
              },
            ],
          },
        ],
      },
    ];
  } else {
    releases = Array.isArray(remoteByProduct?.[product.id]) ? remoteByProduct[product.id] : [];
    source = "github";
  }

  // Consult stackUpdatesState (main-branch single source of truth) for stack components
  let channelUpToDate = false;
  let stackMainUpdateLabel = null;
  if (stackUpdatesState && (product.id === "gentle-shell" || product.id === "gentle-ai" || product.id === "engram")) {
    const localSha = product.id === "gentle-shell"
      ? (stackUpdatesState.shellCommit ?? extractMainShaFromVersion(cleanRunningVersion))
      : product.id === "gentle-ai"
        ? (stackUpdatesState.gentleAiCommit ?? extractMainShaFromVersion(cleanRunningVersion))
        : (stackUpdatesState.engramCommit ?? extractMainShaFromVersion(cleanRunningVersion));
    const latestSha = product.id === "gentle-shell"
      ? stackUpdatesState.latestShellSha
      : product.id === "gentle-ai"
        ? stackUpdatesState.latestGentleAiSha
        : stackUpdatesState.latestEngramSha;
    const comp = compareCommitSha(localSha, latestSha);
    if (comp.status === "up_to_date") {
      channelUpToDate = true;
    } else if (comp.status === "update_available" && comp.latestShort) {
      stackMainUpdateLabel = `main (${comp.latestShort})`;
    }
  }

  const normalizedRunning = normalizeVersionTag(cleanRunningVersion);
  const runningSemver = parseSemverCore(normalizedRunning);
  const annotated = releases.map((rel, idx) => {
    const normVer = normalizeVersionTag(rel.version || "");
    const cmp = normalizedRunning && normVer ? compareSemver(normVer, normalizedRunning) : null;
    let mark = null;
    if (normalizedRunning && normVer && (normVer === normalizedRunning || cmp === 0)) {
      mark = "running";
    } else if (idx === 0 && product.id === "thiscloud-mod" && (!normalizedRunning || normVer.includes("next"))) {
      mark = "running";
    } else if (idx === 0 && source === "github" && !channelUpToDate && normalizedRunning && normVer) {
      if (cmp !== null) {
        if (cmp > 0) mark = "newer";
      } else if (!runningSemver && normVer !== normalizedRunning && !normalizedRunning.includes(normVer)) {
        mark = "newer";
      }
    }
    return {
      ...rel,
      mark,
      modules: (rel.modules ?? []).map((mod) => ({
        ...mod,
        items: (mod.items ?? []).map((item) => ({
          ...item,
          kindLabel: CHANGE_KIND_LABELS[item.kind] ?? "Cambio",
        })),
      })),
    };
  });

  const newerEntry = annotated.find((r) => r.mark === "newer") ?? null;
  const newerVersion = channelUpToDate
    ? null
    : (newerEntry?.version ?? stackMainUpdateLabel ?? null);

  return {
    product,
    runningVersion: cleanRunningVersion || (product.id === "thiscloud-mod" ? (THISCLOUD_MOD_CHANGELOG[0]?.version ?? "0.12.0") : "Sin detectar"),
    newerVersion,
    channelUpToDate,
    releases: annotated,
    source,
    loading: Boolean(loading),
    error: error || null,
  };
}
