# Thiscloud Mod Herdr

> **Tu escritorio Herdr para Gentle Shell Pi y Pi puro: composer nativo GPUI, barra lateral de sesiones/MCP y dictado de voz offline autocontenido.**

Extensión open source para [Herdr](https://herdr.dev) basada en [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell). Funciona tanto con **Gentle Shell Pi** (multi-home) como con **Pi puro** (`@earendil-works/pi-coding-agent` standalone), sin modificar binarios de terceros e incorporando su propio motor de dictado offline (`Parakeet CPU` / `Whisper` / `Moonshine`).

[Documentación](docs/README.md) · [Arquitectura](docs/architecture.md) · [Skill para agentes](skill/thiscloud-mod-herdr/SKILL.md) · [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) · [Herdr](https://herdr.dev) · [Español](README.md) | [English](README.en.md)

[![CI](https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml) `versión en paquete: 0.5.0` · `Node >= 22` · `MIT` · `UI en español rioplatense`

## El problema y qué resuelve

Usar agentes Pi en terminal suele obligarte a elegir entre productividad en TUI o visibilidad de escritorio (subagentes paralelos, adjuntos multimedia, historial de prompts, servidores MCP por sesión y dictado por voz). **Thiscloud Mod Herdr** lleva esa experiencia nativa a Herdr Desktop:

- **Compatible con Gentle Shell Pi y Pi puro**: en Gentle Shell lee el feed nativo `gentle-shell.desktop-feed/v1`; en Pi puro activa un fallback ligero (`0600`) en `thiscloud-herdr-tui-sync.js` que se mantiene completamente dormido si Gentle Shell ya está presente.
- **Voz y transcripción offline integradas**: trae el motor de dictado local en `extensions/thiscloud-herdr-voice/` (Parakeet TDT 0.6B v3 int8 en CPU con 0 MB de VRAM por defecto) y transcripción de audio/video con `faster-whisper`, aislados fuera del cgroup de Herdr.
- **Cero mutación de binarios de terceros**: todo se instala en `~/.config/herdr-app/` y en los homes descubiertos de Pi/Gentle Shell, con `--dry-run`, `--status` y `--uninstall` reversibles.
- **Desacoplado de puentes externos**: si instalás por separado el bridge opcional `pi-bridge-cli-agy` (`agy`), Proveedores e Integraciones detectan el CLI oficial y habilitan iniciar/cerrar sesión sin tocar `auth.json`; si no lo tenés, esa sección no aparece.

## Estado del proyecto

| Dimensión | Estado actual |
| --- | --- |
| **Implementado** | Layout `thiscloud-herdr`, mods `thiscloud-gentle-panel` y `thiscloud-tabs`, 9 presets de temas live estilo Gentle GPUI (`Importar`/`Exportar JSON`), menú rápido del composer, Mesa de lectura, soporte Gentle Shell Pi + Pi puro, extensiones Pi (`tui-sync`, `mcp`, `transcribe`, `voice`), changelog reconstruido (`CHANGELOG.md` + Novedades estilo Thiscloud Center) e instalación dual (`bootstrap.mjs` + dentro de Herdr). |
| **Verificado** | `npm run check` (`150+` tests unitarios + validación de enlaces Markdown), `herdr-app check` sobre ambos mods, pruebas visuales en instancia aislada `Xvfb`, y gate AppSec (LabSecurity: 0 bloqueantes, 0 secretos). |
| **Publicado** | Rama de integración `develop` (`package.json` `0.5.0`). Promoción a `main` y tag de release público pendientes de confirmación final. |
| **Pendiente** | Publicación de release oficial en `main` y apertura de visibilidad pública del repositorio. |

## Prueba rápida

Requisitos: **Herdr Desktop**, **Node.js >= 22**, y **Gentle Shell Pi** o **Pi puro** (`@earendil-works/pi-coding-agent`).

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr

# 1. Validar tests y documentación
npm run check

# 2. Opción 1 (bootstrap completo): elegí Pi puro o Gentle Stack
npm run bootstrap -- --profile pi --with-voice      # Herdr + Thiscloud Mod + Pi
npm run bootstrap -- --profile gentle --with-voice  # Herdr + Thiscloud Mod + Gentle Stack

# O instalá solo el mod sobre un Herdr existente (Opción 2 también disponible dentro de Configuración → Actualizaciones)
npm run install:herdr
node scripts/install.mjs --status
npm run bootstrap -- --status

# 3. Verificar carga y render en Herdr
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs

# 4. (Opcional) Activar dictado por voz offline en CPU (Parakeet TDT v3 int8, ~641 MB)
npm run setup:voice
```

**Señales observables de éxito:**

- `npm run check` termina con `fail 0` y `Enlaces locales de Markdown: OK`.
- `node scripts/install.mjs --status` muestra `Status: installed` y `ok` en layout, tema, mods, atajo `f8` y runtime de voz.
- `herdr-app check` finaliza con código `0` y `herdr-app status` reporta `"errors": []`.
- Al abrir Herdr en el layout `thiscloud-herdr` con una pestaña de `gentle-shell` o `pi`, aparecen el composer inferior, la barra lateral derecha (`42px`) y el dictado con `F8`.

## Arquitectura y compatibilidad

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart LR
  UI["Herdr Desktop<br/>thiscloud-gentle-panel + thiscloud-tabs"]:::client
  SYNC["Extensiones Pi<br/>tui-sync + mcp + transcribe"]:::bridge
  VOICE["Motor de voz offline<br/>herdr-voice-bridge + pi-voice.slice"]:::bridge
  GS["Gentle Shell Pi<br/>~/.gentle-shell/agent"]:::provider
  PI["Pi puro<br/>~/.pi/agent"]:::provider
  AGY["Antigravity CLI (opcional)<br/>agy login/logout"]:::provider
  STATE["Feeds locales 0600<br/>desktop-feed/v1 + bridge-feed/v1"]:::data

  UI <--> STATE
  SYNC <--> STATE
  GS --> SYNC
  PI --> SYNC
  UI <--> VOICE
  UI -. detección opcional .-> AGY

  classDef client fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b
  classDef bridge fill:#ecfdf5,stroke:#059669,color:#064e3b
  classDef provider fill:#fff7ed,stroke:#d97706,color:#7c2d12
  classDef data fill:#f3f4f6,stroke:#4b5563,color:#111827
```

| Entorno | Nivel de soporte | Detalle |
| --- | --- | --- |
| **Gentle Shell Pi** | Completo | Composer, subagentes, permisos, esfuerzo, modelos, perfiles, proveedores, MCP por sesión, sesiones, voz y actualizador del stack. |
| **Pi puro (`pi`)** | Completo para capacidades base de Pi | Fallback `desktop-feed/v1` automático, composer, adjuntos, transcripción, voz offline, MCP por sesión, sesiones (`pi`), modelos y proveedores standalone. Las pantallas exclusivas de Gentle (`Perfiles`, `Actualizaciones`, `Modo de revisión`) degradan sin romper la UI. |
| **Voz offline (`F8` / micrófono)** | Integrado | Incluido en `extensions/thiscloud-herdr-voice/`; corre aislado en `pi-voice.slice` bajo Linux systemd y usa `Parakeet CPU` por defecto (`0 MB` VRAM). |
| **`pi-bridge-cli-agy` (`agy`)** | Opcional y separado | No es requisito. Solo se muestra en Proveedores / Integraciones si `agy` está instalado o el bridge está configurado. |

Consultá el detalle completo en [Arquitectura](docs/architecture.md).

## Usarlo desde un agente

Este repositorio incluye un skill portable en [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) para que cualquier agente instale, valide y diagnostique el mod siguiendo sus invariantes.

Enlazalo en tu agente preferido:

```bash
# Claude Code
ln -s "$PWD/skill/thiscloud-mod-herdr" "$HOME/.claude/skills/thiscloud-mod-herdr"

# Codex CLI
ln -s "$PWD/skill/thiscloud-mod-herdr" "$HOME/.codex/skills/thiscloud-mod-herdr"

# Directorio estándar multi-agente
ln -s "$PWD/skill/thiscloud-mod-herdr" "$HOME/.agents/skills/thiscloud-mod-herdr"
```

Prompt listo para copiar y pegar:

```text
Usa el skill local en skill/thiscloud-mod-herdr/SKILL.md para instalar Thiscloud Mod Herdr en mi máquina, validar que los mods carguen sin errores con herdr-app check y comprobar si el motor de voz offline requiere ejecutar npm run setup:voice.
```

## Capacidades y límites

- **Incluye**: composer nativo con avatar animado y rotación multi-agente + contador numérico, menú desplegable hacia arriba (`Nueva sesión`, `Recargar`, `Configuración`, `Salir`), 9 temas live estilo Gentle GPUI con editor de acento e Importar/Exportar JSON, Mesa de lectura en Tipografía, Novedades/Changelog estilo Thiscloud Center ([`CHANGELOG.md`](CHANGELOG.md)), historial persistente de prompts, autocompletado `/`/`@`/`!`, adjuntos (`Imagen`, `Audio`, `Video`) con transcripción local `faster-whisper`, panel lateral de 8 secciones, modales flotantes y dictado offline con onda espectral.
- **Límites explícitos**:
  - Los temas en vivo usan `app.theme` nativo de Herdr sin blur GPU ni fondos animados 60 fps para preservar memoria y rendimiento.
  - La interfaz está escrita en español rioplatense; los archivos de código y tests están en inglés.
  - Los pesos de modelos ASR (`Parakeet` ~641 MB, `faster-whisper`) no se versionan en Git: se descargan localmente bajo demanda mediante `npm run setup:voice` o al transcribir un adjunto.
  - El aislamiento por cgroup (`systemd-run --slice=pi-voice.slice`) aplica en Linux con `systemd --user`; en otros entornos el bridge cae limpiamente a ejecución directa de Node.

## Recorrer el repositorio

| Ruta | Responsabilidad |
| --- | --- |
| `mods/thiscloud-gentle-panel/` | Composer GPUI, barra lateral derecha, cards, modales flotantes, iconos y lógica de feeds. |
| `mods/thiscloud-tabs/` | Barra de pestañas y publicación del estado del panel activo hacia las sesiones Pi. |
| `layouts/` | Layout `thiscloud-herdr.json` para Herdr Desktop. |
| `themes/` | Tema `rosefall-pink.json`. |
| `extensions/` | Extensiones Pi: `thiscloud-herdr-tui-sync.js`, `thiscloud-herdr-mcp.js`, `thiscloud-herdr-transcribe/` y `thiscloud-herdr-voice/`. |
| `scripts/` | Instalador (`install.mjs`), bootstrap de voz (`setup-voice.mjs`), puente de voz (`herdr-voice-bridge.mjs`), actualizador (`herdr-stack-updater.mjs`), checks y 8 suites de tests. |
| `skill/thiscloud-mod-herdr/` | Skill portable para agentes con referencias de instalación y diagnóstico. |
| `docs/` | Índice bilingüe, arquitectura detallada y gobierno del repositorio. |
| `.github/` | Plantillas de issues/PR, política de PR y workflows de CI. |

Antes de contribuir revisá [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md) y el [gobierno del repositorio](docs/governance.md).

## Agradecimientos y licencia

Este proyecto se apoya en trabajo abierto que merece reconocimiento explícito:

- [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) (Alan Buscaglia / Gentleman Programming) como base original del mod de Herdr.
- [Herdr](https://herdr.dev) como escritorio terminal GPUI extensible.
- Pi (Mario Zechner) como motor base de agentes sobre el que operan tanto Pi puro como Gentle Shell.
- Lucide Icons (ISC), Picovoice PvRecorder (Apache-2.0), k2-fsa `sherpa-onnx` (Apache-2.0), NVIDIA Parakeet TDT (CC-BY-4.0) y `faster-whisper` / `CTranslate2` (MIT).

Distribuido bajo licencia **MIT** (`Copyright (c) 2026 Thiscloud` conservando `Copyright (c) 2025 Mario Zechner`). Ver [`LICENSE`](LICENSE) y [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
