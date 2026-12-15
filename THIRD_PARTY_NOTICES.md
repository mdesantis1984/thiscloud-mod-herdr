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

## Motor de dictado de voz local (`extensions/thiscloud-herdr-voice/`)

El motor de dictado de voz offline incluido en este repositorio utiliza dependencias de terceros que se instalan en tiempo de ejecución mediante `npm run setup:voice` (no se versionan binarios ni pesos de modelos en Git):

| Componente | Uso | Origen | Licencia |
|---|---|---|---|
| `@picovoice/pvrecorder-node` (`1.2.9`) | Captura de micrófono PCM 16 kHz en Node.js | <https://github.com/Picovoice/pvrecorder> | Apache-2.0 (Picovoice Inc.) |
| `sherpa-onnx` | Inferencia ONNX local en CPU para Parakeet | <https://github.com/k2-fsa/sherpa-onnx> | Apache-2.0 (k2-fsa) |
| NVIDIA Parakeet TDT 0.6B v3 (cuantizado int8 por k2-fsa) | Modelo ASR offline predeterminado en CPU | <https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3> | CC-BY-4.0 (NVIDIA) |
| `faster-whisper` / `CTranslate2` | Transcripción offline de adjuntos de audio/video (`extensions/thiscloud-herdr-transcribe/`) y motor Whisper GPU opcional | <https://github.com/SYSTRAN/faster-whisper> | MIT |
