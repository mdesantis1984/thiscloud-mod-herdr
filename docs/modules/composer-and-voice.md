# Composer, Dictado por Voz (`F8`) y Transcripción

[Documentación](../README.md) · [Guía inicial](../getting-started.md) · [Inicio](../../README.md)

El **Composer** es el cuadro inferior donde conversás con tu asistente de IA. Fue pensado para que puedas escribir textos largos, adjuntar archivos o hablar naturalmente como en una app de escritorio moderna.

![Dictado por voz y diccionario de reemplazos](../assets/screenshots/voice-waveforms.png)

## Qué podés hacer desde el Composer

### 1. Escribir y enviar instrucciones
- **Multilínea real**: usá `Shift+Enter` para bajar de renglón y `Enter` para enviar.
- **Enviar mientras trabaja**: si la IA ya está procesando una tarea, podés mandar una indicación inmediata (`Enter`) o poner tu siguiente pedido en cola (`Alt+Enter` o botón **`+ Cola`**).
- **Borrador independiente por pestaña**: si empezaste a escribir en un proyecto y cambiás a otro, tu borrador queda guardado en su pestaña sin mezclarse.
- **Historial (`↑` / `↓`)**: recuperá instrucciones anteriores sin volver a escribirlas.
- **Autocompletado inteligente**:
  - Escribí `/` para ver todos los comandos disponibles.
  - Escribí `@` para mencionar archivos de tu proyecto.
  - Escribí `!` para ejecutar comandos rápidos.

### 2. Mascota animada y controles rápidos
- **Avatar dinámico**: muestra si el asistente está trabajando, usando herramientas o coordinando varios subagentes en paralelo (el número solo aparece cuando hay **más de 1 subagente real** corriendo).
- **Chips en la barra inferior**:
  - **Modelo**: cambiá de modelo de IA en vivo sin cerrar la sesión.
  - **Esfuerzo**: elegí cuánto tiempo de razonamiento querés que use (*low*, *medium*, *high*).
  - **Permisos**: cambiá entre modo normal, solo lectura o aprobación automática.
  - **Contexto y `$ Uso`**: mirá cuánta memoria de conversación llevás usada y cuánto costó el último turno y la sesión.
  - **Acciones rápidas (`⚡`)**: menú hacia arriba con `Nueva sesión`, `Recargar`, `Configuración` y `Salir`.

### 3. Adjuntos y transcripción local (`📎`)
- Adjuntá **imágenes**, **audios** o **videos** directamente al prompt.
- Los audios y videos se transcriben **en tu propia PC**: en modo **Automático** usa **Telegram TinyASR INT4** (~50–115× tiempo real en CPU, ~90–130 MiB de RAM, `0 MB` de VRAM, detección automática de idioma `tinylid` y separación de párrafos `tinypar`) y cae a `faster-whisper large-v3` (o podés fijar cualquiera de los dos en *Configuración → Dictado y onda de voz*). El progreso aparece en vivo en la card **Jobs**.

### 4. Dictado por voz 100 % offline (`F8`)
- Apretá **`F8`** (o el ícono de micrófono) para empezar a hablar y volvé a apretarlo para terminar.
- Funciona **sin internet y sin costo por minuto** usando por defecto **Telegram TinyASR INT4** en CPU (~45 MB totales en disco, ~90 MiB de RAM pico, `0 MB` retenidos en reposo, `0 MB` de VRAM, arranque en ~150 ms, streaming real + Silero VAD + detección de fin de turno EOU y *context biasing* nativo con tu diccionario), con fallback automático y selector en *Configuración* para **Parakeet TDT 0.6B v3** o **Whisper GPU**.
- Soporta tomas de hasta **15 minutos**, selección de idioma (`es`, `en`, `pt`, `it`, `auto`), **3 animaciones de onda** (*Spectrum Glow*, *Neon Ribbon*, *Aurora Doble*) y un **Diccionario nativo de reemplazos** en *Configuración → Dictado y onda de voz* para corregir términos técnicos o nombres propios en vivo.

## Flujo de dictado (`F8`) y transcripción local (`📎`)

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontFamily": "ui-sans-serif, system-ui, sans-serif", "lineColor": "#6e7781", "textColor": "#1f2328", "edgeLabelBackground": "#ffffff"}}}%%
flowchart LR
  subgraph F8["Dictado en vivo (F8)"]
    MIC["Micrófono (PvRecorder 16 kHz)"] --> BRIDGE["herdr-voice-bridge.mjs"]
    BRIDGE --> SERVE["thiscloud-tinyasr serve-stdio\n(Streaming + Silero VAD + EOU\n+ Context Biasing + Voseo)"]
    BRIDGE -.->|fallback o selector| PARA["Parakeet TDT 0.6B v3 / Whisper"]
  end

  subgraph CLIP["Adjuntos de audio/video (📎)"]
    MEDIA["Audio / Video"] --> RUNNER["runner.mjs (pi-voice.slice)"]
    RUNNER --> TFILE["thiscloud-tinyasr transcribe-file\n(ffmpeg streaming + tinylid + tinypar)"]
    RUNNER -.->|fallback o selector| WHISP["faster-whisper large-v3"]
  end

  SERVE --> COMP["Composer (texto + ondas en vivo)"]
  PARA --> COMP
  TFILE --> JOBS["Card Jobs + Adjunto transcrito"]
  WHISP --> JOBS

  classDef input fill:#9ec5fe,stroke:#2f6fcb,color:#0b1f3a
  classDef tiny fill:#cbb8f5,stroke:#6f42c1,color:#24103f
  classDef fallback fill:#ffd88a,stroke:#b7791f,color:#3a2600
  classDef output fill:#8fd6c4,stroke:#1a7f64,color:#06261f

  class MIC,MEDIA,BRIDGE,RUNNER input
  class SERVE,TFILE tiny
  class PARA,WHISP fallback
  class COMP,JOBS output
```

### Comparativa rápida de motores locales

| Motor | Rol por defecto | Disco | RAM pico / reposo | VRAM | Arranque |
| --- | --- | --- | --- | --- | --- |
| **Telegram TinyASR INT4** (`thiscloud-tinyasr`) | **Predeterminado** (`F8` y adjuntos `📎`) | `~45 MB` | `~90 MiB` / `0 MB` | `0 MB` | `~150 ms` |
| **Parakeet TDT 0.6B v3 int8** (`sherpa-onnx`) | Opcional / fallback (`F8`) | `~745 MB` | `~1.15 GiB` / daemon `15m` | `0 MB` | `~1.6 s` |
| **faster-whisper large-v3** (`CTranslate2`) | Opcional / fallback (`📎` y GPU) | `~3.1 GB` | Variable (CPU/GPU) | Opcional CUDA | `~2–4 s` |

## Créditos y licencias del motor de voz

El nuevo motor de voz offline se apoya en proyectos open source cuyos avisos de licencia y atribución se conservan íntegros en [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md):

- **Telegram TinyASR** ([`dkaraush/tinyasr`](https://github.com/dkaraush/tinyasr) · [`TelegramMessenger/TinyASR`](https://huggingface.co/TelegramMessenger/TinyASR)) — **Apache License 2.0** (código Rust y modelos `en-es-it-pt`, `tinylid`, `tinypar`).
- **Silero VAD** ([`snakers4/silero-vad`](https://github.com/snakers4/silero-vad)) — **MIT License** (detección de actividad de voz).
- **YODAS v3 / ESPnet** ([`espnet/yodas3`](https://huggingface.co/datasets/espnet/yodas3)) — **CC BY 3.0** (corpus de entrenamiento atribuido por TinyASR).
- **Respaldos y captura**: `@picovoice/pvrecorder-node` (Apache-2.0), `sherpa-onnx` (Apache-2.0), NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0) y `faster-whisper` (MIT).
