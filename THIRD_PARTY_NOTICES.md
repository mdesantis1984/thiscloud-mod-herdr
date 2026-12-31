# Avisos de terceros

[Inicio](README.md) · [Documentación](docs/README.md)

## Gentle Shell

Este repositorio redistribuye, con adaptaciones, la carpeta `herdr/` de Gentle Shell.

| Campo | Valor |
|---|---|
| Componente | Gentle Shell (carpeta `herdr/`) |
| Origen | <https://github.com/Gentleman-Programming/gentle-shell> |
| Commit de origen | `ffff929f760c70c290f02a4d9b2cd10308882eaa` (2026-11-20) |
| Licencia | MIT |
| Derechos de autor | Copyright (c) 2025 Mario Zechner |
| Archivo de licencia | [`LICENSE`](LICENSE) |

Rutas redistribuidas:

| Ruta en este repositorio | Origen en Gentle Shell | Estado |
|---|---|---|
| `mods/` | `herdr/mods/` | Adaptada: mods renombrados de `gentle-*` a `thiscloud-*`, con textos en español y paneles ampliados |
| `layouts/` | `herdr/layouts/` | Adaptada: layout `thiscloud-herdr` |
| `themes/` | `herdr/themes/` | Adaptada: tema `rosefall-pink` con la paleta de Thiscloud / Gentle Shell |

El aviso de derechos de autor y el permiso de la licencia MIT original se conservan en [`LICENSE`](LICENSE), junto con los derechos de autor de Thiscloud sobre las adaptaciones. El commit de origen queda registrado para que la procedencia sea verificable.

## Iconografía Lucide

Varios íconos SVG dentro de `mods/thiscloud-gentle-panel/icons/` derivan de Lucide Icons.

| Campo | Valor |
|---|---|
| Componente | Lucide Icons |
| Origen | <https://github.com/lucide-icons/lucide> |
| Licencia | ISC |
| Derechos de autor | Copyright (c) Lucide Contributors |

## Motor de dictado de voz y transcripción local (`extensions/thiscloud-tinyasr/`, `extensions/thiscloud-herdr-voice/`, `extensions/thiscloud-herdr-transcribe/`)

El sistema de dictado offline (`F8`) y transcripción local de adjuntos de audio/video (`📎`) utiliza por defecto **Telegram TinyASR INT4** (compilado en Rust en tiempo de instalación y con pesos descargados bajo demanda mediante `npm run setup:voice`; no se versionan binarios compilados ni pesos de modelos en Git), junto con motores opcionales de respaldo:

| Componente | Uso | Origen | Licencia |
|---|---|---|---|
| **Telegram TinyASR** (`dkaraush/tinyasr`, rev `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`) | Motor ASR nativo en Rust (INT4, CPU, ~90 MiB RAM, `0 MB` VRAM) predeterminado para dictado en vivo (`F8`) y transcripción de adjuntos (`📎`), incluyendo los modelos `en-es-it-pt.tzf.gz`, `tinylid.bin.gz` y `tinypar.tpar.gz` | <https://github.com/dkaraush/tinyasr> · <https://huggingface.co/TelegramMessenger/TinyASR> | Apache-2.0 (Telegram Messenger / Daniil Karaush) |
| **Silero VAD** (`silero_vad.onnx.gz`) | Detección de actividad de voz (VAD) integrada en el flujo streaming de TinyASR y en `tinylid` | <https://github.com/snakers4/silero-vad> | MIT (Silero Team) |
| **YODAS v3** (ESPnet) | Corpus principal de entrenamiento de los modelos multilingües de Telegram TinyASR (atribución requerida por el proyecto upstream) | <https://huggingface.co/datasets/espnet/yodas3> | CC BY 3.0 (ESPnet / YODAS) |
| `@picovoice/pvrecorder-node` (`1.2.9`) | Captura de micrófono PCM 16 kHz en Node.js | <https://github.com/Picovoice/pvrecorder> | Apache-2.0 (Picovoice Inc.) |
| `sherpa-onnx` | Inferencia ONNX local en CPU para el motor opcional Parakeet | <https://github.com/k2-fsa/sherpa-onnx> | Apache-2.0 (k2-fsa) |
| NVIDIA Parakeet TDT 0.6B v3 (cuantizado int8 por k2-fsa) | Modelo ASR offline opcional / fallback en CPU | <https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3> | CC-BY-4.0 (NVIDIA) |
| `faster-whisper` / `CTranslate2` | Fallback opcional para transcripción de adjuntos de audio/video y motor Whisper GPU opcional | <https://github.com/SYSTRAN/faster-whisper> | MIT |

> **Nota de cumplimiento (Apache-2.0 §4 y CC BY 3.0)**: el crate puente `extensions/thiscloud-tinyasr/` se distribuye bajo licencia **Apache-2.0** (`Cargo.toml`), conserva los avisos de atribución y licencia de **Telegram TinyASR** (`dkaraush/tinyasr` / `TelegramMessenger/TinyASR`), **Silero VAD** (MIT) y **YODAS v3** (CC BY 3.0), y descarga el código fuente y modelos upstream desde sus repositorios oficiales únicamente cuando el usuario ejecuta `npm run setup:voice`.
