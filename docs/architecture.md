# Arquitectura de Thiscloud Mod Herdr

[Inicio](../README.md) · [Documentación](README.md) · [English](architecture.en.md)

Este documento describe cómo se comunican los mods de Herdr, las extensiones de Pi (tanto en Gentle Shell Pi como en Pi puro), el motor de voz offline y el bridge opcional de Antigravity CLI, sin modificar binarios de terceros.

## Vista de componentes

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart TB
  subgraph HERDR["Herdr Desktop (~/.config/herdr-app)"]
    TABS["mods/thiscloud-tabs<br/>Pestañas + herdr-panel-state/v1"]:::client
    PANEL["mods/thiscloud-gentle-panel<br/>Composer GPUI + Rail + Modales"]:::client
    VDATA["data/thiscloud-herdr-voice<br/>Runtime JS/Python ASR"]:::bridge
  end

  subgraph AGENTS["Homes Pi descubiertos (~/.gentle-shell/* o ~/.pi/agent)"]
    SYNC["thiscloud-herdr-tui-sync.js<br/>TUI sync + fallback desktop-feed/v1"]:::bridge
    MCP["thiscloud-herdr-mcp.js<br/>Catálogo + toggles MCP por sesión"]:::bridge
    TRANS["thiscloud-herdr-transcribe/<br/>faster-whisper aislado"]:::bridge
  end

  subgraph IPC["Contratos locales en disco (permisos 0600)"]
    FEED["desktop/sessions/*.json<br/>gentle-shell.desktop-feed/v1"]:::data
    BRIDGE["desktop/bridge/*.json<br/>thiscloud.bridge-feed/v1"]:::data
    OUTBOX["desktop/actions/*<br/>send_prompt / abort / set_model"]:::data
  end

  TABS --> FEED
  PANEL <--> FEED
  PANEL <--> BRIDGE
  PANEL --> OUTBOX
  OUTBOX --> SYNC
  SYNC <--> FEED
  MCP <--> FEED
  PANEL <--> VDATA
  PANEL --> TRANS

  classDef client fill:#eef2ff,stroke:#4f46e5,color:#1e1b4b
  classDef bridge fill:#ecfdf5,stroke:#059669,color:#064e3b
  classDef data fill:#f3f4f6,stroke:#4b5563,color:#111827
```

## Compatibilidad dual: Gentle Shell Pi vs Pi puro

| Capa | Bajo Gentle Shell Pi | Bajo Pi puro (`~/.pi/agent`) |
| --- | --- | --- |
| **Feed de sesión** | Lo publica `gentle-desktop-feed`. El fallback de `thiscloud-herdr-tui-sync.js` permanece 100 % dormido (`GENTLE_SHELL_HOME` o snapshot nativo presente). | `thiscloud-herdr-tui-sync.js` emite `gentle-shell.desktop-feed/v1` atómico (`0600`) con modelo, contexto, uso, actividad y comandos, y lo borra al cerrar. |
| **Despacho desde composer** | Cola `desktop/actions/` (`send_prompt`, `abort`, `set_model`, `set_thinking`, `submit_command`). | Mismo contrato en `desktop/actions/`, procesado por `thiscloud-herdr-tui-sync.js`. |
| **Proveedores y modelos** | Resuelve `ModelRuntime` desde `gentle-pi` y expone `auth.json` + bridges CLI opcionales. | `providers-helper.mjs` resuelve `@earendil-works/pi-coding-agent` standalone (global o `which pi`) y omite `provider-configs.mjs` sin fallar. |
| **Sesiones** | Relanza/crea pestañas con `gentle-shell` y lee sesiones `>1 MiB` con fallback `head`/`tail`. | Detecta rutas bajo `/.pi/agent/` y usa el binario `pi` automáticamente. |
| **Pantallas exclusivas de Gentle** | `Perfiles`, `Modo de revisión` y `Actualizaciones` activos. | Degradan con mensajes claros cuando `gentle-shell` o `gentle-ai` no existen. |

## Motor de dictado de voz y transcripción

1. **Dictado en vivo (`F8` / micrófono)**:
   - `scripts/install.mjs` despliega `extensions/thiscloud-herdr-voice/` en `~/.config/herdr-app/data/thiscloud-herdr-voice/` preservando `node_modules/` entre actualizaciones (cero archivos temporales dentro de `mods/` para no disparar hot-reload de Herdr).
   - `scripts/herdr-voice-bridge.mjs` prioriza el runtime embebido con `@picovoice/pvrecorder-node@1.2.9` listo y conserva fallback a instalaciones previas declaradas en `settings.json`.
   - En Linux con `systemd --user`, cada toma se lanza fuera del cgroup de Herdr mediante `systemd-run --user --scope --quiet --collect --slice=pi-voice.slice`.
   - Cadena automática de motores (`PI_VOICE_ENGINE=auto`): `Parakeet TDT 0.6B v3 int8` en CPU (`sherpa-onnx`, 0 MB VRAM) → `Whisper NPU` → `Moonshine CPU`. `scripts/setup-voice.mjs` (`npm run setup:voice`) automatiza PvRecorder y el modelo Parakeet; `scripts/test-herdr-voice.mjs` valida los módulos JS y Python del motor de forma 100 % offline.
2. **Transcripción de adjuntos (`Audio` / `Video`)**:
   - `extensions/thiscloud-herdr-transcribe/runner.mjs` ejecuta `herdr-transcribe.py` con `faster-whisper` vía `uv run`, incluyendo ruedas CUDA únicamente cuando detecta GPU NVIDIA en Linux `x86_64` y usando CPU en macOS/ARM64/Linux sin GPU.

## Integración opcional con Antigravity CLI (`pi-bridge-cli-agy`)

`Thiscloud Mod Herdr` no depende de `pi-bridge-cli-agy` ni manipula tokens de terceros. Cuando detecta el binario oficial `agy` o un ítem `agy-account` en `thiscloud.bridge-feed/v1`:

- Muestra la sección **Bridges CLI** en `Proveedores` (separada de Suscripciones y Claves de API).
- Invoca únicamente `agy login --status`, `agy login` y `agy logout`, sin escribir ni leer secretos en `auth.json`.
- En la card `INTEGRATIONS`, si `agy-account` llega en estado `degraded`, ofrece el botón rápido **Iniciar sesión**.

## Invariantes técnicos de Herdr / GPUI

- **Cero mutación de terceros**: nunca se editan archivos de `herdr-app`, `herdr-core`, `gentle-pi` ni `pi-bridge-cli-agy`.
- **Guardia `checking()`**: toda vista protege efectos secundarios en `init()` para que `herdr-app check` sea determinista y sin mutaciones.
- **Sin `setTimeout` en QuickJS**: los mods usan `cx.timer.after` / `cx.timer.every`.
- **Predicados `key_context`**: combinador descendiente `>` (`ThiscloudComposerInput > Input`) con contextos dinámicos (`ThiscloudComposerAcOpen`, `ThiscloudComposerEscActive`) para no interceptar otros inputs del workspace.
- **Persistencia CAS y límite `1 MiB`**: actualizaciones sobre archivos existentes mediante `readTextFile → merge → writeTextFile(path, payload, expected)` y lectura acotada para historiales `.jsonl` grandes.
- **Tipografía escalable en vivo**: todas las vistas de `thiscloud-gentle-panel` y `thiscloud-tabs` consumen `shared("thiscloud.typographyPrefs.v1")` y escalan sus textos mediante `resolveUiFontScaler` (`typography-model.js` / `thiscloud-tabs/typography.js`), con un guard estático en `scripts/test-gentle-composer.mjs` que impide literales `.text_size(<número>)` fijos.
- **Telemetría forward-compatible**: `feed.js` acepta versiones menores `v1.<minor>` y preserva campos aditivos (`statuses`, `integrations`); To Do y el rail usan `progress.open` como fuente de verdad tolerante a nuevos estados terminales (como `dropped`), y todos los `matchSessionSnapshot` en `main.js` aplican `excludeTerminalPids` vía `buildMatchTarget()`.
- **Menú `+` multi-home genérico**: `mods/thiscloud-tabs/` (`new-menu-model.js` + `main.js`) reemplaza el popup `+` sin mutar `mods/new-menu` de Herdr, autodetecta todos los homes existentes de Gentle Shell/Pi (`~/.gentle-shell/config.json`, hermanos `~/.gentle-shell*`/`~/.pi*` y `<appHome>/gentle-shell-roots.json`), lanza en 1 clic vía wrapper de shell o `--home` directo y permite agregar/quitar homes personalizados con persistencia CAS sincronizada con `feed.js` y `panel-state.js`.
