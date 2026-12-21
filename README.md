<p align="center">
  <img src="docs/assets/brand/thiscloud-mod-herdr-hero.png" width="100%" alt="Portada de Thiscloud Mod Herdr: mascota robot oficial de Thiscloud sobre un horizonte luminoso con íconos de terminal, micrófono y nodos MCP, junto al título Thiscloud Mod Herdr, el lema Your GPUI desktop for Pi agents. y las etiquetas Gentle Shell & Pi, 9 Live Themes y Offline Voice.">
</p>

# Thiscloud Mod Herdr

> **Tu escritorio nativo GPUI en Herdr para Gentle Shell Pi y Pi puro: composer visual, barra lateral de sesiones y MCP, 9 temas en vivo y dictado de voz offline autocontenido.**

Extensión open source para [Herdr](https://herdr.dev) basada en [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell). Funciona tanto con **Gentle Shell Pi** (multi-home) como con **Pi puro** (`@earendil-works/pi-coding-agent` standalone), sin modificar binarios de terceros y con instalación reversible.

[Cómo se ve](#cómo-se-ve-instalado) · [Qué trae](#qué-incluye) · [Instalación](#cómo-instalarlo) · [Arquitectura](#arquitectura-y-compatibilidad) · [Documentación](docs/README.md) · [Skill para agentes](skill/thiscloud-mod-herdr/SKILL.md) · [Español](README.md) | [English](README.en.md)

<p align="center">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-334155"></a>
  <img alt="Node >= 22" src="https://img.shields.io/badge/Node-%3E%3D22-455a64?logo=nodedotjs&logoColor=white">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/tag/v0.8.0"><img alt="Release v0.8.0" src="https://img.shields.io/badge/release-v0.8.0-455a64"></a>
</p>
<p align="center">
  <img alt="Gentle Shell Pi y Pi puro" src="https://img.shields.io/badge/runtime-Gentle_Shell_%2B_Pi_puro-6a1b9a">
  <img alt="9 temas live" src="https://img.shields.io/badge/temas_live-9_presets_GPUI-6a1b9a">
  <img alt="Voz offline" src="https://img.shields.io/badge/voz_offline-Parakeet_CPU_%7C_0MB_VRAM-6a1b9a">
</p>

Pensado para desarrolladores que trabajan todos los días con agentes Pi en terminal y quieren visibilidad de escritorio sin resignar velocidad ni tocar su entorno de base.

## El problema y qué ventajas te da

Usar agentes Pi solo en TUI te obliga a elegir entre la agilidad de la terminal o la ergonomía de un escritorio moderno (ver subagentes paralelos, adjuntar imágenes/audio/video, revisar cambios Git, controlar servidores MCP por sesión y dictar prompts sin depender de servicios pagos en la nube). **Thiscloud Mod Herdr** une ambos mundos dentro de Herdr Desktop:

| Lo que pasa en TUI pura | Lo que resolvés con Thiscloud Mod Herdr |
| --- | --- |
| Escribís prompts largos en una sola línea, sin adjuntos multimedia ni dictado rápido | **Composer nativo GPUI** con multilínea, historial persistente por sesión, autocompletado `/`/`@`/`!`, adjuntos (`Imagen`, `Audio`, `Video`), transcripción local `faster-whisper` y dictado offline con `F8`. |
| Subagentes, tareas, cambios Git y consumo de contexto quedan enterrados en el scroll | **Activity Rail de 8 secciones** (`Archivos`, `Cambios`, `Tareas`, `Agentes`, `Estadísticas`, `Integraciones`, `MCP Servers`, `Sesiones`) con badges en vivo y ventanas flotantes arrastrables. |
| Activar o desactivar servidores MCP requiere editar JSON y reiniciar todo | **Panel MCP por sesión** con toggles al vuelo, filtros (`Activos`, `Inactivos`, `Sesión`), modo `codemode` e inspector de herramientas sin tocar la configuración global. |
| Cambiar estética o tipografía exige editar archivos a mano y recargar | **9 presets de temas live estilo Gentle GPUI**, editor de acento en vivo, `Importar`/`Exportar JSON`, selectores de fuentes instaladas y **Mesa de lectura** interactiva con 0 % de overhead GPU. |
| Integrarlo con tu setup suele implicar parchar binarios o romper sesiones | **Cero mutación de binarios de terceros**: todo vive en `~/.config/herdr-app/` y los homes descubiertos de Pi/Gentle Shell, con `--dry-run`, `--status` y `--uninstall` reversibles. |

## Cómo se ve instalado

> Todas las capturas siguientes fueron tomadas en vivo en una instancia aislada de Herdr (`Xvfb`) sobre un proyecto de demostración ficticio (`pulse-weather-cli`), sin exponer datos personales.

### Escritorio completo en acción (`Rosefall Pink`)

<p align="center">
  <img src="docs/assets/screenshots/workspace-overview.png" width="100%" alt="Vista principal de Thiscloud Mod Herdr en tema Rosefall Pink: terminal con sesión Gentle Shell Pi en pulse-weather-cli, composer GPUI inferior con mascota 3D animada, chips de modelo/esfuerzo/costo, panel lateral MCP por sesión y Activity Rail derecho de 8 secciones.">
</p>

*Terminal activa de Gentle Shell Pi + composer inferior GPUI con mascota 3D animada (`Verifier`), selector de modelo (`Claude Sonnet 4.5`), nivel de esfuerzo (`high`), indicador de contexto, costo de sesión (`$ 0.14`), botón de dictado offline (`F8`), panel derecho de **MCP Servers por sesión** y **Activity Rail** de 8 secciones con badges en tiempo real.*

### Explorá las pantallas clave

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/live-themes-settings.png" width="100%" alt="Configuración de Temas y colores con 9 presets live estilo Gentle GPUI">
      <br><strong>9 temas live estilo Gentle GPUI</strong><br>
      Cambiá entre <code>Rosefall Pink</code>, <code>Gentleman-Cute</code>, <code>Gentleman-Sexy</code>, <code>Gentle</code>, <code>Gentle Light</code>, <code>Studio</code>, <code>Studio Light</code>, <code>Clay</code> y <code>Clay Light</code> en vivo, con editor de acento e <code>Importar</code>/<code>Exportar JSON</code>.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/typography-reading-desk.png" width="100%" alt="Configuración de Tipografía y ventanas con Mesa de lectura en tema Studio">
      <br><strong>Tipografía en vivo y Mesa de lectura (tema <code>Studio</code>)</strong><br>
      Ajustá el tamaño de interfaz (<code>10–20 px</code>), terminal/código (<code>10–28 px</code>) y zoom global con selectores de fuentes instaladas (<code>IBM Plex Sans</code> + <code>Lilex</code>) y vista previa instantánea.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/voice-waveforms.png" width="100%" alt="Configuración de Dictado y onda de voz con 3 animaciones espectrales">
      <br><strong>Dictado offline (<code>F8</code>) y 3 ondas espectrales</strong><br>
      Motor local autocontenido (<code>Parakeet CPU</code> con <code>0 MB</code> VRAM por defecto, <code>Whisper</code> o <code>Moonshine</code>) aislado en <code>pi-voice.slice</code> con 3 ondas en vivo: <em>Spectrum Glow</em>, <em>Neon Ribbon</em> y <em>Aurora Doble</em>.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/integrations-modules.png" width="100%" alt="Configuración de Integraciones e Instalación de módulos con íconos oficiales">
      <br><strong>Instalación modular e Integraciones con íconos oficiales</strong><br>
      Gestioná perfiles (<code>Gentle Stack</code> o <code>Pi standalone</code>), configuración guiada de voz offline y sesión oficial de <code>GitHub CLI</code> (de <code>60</code> a <code>5.000 req/h</code> con caché ETag <code>304</code>), con íconos oficiales del kit de marca de cada herramienta.
    </td>
  </tr>
</table>

<details>
<summary><strong>Ver menú rápido del composer y control MCP por sesión</strong></summary>
<br>
<p align="center">
  <img src="docs/assets/screenshots/mcp-servers-and-quick-menu.png" width="100%" alt="Menú desplegable hacia arriba de Acciones rápidas del composer junto al panel de MCP Servers por sesión">
</p>
<p><em>El chip de acciones rápidas del composer despliega hacia arriba <code>Nueva sesión</code>, <code>Recargar</code>, <code>Configuración</code> y <code>Salir</code> sin tapar la barra de modelo ni el costo.</em></p>
</details>

## Qué incluye

- **Composer nativo GPUI**: mascota 3D animada con rotación multi-agente y badge numérico de subagentes activos, menú desplegable hacia arriba (`Nueva sesión`, `Recargar`, `Configuración`, `Salir`), historial persistente por sesión (`↑`/`↓`), autocompletado sin límite (`/`, `@`, `!`), popovers independientes de `Contexto`, `$ Uso`, `Esfuerzo`, `Permisos` y selector de modelos en vivo.
- **Activity Rail de 8 secciones + 4 utilidades**: acceso en un clic a `Archivos` (con visor flotante de imágenes, SVG, Markdown/HTML y formateador), `Cambios` (diff estructurado), `Tareas`, `Agentes` (con inspector de hilos y cancelación), `Estadísticas`, `Integraciones`, `MCP Servers` y `Sesiones`, más accesos rápidos a `Perfiles`, `Proveedores`, `Uso` y `Configuración`.
- **Compatible con Gentle Shell Pi y Pi puro**: en Gentle Shell consume `gentle-shell.desktop-feed/v1`; en Pi puro (`@earendil-works/pi-coding-agent`) activa un fallback ligero `0600` (`thiscloud-herdr-tui-sync.js`) que permanece dormido cuando Gentle Shell está presente.
- **Voz offline y transcripción multimedia**: dictado local en `extensions/thiscloud-herdr-voice/` (`Parakeet TDT 0.6B v3 int8` en CPU con `0 MB` VRAM por defecto) y transcripción de adjuntos de audio/video con `faster-whisper`, aislados fuera del cgroup de Herdr en Linux `systemd`.
- **Temas live, tipografía y Novedades**: 9 presets Gentle GPUI aplicados con `app.theme`, editor de acento, `Importar`/`Exportar JSON`, controles live de tipografía + Mesa de lectura, actualizador del stack en canal `main` con consola streaming EOF y vista **Novedades y changelog** ([`CHANGELOG.md`](CHANGELOG.md)).
- **Desacoplado de puentes externos**: si instalás por separado el bridge opcional `pi-bridge-cli-agy` (`agy`), Proveedores e Integraciones detectan el CLI oficial y habilitan iniciar/cerrar sesión sin tocar `auth.json`; si no lo tenés, esa sección no aparece.

## Estado del proyecto

Versión publicada: **`v0.8.0`**. Cada estado se mantiene separado a propósito:

| Dimensión | Estado actual |
| --- | --- |
| **Implementado** | Layout `thiscloud-herdr`, mods `thiscloud-gentle-panel`, `thiscloud-tabs` y `thiscloud-sidebar` (sin buscador superior, Spaces agrupados en `Activos`/`Inactivos` minimizables con buscador inline y menús contextuales en `Agents` y `Spaces`), composer GPUI con bloqueo de pegado/tipeo en TUI suprimido y auto-scroll no intrusivo al fondo (retorno tras 5 min arriba), voz offline hasta 15 min con streaming sin retrocesos, diccionario nativo de reemplazos hot-reload + CRUD en Configuración (pack de 66 reglas dev/IA) y telemetría `takes.jsonl`, mitigación anti-OOM en QuickJS (`close()` + poda de snapshots MCP muertos), 9 presets de temas live, escalado tipográfico en vivo + Mesa de lectura, íconos oficiales, soporte Gentle Shell Pi + Pi puro, extensiones Pi (`tui-sync`, `mcp`, `transcribe`, `voice`), actualizador por UI con consola en vivo, [`CHANGELOG.md`](CHANGELOG.md) + Novedades e instalación dual (`bootstrap.mjs` + dentro de Herdr). |
| **Verificado** | `npm run check` (`211` tests unitarios en 11 suites —incluyendo `thiscloud-sidebar`, guardia de pegado/auto-scroll TUI, anti-OOM QuickJS/MCP, streaming y reemplazos de voz, compatibilidad forward de telemetría/To Do, menú `+` multi-home y guard tipográfico repo-wide— + validación de enlaces Markdown), `herdr-app check` sobre los 3 mods, verificación visual e interactiva en vivo en instancia aislada `Xvfb`, y gate AppSec (LabSecurity: 0 bloqueantes, 0 secretos). |
| **Publicado** | Release oficial [`v0.8.0`](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/tag/v0.8.0) en `main` con repositorio público bajo licencia MIT. |
| **Pendiente** | Próximas mejoras incrementales sobre `develop` siguiendo Gitflow. |

## Cómo instalarlo

### Requisitos

- **Herdr Desktop** ([herdr.dev](https://herdr.dev))
- **Node.js >= 22**
- **Gentle Shell Pi** o **Pi puro** (`@earendil-works/pi-coding-agent`)

### Opción 1: Bootstrap completo (desde cero)

Elegí el perfil que querés dejar listo junto con el mod y el motor de voz offline:

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr

# Perfil Pi puro (Herdr + Thiscloud Mod + Pi standalone + voz offline)
npm run bootstrap -- --profile pi --with-voice

# O perfil Gentle Stack (Herdr + Thiscloud Mod + Gentle Shell/AI/Engram + voz offline)
npm run bootstrap -- --profile gentle --with-voice
```

### Opción 2: Instalar solo el mod sobre un Herdr existente

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr

# 1. Validar tests y enlaces locales
npm run check

# 2. Instalar layout, temas, mods y extensiones en todos los homes detectados
npm run install:herdr

# 3. Verificar estado de instalación y carga limpia en Herdr
node scripts/install.mjs --status
herdr-app check ~/.config/herdr-app/mods/thiscloud-gentle-panel
herdr-app check ~/.config/herdr-app/mods/thiscloud-tabs

# 4. (Opcional) Activar dictado por voz offline en CPU (Parakeet TDT v3 int8, ~641 MB)
npm run setup:voice
```

> También podés previsualizar cambios sin escribir nada con `node scripts/install.mjs --dry-run` o revertir la instalación completa con `node scripts/install.mjs --uninstall`. Desde dentro de Herdr, `Configuración → Integraciones → Instalación y módulos` permite sumar `Gentle Stack`, `Pi standalone` o la voz offline cuando quieras.

### Señales observables de éxito

- `npm run check` finaliza con `# fail 0` y `Enlaces locales de Markdown: OK`.
- `node scripts/install.mjs --status` informa `Status: installed` y `ok` en layout, temas, mods, atajo `f8` y runtime de voz.
- `herdr-app check` termina con código `0` en ambos mods y `herdr-app status` devuelve `"errors": []`.
- Al abrir Herdr en el layout `thiscloud-herdr` con una pestaña de `gentle-shell` o `pi`, aparecen el composer inferior, la barra lateral derecha (`42px`) y el dictado con `F8`.

## Usarlo desde un agente

Este repositorio incluye un skill portable en [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) para que cualquier agente instale, valide y diagnostique el mod respetando sus invariantes.

Enlazalo en tu agente:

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
Usa el skill local en skill/thiscloud-mod-herdr/SKILL.md para instalar Thiscloud Mod Herdr en mi máquina, validar que ambos mods pasen herdr-app check sin errores y comprobar si el motor de voz offline requiere ejecutar npm run setup:voice.
```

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
| **Gentle Shell Pi** | Completo | Composer, subagentes, permisos, esfuerzo, modelos, perfiles, proveedores, MCP por sesión, sesiones, voz offline y actualizador del stack en rama `main`. |
| **Pi puro (`pi`)** | Completo para capacidades base de Pi | Fallback `desktop-feed/v1` automático, composer, adjuntos, transcripción, voz offline, MCP por sesión, sesiones (`pi`), modelos y proveedores standalone. Las vistas exclusivas de Gentle (`Perfiles`, `Actualizaciones`, `Modo de revisión`) degradan limpiamente sin romper la UI. |
| **Voz offline (`F8` / micrófono)** | Integrado | Incluido en `extensions/thiscloud-herdr-voice/`; corre aislado en `pi-voice.slice` bajo Linux `systemd` y usa `Parakeet CPU` por defecto (`0 MB` VRAM). |
| **`pi-bridge-cli-agy` (`agy`)** | Opcional y separado | No es requisito. Solo aparece en Proveedores e Integraciones si `agy` está instalado o configurado. |

Consultá protocolos, permisos `0600`, aislamiento y decisiones de diseño en [Arquitectura](docs/architecture.md).

## Capacidades y límites

| Capacidad | Evidencia | Límite explícito |
| --- | --- | --- |
| Composer GPUI, Activity Rail de 8 secciones y ventanas flotantes | [`mods/thiscloud-gentle-panel/`](mods/thiscloud-gentle-panel/mod.json) | La interfaz está escrita en español rioplatense; los identificadores de código y tests están en inglés. |
| 9 temas live + tipografía en vivo y Mesa de lectura | [`themes/`](themes/rosefall-pink.json) · [`CHANGELOG.md`](CHANGELOG.md) | Usa `app.theme` nativo de Herdr sin blur GPU ni fondos 60 fps para cuidar RAM y batería. |
| Dictado offline y transcripción local (`Parakeet` / `faster-whisper`) | [`extensions/thiscloud-herdr-voice/`](extensions/thiscloud-herdr-voice/README.md) | Los pesos ASR (`Parakeet` ~641 MB, `faster-whisper`) no se versionan en Git: se descargan localmente bajo demanda vía `npm run setup:voice` o al transcribir un adjunto. |
| Aislamiento de memoria de voz por cgroup (`pi-voice.slice`) | [Arquitectura](docs/architecture.md) | Aplica en Linux con `systemd --user`; en otros entornos el bridge cae limpiamente a ejecución directa de Node. |
| Descubrimiento multi-home e instalación reversible | [`scripts/install.mjs`](scripts/install.mjs) · [`scripts/bootstrap.mjs`](scripts/bootstrap.mjs) | Requiere Node.js `>= 22`; nunca modifica binarios distribuidos de `herdr-app`, `herdr-core` ni `gentle-pi`. |

## Recorrer el repositorio

| Ruta | Responsabilidad |
| --- | --- |
| [`mods/thiscloud-gentle-panel/`](mods/thiscloud-gentle-panel/mod.json) | Composer GPUI, barra lateral derecha, cards, modales flotantes, íconos oficiales y lectura de feeds. |
| [`mods/thiscloud-tabs/`](mods/thiscloud-tabs/mod.json) | Barra de pestañas y publicación aislada del estado del panel activo hacia las sesiones Pi. |
| [`layouts/`](layouts/thiscloud-herdr.json) | Layout `thiscloud-herdr.json` para Herdr Desktop. |
| [`themes/`](themes/rosefall-pink.json) | Presets de temas live estilo Gentle GPUI (`rosefall-pink.json` y variantes). |
| [`extensions/`](extensions/thiscloud-herdr-tui-sync.js) | Extensiones Pi: `thiscloud-herdr-tui-sync.js`, `thiscloud-herdr-mcp.js`, `thiscloud-herdr-transcribe/` y `thiscloud-herdr-voice/`. |
| [`scripts/`](scripts/install.mjs) | Instalador (`install.mjs`), bootstrap (`bootstrap.mjs`), voz (`setup-voice.mjs`, `herdr-voice-bridge.mjs`), actualizador (`herdr-stack-updater.mjs`), checks y 9 suites de tests. |
| [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) | Skill portable para agentes con referencias de instalación y diagnóstico. |
| [`docs/`](docs/README.md) | Índice bilingüe, [arquitectura](docs/architecture.md), [gobierno](docs/governance.md), portada de marca y capturas de demostración. |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Proceso de contribución, política de seguridad e historial de versiones. |

## Agradecimientos y licencia

Este proyecto se apoya en trabajo abierto que merece reconocimiento explícito:

- [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) (Alan Buscaglia / Gentleman Programming) como base original del mod de Herdr.
- [Herdr](https://herdr.dev) como escritorio terminal GPUI extensible.
- Pi (Mario Zechner) como motor base de agentes sobre el que operan tanto Pi puro como Gentle Shell.
- Lucide Icons (ISC), Picovoice PvRecorder (Apache-2.0), k2-fsa `sherpa-onnx` (Apache-2.0), NVIDIA Parakeet TDT (CC-BY-4.0) y `faster-whisper` / `CTranslate2` (MIT).

Distribuido bajo licencia **MIT** (`Copyright (c) 2026 Thiscloud` conservando `Copyright (c) 2025 Mario Zechner`). Ver [`LICENSE`](LICENSE) y [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

<p align="center"><strong>Tu escritorio GPUI para agentes Pi, sin resignar la velocidad de la terminal.</strong></p>
