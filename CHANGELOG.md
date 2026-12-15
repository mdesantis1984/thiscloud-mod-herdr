# Changelog — Thiscloud Mod Herdr

[Inicio](README.md) · [Documentación](docs/README.md)

Registro reconstruido desde el historial oficial de Git de `Thiscloud Mod Herdr`, organizado por versión y módulo.

## [0.6.0-next] — 2026-12-15

### Composer y Pi puro
- **Nuevo**: menú desplegable hacia arriba de acciones rápidas en la toolbar del composer (`Nueva sesión`, `Recargar`, `Configuración`, `Salir`).
- **Nuevo**: soporte adaptable para Pi puro (`@earendil-works/pi-coding-agent` standalone sin Gentle Shell) con fallback `desktop-feed/v1` (`0600`) dormido bajo Gentle Shell, auto-descubrimiento de `~/.pi/agent` y resolución standalone de proveedores.
- **Corrección**: rotación multi-agente del avatar (`snapshot.agents.items` y `companion.activity.active`) con badge numérico dedicado en la esquina inferior derecha y lectura de sesiones `>1 MiB`.

### Apariencia y Temas
- **Nuevo**: 9 presets de temas estilo Gentle GPUI (`Rosefall Pink`, `Gentleman-Cute`, `Gentleman-Sexy`, `Gentle`, `Gentle Light`, `Studio`, `Studio Light`, `Clay`, `Clay Light`) aplicados en vivo vía `app.theme` con 0 % de overhead GPU/RAM.
- **Nuevo**: editor rápido de acento en vivo, Importar/Exportar JSON (compatible con Herdr y Gentle GPUI) y **Mesa de lectura** interactiva en Tipografía.

### Voz offline y Transcripción
- **Nuevo**: motor de dictado de voz offline autocontenido en `extensions/thiscloud-herdr-voice/` (`Parakeet TDT 0.6B v3 int8` CPU / `Whisper NPU-GPU` / `Moonshine`) y bootstrap guiado `npm run setup:voice`.
- **Corrección**: `runner.mjs` omite ruedas CUDA automáticamente en equipos sin GPU NVIDIA y maneja rutas con espacios.

### Proveedores, MCP y Actualizaciones
- **Nuevo**: sección **Bridges CLI** (`Antigravity CLI` vía `agy login`/`logout` sin tocar `auth.json`) y acción rápida en `INTEGRATIONS`.
- **Nuevo**: panel interactivo e inspector flotante de **MCP Servers** por sesión (`thiscloud-herdr-mcp.js`) con catálogo multi-home y modo `codemode`.
- **Nuevo**: actualizador estructurado del stack (`herdr-stack-updater.mjs`) con barra de progreso en vivo, diagnóstico de errores, notas de versión y auto-refresh.
- **Nuevo**: documentación bilingüe (`README.md`, `README.en.md`, `docs/architecture.md/.en.md`) y skill portable en `skill/thiscloud-mod-herdr/`.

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
