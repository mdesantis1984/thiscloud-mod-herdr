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
- Los audios y videos se transcriben **en tu propia PC** con `faster-whisper` (usa CPU automáticamente si no tenés placa NVIDIA) y el progreso aparece en la card **Jobs**.

### 4. Dictado por voz 100 % offline (`F8`)
- Apretá **`F8`** (o el ícono de micrófono) para empezar a hablar y volvé a apretarlo para terminar.
- Funciona **sin internet y sin costo por minuto** usando `Parakeet TDT 0.6B v3 int8` en CPU (`0 MB` de VRAM por defecto), aislado fuera de la memoria de Herdr.
- Soporta tomas de hasta **15 minutos**, incluye **3 animaciones de onda** (*Spectrum Glow*, *Neon Ribbon*, *Aurora Doble*) y un **Diccionario nativo de reemplazos** en *Configuración → Dictado y onda de voz* para corregir términos técnicos o nombres propios en vivo.
