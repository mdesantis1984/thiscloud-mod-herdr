# Arquitectura de Thiscloud Mod Herdr

[Inicio](../README.md) · [Documentación](README.md) · [English](architecture.en.md)

Este documento explica cómo está organizado el repositorio en **Clean + Screaming Architecture**, cómo crecen los módulos de forma orgánica sin inflar archivos gigantes y cómo se comunican el instalador binario, Herdr Desktop, las extensiones de Pi/Gentle Shell y el motor de voz offline sin modificar binarios de terceros.

## 1. Arquitectura de carpetas (Clean + Screaming)

El árbol del repositorio refleja directamente las responsabilidades del sistema:

```text
Thiscloud Mod Herdr/
├── installer/                     # Binario Go multiplataforma (Linux / Windows / macOS)
├── mods/                          # Solo los 3 mods activos de Herdr (QuickJS ESM)
│   ├── thiscloud-gentle-panel/
│   │   ├── main.js                # Wiring principal del panel, composer y modales
│   │   ├── core/                  # Dominio base: feed, actions, matcher, geometry, feature-registry, types
│   │   ├── shared/ui/             # Primitivas UI compartidas e íconos oficiales de marca
│   │   ├── shell/                 # Activity Rail y menú rápido
│   │   ├── icons/                 # Kit gráfico SVG/PNG oficial (brands/, mascot/, ui/)
│   │   └── features/              # 13 vertical slices autocontenidos
│   │       ├── agents/            # Card Agents + Inspector de hilos
│   │       ├── changes/           # Card Changes + parser + Diff Inspector
│   │       ├── composer/          # Composer, autocomplete, attachments, history, mascot, effort, permissions
│   │       ├── files/             # Card Files + operaciones + File Viewer
│   │       ├── integrations/      # Card Integrations (agnóstica por proveedor)
│   │       ├── jobs/              # Card Jobs + Job Inspector streaming + controles PGID
│   │       ├── mcp/               # Card MCP + reconexión sin caché + Inspector
│   │       ├── providers/         # Proveedores, Bridges CLI, Model Picker y Perfiles
│   │       ├── sessions/          # Historial y cambio de sesiones
│   │       ├── settings/          # Configuración, 9 temas, tipografía, actualizaciones y Changelog
│   │       ├── stats/             # Estadísticas, límites de plan y modal de Uso
│   │       ├── todos/             # Card To Do sincronizada con la sesión
│   │       └── voice/             # Voz offline F8, ondas, reemplazos y transcripción
│   ├── thiscloud-sidebar/         # domain/ + ui/ + icons/
│   └── thiscloud-tabs/            # domain/ + ui/ + SVGs
├── extensions/                    # Extensiones Pi / Gentle Shell (tui-sync, mcp, jobs, transcribe, voice, tinyasr)
├── runtime/                       # Helpers Node empaquetados dentro del mod instalado
├── presets/                       # Artefactos declarativos de Herdr (layouts/ y themes/)
├── tests/                         # Suite completa espejando cada capa (mods/, extensions/, runtime/, repo/)
├── tools/                         # Automatización de desarrollo, CI, release y validación documental
├── release/                       # Binarios compilados (gitignored) + README de descarga
├── skill/thiscloud-mod-herdr/     # Skill portable para agentes IA
└── docs/                          # Documentación bilingüe + guías por módulo + capturas Xvfb
```

## 2. Crecimiento modular y exponencial orgánico

Cada módulo nuevo sigue 4 reglas mecánicas verificadas automáticamente en CI por [`tests/repo/architecture.test.mjs`](../tests/repo/architecture.test.mjs):

1. **Dependencia unidireccional estricta**: dentro de cada vertical slice (`features/<nombre>/`), los archivos puros `*-model.js` **nunca** importan `*-view.js` ni el runtime `"herdr"`. Toda lógica de negocio se prueba offline en milisegundos con Node.
2. **Registro declarativo (`core/feature-registry.js`)**: cada carpeta dentro de `features/` debe existir 1:1 en `PANEL_FEATURES` con su contrato (`id`, `dir`, `kind`, `summary`).
3. **Contratos agnósticos por puertos**: los puentes de IA (`claude-bridge`, `codex`, `agy-cli`, OpenAI, etc.) y extensiones hablan mediante esquemas versionados (`gentle-shell.desktop-feed/v1`, `thiscloud.bridge-feed/v1`, `thiscloud.jobs-state/v1`, `thiscloud.mcp-state/v1`), sin acoplarse a un único proveedor.
4. **Higiene automática en CI**: la suite falla si aparecen carpetas vacías en `mods/`, archivos basura del sistema (`.directory`, `.DS_Store`), copias duplicadas de `gpui-kit.d.ts` o enlaces rotos en Markdown.

## 3. Vista de componentes y flujo de datos

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart TB
  subgraph INSTALL["Instalador nativo Go (Linux / Windows / macOS)"]
    BIN["Binario instalador"]
    HERDR_REL["releases.herdr.dev"]
  end

  subgraph HERDR["Herdr Desktop (~/.config/herdr-app)"]
    SIDEBAR["thiscloud-sidebar"]
    TABS["thiscloud-tabs"]
    PANEL["thiscloud-gentle-panel"]
    VDATA["data/thiscloud-herdr-voice"]
  end

  subgraph AGENTS["Homes descubiertos (~/.gentle-shell/* o ~/.pi/agent)"]
    SYNC["thiscloud-herdr-tui-sync.js"]
    MCP["thiscloud-herdr-mcp.js"]
    JOBS["thiscloud-herdr-jobs.js"]
    TRANS["thiscloud-herdr-transcribe"]
  end

  subgraph IPC["Contratos locales en disco (0600)"]
    FEED["desktop-feed/v1"]
    BRIDGE["bridge-feed/v1"]
    JSTATE["jobs-state/v1 y mcp-state/v1"]
    OUTBOX["desktop/actions"]
  end

  subgraph VOICE["Voz offline y transcripción local (~/.gentle-shell/voice-tinyasr)"]
    TINYASR["thiscloud-tinyasr (Rust INT4 · ~90 MiB · 0 VRAM)"]
    VFALLBACK["Fallback: Parakeet CPU / faster-whisper"]
  end

  BIN -.->|verifica o actualiza| HERDR_REL
  BIN -->|instala mods y presets| HERDR
  BIN -->|instala extensiones| AGENTS

  TABS --> FEED
  SIDEBAR --> FEED
  PANEL <--> FEED
  PANEL <--> BRIDGE
  PANEL <--> JSTATE
  PANEL --> OUTBOX
  OUTBOX --> SYNC
  OUTBOX --> JOBS
  SYNC <--> FEED
  MCP <--> JSTATE
  JOBS <--> JSTATE
  PANEL <--> VDATA
  VDATA -->|F8 streaming| TINYASR
  VDATA -.->|fallback| VFALLBACK
  PANEL --> TRANS
  TRANS -->|adjuntos| TINYASR
  TRANS -.->|fallback| VFALLBACK

  classDef client fill:#9ec5fe,stroke:#2f6fcb,color:#0b1f3a
  classDef service fill:#cbb8f5,stroke:#6f42c1,color:#24103f
  classDef data fill:#8fd6c4,stroke:#1a7f64,color:#06261f
  classDef provider fill:#ffd88a,stroke:#b7791f,color:#3a2600

  class BIN,SIDEBAR,TABS,PANEL client
  class SYNC,MCP,JOBS,TRANS,VDATA,TINYASR service
  class FEED,BRIDGE,JSTATE,OUTBOX data
  class HERDR_REL,VFALLBACK provider
```

## 4. Compatibilidad dual: Gentle Shell Pi vs Pi puro

| Capa | Bajo Gentle Shell Pi | Bajo Pi puro (`~/.pi/agent`) |
| --- | --- | --- |
| **Feed de sesión** | Lo publica `gentle-desktop-feed`. El fallback de `thiscloud-herdr-tui-sync.js` permanece dormido. | `thiscloud-herdr-tui-sync.js` emite `gentle-shell.desktop-feed/v1` atómico (`0600`) y lo limpia al salir. |
| **Despacho desde composer** | Cola `desktop/actions/` (`send_prompt`, `abort`, `set_model`, `set_thinking`, `submit_command`). | Mismo contrato procesado por `thiscloud-herdr-tui-sync.js`. |
| **Jobs en vivo** | `thiscloud-herdr-jobs.js` enlaza jobs con su `PGID` (pausa `SIGSTOP`, reanudación `SIGCONT`, cancelación y aviso al agente). | Mismo contrato de jobs y soporte de transcripción `TinyASR INT4` / `faster-whisper`. |
| **Proveedores y bridges** | Descubre `ModelRuntime`, `auth.json` y bridges CLI opcionales de forma agnóstica. | `features/providers/providers-helper.mjs` resuelve `@earendil-works/pi-coding-agent` standalone. |
| **Pantallas exclusivas de Gentle** | `Perfiles`, `Modo de revisión` y `Actualizaciones` activos. | Degradan con mensajes claros cuando `gentle-shell` o `gentle-ai` no existen. |

## 5. Invariantes técnicos de Herdr / GPUI / QuickJS

- **Cero mutación de terceros**: nunca se modifican binarios o paquetes de `herdr-app`, `herdr-core`, `gentle-pi` ni `pi`.
- **Aislamiento de memoria de voz**: en Linux con `systemd --user`, los procesos de voz y transcripción (`thiscloud-tinyasr` en adjuntos, `voice_server.py` y `faster-whisper`) corren en `pi-voice.slice` fuera del cgroup de Herdr; en dictado `F8`, `thiscloud-tinyasr` libera la memoria al finalizar (`0 MB` retenidos en reposo).
- **Guardia `checking()`**: toda vista protege efectos secundarios en `init()` para que `herdr-app check` sea determinista.
- **Cero archivos temporales en `mods/`**: todos los adjuntos, caches y runtime de voz viven bajo `~/.config/herdr-app/data/`.
- **Sin `setTimeout` en QuickJS**: todos los temporizadores usan `cx.timer.after` / `cx.timer.every`.
- **Predicados `key_context` con `>`**: combinador descendiente (`ThiscloudComposerInput > Input`) con contextos dinámicos para no secuestrar otros inputs.
- **Menús contextuales y popovers con clamping**: `core/overlay-geometry.js` ajusta por zoom real (`readHerdrZoom(settings())`), invierte hacia arriba y habilita scroll si el menú excede el viewport.
