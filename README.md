<p align="center">
  <img src="docs/assets/brand/thiscloud-mod-herdr-hero.png" width="100%" alt="Portada de Thiscloud Mod Herdr: mascota robot oficial de Thiscloud sobre un horizonte luminoso con íconos de terminal, micrófono y nodos MCP, junto al título Thiscloud Mod Herdr.">
</p>

# Thiscloud Mod Herdr

> **Tu escritorio visual nativo para trabajar con asistentes de IA en Herdr: simple de instalar, agnóstico de proveedores y listo para usar en minutos.**

Extensión open source para [Herdr Desktop](https://herdr.dev) basada en [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) y compatible con **Gentle Shell Pi** y **Pi puro**. Convierte la terminal de tu agente de IA en un escritorio visual moderno con barra de proyectos, cuadro de mensajes con dictado por voz offline (`F8`), seguimiento de subagentes y procesos en vivo, explorador de archivos, revisión de cambios Git, control de MCP Servers y 9 temas en vivo — **sin modificar binarios de terceros**.

[Empezar desde cero](docs/getting-started.md) · [Instalación](#instalación-en-1-paso) · [Prompt para agentes IA](#instalalo-con-tu-agente-de-ia-copiar-y-pegar) · [Módulos](#qué-incluye-módulo-por-módulo) · [Arquitectura](docs/architecture.md) · [Documentación](docs/README.md) · [Español](README.md) | [English](README.en.md)

<p align="center">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci-push.yml"><img alt="CI" src="https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci-push.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-334155"></a>
  <img alt="Plataformas Linux Windows macOS" src="https://img.shields.io/badge/instalador-Linux_%7C_Windows_%7C_macOS-2496ED">
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/tag/v0.13.0"><img alt="Release v0.13.0" src="https://img.shields.io/badge/release-v0.13.0-455a64"></a>
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/releases"><img alt="Descargas totales en GitHub" src="https://img.shields.io/github/downloads/mdesantis1984/thiscloud-mod-herdr/total?color=2e7d32&label=descargas"></a>
  <a href="https://github.com/mdesantis1984/thiscloud-mod-herdr/stargazers"><img alt="Estrellas en GitHub" src="https://img.shields.io/github/stars/mdesantis1984/thiscloud-mod-herdr?style=social"></a>
</p>
<p align="center">
  <a href="https://herdr.dev/layouts"><img alt="Herdr Gallery Layout" src="https://img.shields.io/badge/Herdr_Gallery-herdr--layout-0f766e"></a>
  <img alt="Gentle Shell y Pi puro" src="https://img.shields.io/badge/runtime-Gentle_Shell_%2B_Pi_puro-6a1b9a">
  <img alt="9 temas en vivo" src="https://img.shields.io/badge/temas_live-9_presets_GPUI-6a1b9a">
  <img alt="Voz offline" src="https://img.shields.io/badge/voz_offline-TinyASR_INT4_%7C_~90MB_RAM_%7C_0MB_VRAM-6a1b9a">
</p>

> ¿Te resultó útil **Thiscloud Mod Herdr**? Dejanos una ⭐ en GitHub para ayudar a que más gente de la comunidad de Herdr lo descubra, o agregalo directo desde nuestra [receta para Herdr Gallery](herdr/RECIPE.md).

**¿Nunca programaste con agentes de IA en terminal?** Empezá por nuestra [Guía desde cero sin jerga](docs/getting-started.md).

---

## Instalación en 1 paso

### Opción 1 — Instalador automático multiplataforma (recomendado, sin dependencias)

No necesitás instalar Go ni Node.js. Descargá el ejecutable de tu sistema desde [GitHub Releases (`v0.13.0`)](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest):

| Sistema operativo | Binario oficial |
| --- | --- |
| **Windows (64 bits)** | `thiscloud-mod-herdr-installer-windows-amd64.exe` |
| **Linux (x64)** | `thiscloud-mod-herdr-installer-linux-amd64` |
| **Linux (ARM64)** | `thiscloud-mod-herdr-installer-linux-arm64` |
| **macOS (Apple Silicon)** | `thiscloud-mod-herdr-installer-darwin-arm64` |

**¿Qué hace solo al ejecutarlo?**
1. Revisa si ya tenés **Herdr Desktop** instalado y si está al día contra el canal oficial `releases.herdr.dev`.
2. Si Herdr falta o es una versión vieja, ejecuta el instalador oficial de Herdr automáticamente (si ya tenés la última versión, lo omite).
3. Instala **Thiscloud Mod Herdr** completo (layout, 9 temas, los 3 mods y las extensiones en todos tus entornos de Gentle Shell / Pi) y lo deja activado por defecto.

```bash
# Linux / macOS
chmod +x ./thiscloud-mod-herdr-installer-*
./thiscloud-mod-herdr-installer-*
```

```powershell
# Windows (PowerShell)
.\thiscloud-mod-herdr-installer-windows-amd64.exe
```

> Verificá la integridad antes de ejecutar usando `SHA256SUMS.txt` del mismo release. Para probar sin tocar nada, agregá `--dry-run`.

---

## Instalalo con tu agente de IA (copiar y pegar)

Si ya usás **Antigravity, Claude Code, Codex, Gentle Shell o Cursor**, podés dejar que tu propio agente haga toda la instalación y verificación por vos.

Primero (opcional si clonaste el repo) vinculá la skill oficial en tu agente:

```bash
mkdir -p ~/.claude/skills && ln -s "$PWD/skill/thiscloud-mod-herdr" ~/.claude/skills/thiscloud-mod-herdr   # Claude Code
mkdir -p ~/.codex/skills  && ln -s "$PWD/skill/thiscloud-mod-herdr" ~/.codex/skills/thiscloud-mod-herdr    # Codex CLI
mkdir -p ~/.agents/skills && ln -s "$PWD/skill/thiscloud-mod-herdr" ~/.agents/skills/thiscloud-mod-herdr   # Antigravity / Gentle Shell / otros
```

*(En otros agentes, copiá la carpeta `skill/thiscloud-mod-herdr/` dentro de su carpeta de skills o instrucciones.)*

Después **copiá y pegá este único prompt** en tu agente de IA:

```text
Instalá y verificá Thiscloud Mod Herdr en mi computadora siguiendo la skill oficial del repositorio https://github.com/mdesantis1984/thiscloud-mod-herdr (skill/thiscloud-mod-herdr/SKILL.md). Descargá el instalador nativo correspondiente a mi sistema operativo desde el último release oficial junto con SHA256SUMS.txt, verificá el hash SHA-256, corré primero --dry-run y luego instalalo dejando el layout thiscloud-herdr por defecto (dejando que el instalador verifique o actualice Herdr Desktop automáticamente si hace falta). Si quiero voz offline F8, preguntame antes de correr setup:voice. Al terminar ejecutá herdr-app check en los 3 mods y herdr-app status para confirmar "errors": []. No modifiques binarios de terceros, no imprimas ni expongas credenciales y reportame cada verificación.
```

---

## Cómo se ve en acción

> Todas las capturas siguientes fueron generadas en vivo en un sandbox aislado de Herdr (`Xvfb`) sobre un proyecto de demostración (`demo-app`), sin datos personales.

### Escritorio completo (`Rosefall Pink`)

<p align="center">
  <img src="docs/assets/screenshots/workspace-overview.png" width="100%" alt="Vista principal de Thiscloud Mod Herdr en tema Rosefall Pink con barra lateral de proyectos, terminal central, explorador de archivos y Activity Rail derecho.">
</p>

*Barra izquierda **Thiscloud** con proyectos ordenados y buscador, terminal central limpia, explorador **Files** con íconos por lenguaje y estado Git, y **Activity Rail** derecho con accesos a todos los módulos.*

### Pantallas clave de cada módulo

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/agents-and-jobs.png" width="100%" alt="Panel de Agentes y Jobs en vivo">
      <br><strong>Agentes y Jobs en vivo</strong><br>
      Seguí subagentes paralelos separados de las herramientas (<code>tools</code>) y controlá procesos largos con salida en tiempo real, pausa, reanudación y cancelación.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/files-and-changes.png" width="100%" alt="Panel de Cambios Git">
      <br><strong>Archivos y Cambios Git</strong><br>
      Revisá archivos modificados, diffs línea por línea en ventanas flotantes y menús contextuales completos que nunca se recortan.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/mcp-and-integrations.png" width="100%" alt="Panel de MCP Servers por sesión">
      <br><strong>MCP Servers por sesión y global</strong><br>
      Activá o desactivá servidores MCP al vuelo y reconectá sin caché con un clic (<code>↻</code>) tras cambiar una clave, sin reiniciar Herdr.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/integrations-modules.png" width="100%" alt="Panel de Integraciones con íconos oficiales">
      <br><strong>Integraciones y Proveedores agnósticos</strong><br>
      Íconos oficiales de cada herramienta y botón directo de inicio de sesión cuando un puente o proveedor requiere autenticarse.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/live-themes-settings.png" width="100%" alt="Configuración de Temas y colores en vivo">
      <br><strong>9 temas en vivo + Tipografía</strong><br>
      Alterná entre 9 temas oscuros y claros al instante, personalizá el acento y ajustá fuentes con la <em>Mesa de lectura</em>.
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/voice-waveforms.png" width="100%" alt="Configuración de dictado por voz offline y diccionario de reemplazos">
      <br><strong>Dictado offline (<code>F8</code>) y Diccionario</strong><br>
      Hablá hasta 15 minutos sin internet con <code>Telegram TinyASR INT4</code> (<code>~90 MiB</code> RAM, <code>0 MB</code> VRAM, fallback a Parakeet/Whisper), ondas animadas, selector de motor/idioma y diccionario nativo de reemplazos en vivo.
    </td>
  </tr>
</table>

---

## Qué incluye, módulo por módulo

Cada área de la aplicación tiene su guía clara en lenguaje sencillo:

| Módulo | Para qué sirve | Guía detallada |
| --- | --- | --- |
| **Espacio de trabajo y Sidebar** | Proyectos activos arriba, inactivos plegables, buscador, menú `+` multi-home y menús con clic derecho. | [Ver guía](docs/modules/workspace-and-sidebar.md) |
| **Composer y Voz offline (`F8`)** | Cuadro multilínea, historial, autocompletado `/`/`@`/`!`, adjuntos multimedia, dictado sin internet y transcripción local. | [Ver guía](docs/modules/composer-and-voice.md) |
| **Agentes y Jobs en vivo** | Subagentes paralelos vs tool calls, inspector flotante de hilos y procesos largos en vivo con pausa/reanudación/cancelación y aviso al agente. | [Ver guía](docs/modules/agents-and-jobs.md) |
| **Archivos y Cambios Git** | Explorador de archivos, menú contextual sin recortes, visor flotante, árbol de cambios y Diff Inspector. | [Ver guía](docs/modules/files-and-changes.md) |
| **MCP, Integraciones y Proveedores** | Toggles MCP por sesión/global, reconexión sin caché en 1 clic, íconos oficiales y soporte agnóstico de proveedores/puentes. | [Ver guía](docs/modules/mcp-and-integrations.md) |
| **Configuración, Temas y Actualizaciones** | 9 temas en vivo, tipografía y Mesa de lectura, perfiles, actualizaciones guiadas sin carteles repetitivos y Changelog con último log. | [Ver guía](docs/modules/settings-models-and-updates.md) |

---

## Arquitectura limpia y cómo explorar el repositorio

El proyecto sigue **Clean + Screaming Architecture** con *vertical slices* bajo `mods/thiscloud-gentle-panel/features/` y guardas arquitectónicas verificadas en cada test (`npm run check`):

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart LR
  INST["Instalador Go"] --> HERDR["Herdr Desktop"]
  HERDR --> MODS["3 Mods GPUI"]
  MODS <--> IPC["Contratos locales 0600"]
  IPC <--> EXT["Extensiones Pi / Gentle Shell"]
  MODS --> VOICE["TinyASR INT4 (F8 + adjuntos)"]
  VOICE -.->|fallback| LEGACY["Parakeet / Whisper"]

  classDef client fill:#9ec5fe,stroke:#2f6fcb,color:#0b1f3a
  classDef service fill:#cbb8f5,stroke:#6f42c1,color:#24103f
  classDef data fill:#8fd6c4,stroke:#1a7f64,color:#06261f
  classDef fallback fill:#ffd88a,stroke:#b7791f,color:#3a2600

  class INST,HERDR,MODS client
  class IPC data
  class EXT,VOICE service
  class LEGACY fallback
```

| Carpeta | Responsabilidad |
| --- | --- |
| [`installer/`](installer/) | Instalador nativo en Go (Linux, Windows, macOS) con detección/actualización oficial de Herdr. |
| [`mods/`](mods/) | Los 3 mods de Herdr (`thiscloud-gentle-panel` con `core/`, `shared/`, `shell/`, `features/`; `thiscloud-sidebar` y `thiscloud-tabs` con `domain/` + `ui/`). |
| [`extensions/`](extensions/) | Extensiones para Gentle Shell y Pi puro (`tui-sync`, `mcp`, `jobs`, `transcribe`, `voice`, `tinyasr`). |
| [`runtime/`](runtime/) | Helpers Node desplegados junto al mod (`bootstrap`, `herdr-stack-updater`, `herdr-voice-bridge`, `setup-voice`). |
| [`presets/`](presets/) | Layout `thiscloud-herdr.json` y los 9 temas JSON en vivo. |
| [`tests/`](tests/) | Suite offline organizada por capa (`mods/`, `extensions/`, `runtime/`, `repo/` incluyendo guardas de arquitectura). |
| [`tools/`](tools/) | Scripts de instalación local (`install.mjs`), compilación de releases (`build-release.mjs`) y checks CI. |
| [`skill/thiscloud-mod-herdr/`](skill/thiscloud-mod-herdr/SKILL.md) | Skill portable lista para instalar y diagnosticar desde cualquier agente IA. |
| [`docs/`](docs/README.md) | Guías para principiantes, documentación por módulo, arquitectura y capturas. |

---

## Instalación desde código fuente (desarrolladores)

Si querés desarrollar sobre el repositorio (requiere **Node.js >= 22** y **Go >= 1.22** para compilar binarios):

```bash
git clone https://github.com/mdesantis1984/thiscloud-mod-herdr.git
cd thiscloud-mod-herdr
npm run check          # Ejecuta toda la suite de tests + guardas arquitectónicas + validación de links
npm run install:herdr  # Instala en ~/.config/herdr-app y todos los homes Pi/Gentle Shell descubiertos
npm run setup:voice    # Opcional: compila e instala Telegram TinyASR INT4 (~45 MB, F8 + adjuntos)
npm run build:release  # Opcional: genera binarios en release/{linux,windows,mac}/ + SHA256SUMS.txt
```

Para desinstalar de forma 100 % reversible: `node tools/install.mjs --uninstall`.

## Estado del proyecto (`v0.13.0`)

| Dimensión | Estado |
| --- | --- |
| **Implementado** | Motor nativo Rust **Telegram TinyASR INT4** (~45 MB en disco, ~90 MiB RAM pico, `0 MB` VRAM, `0 MB` en reposo) para dictado `F8` y transcripción de adjuntos `📎` con selector de motor/idioma y fallback a Parakeet/Whisper, instalador nativo multiplataforma en Go, soporte nativo Windows/Linux/macOS sin `sh` ni `sqlite3` externo, paridad completa de hosts remotos sobre `{ on: machine }`, personalización del Composer + pegado `Ctrl+V`, arquitectura limpia modular, separación tool calls vs subagentes, menús contextuales con auto-clamping, Jobs en vivo con control `PGID`, MCP sin caché e integraciones agnósticas. |
| **Verificado** | `npm run check` (`349` tests offline + guardas AST `no-undef` y multiplataforma Windows + `docs:check`), `cargo test` (`thiscloud-tinyasr`), `go test ./...`, matriz multi-escenario en sandbox Linux, Windows 11 real (WinBoat) y macOS Apple Silicon (`macos-15`), `herdr-app check` en los 3 mods, verificaciones independientes y gate LabSecurity. |
| **Licencia y créditos** | Licencia [MIT](LICENSE) (y Apache-2.0 en `extensions/thiscloud-tinyasr/`). Basado en [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell), diseñado para [Herdr](https://herdr.dev) (Apache-2.0) e impulsado en voz offline por [Telegram TinyASR](https://github.com/dkaraush/tinyasr) (Apache-2.0, con [Silero VAD](https://github.com/snakers4/silero-vad) MIT y corpus [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) CC BY 3.0). Ver [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) y [CHANGELOG.md](CHANGELOG.md). |
