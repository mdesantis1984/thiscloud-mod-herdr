# Agentes, Subagentes y Jobs en vivo

[Documentación](../README.md) · [Guía inicial](../getting-started.md) · [Inicio](../../README.md)

Cuando tu asistente delega investigación o verificación a otros agentes, o lanza comandos largos (pruebas, compilaciones, transcripciones), la sección **Agentes** te muestra exactamente qué está pasando en tiempo real.

![Panel de Agentes y Jobs en vivo](../assets/screenshots/agents-and-jobs.png)

## 1. Card `Agents` (Subagentes y actividad de herramientas)

- **Subagentes reales vs herramientas**:
  - Cuando corren subagentes paralelos (como *Explorer*, *Worker* o *Verifier*), el encabezado muestra **`N running`** y el ícono del Activity Rail se ilumina.
  - Cuando el asistente principal ejecuta herramientas del puente (leer archivos, correr pruebas), se muestran separadas como **`N tools`** para no confundirlas nunca con subagentes en paralelo.
  - Si la sesión pasa a estado inactivo (`idle`), cualquier entrada residual se limpia automáticamente.
- **Inspector de hilo flotante**: hacé clic en cualquier subagente para abrir una ventana flotante redimensionable con su conversación, pasos, modelo usado, tokens y costo, además de copiar la ruta o el Markdown completo.
- **Cancelación segura**: los subagentes activos permiten cancelación directa desde su fila.

## 2. Card `Jobs` (Procesos en segundo plano en vivo)

Debajo de **Agents** aparece **Jobs**, donde ves todos los comandos en segundo plano y transcripciones de audio/video:

- **Salida en vivo (streaming)**: hacé clic en un job corriendo para abrir el **Job Inspector** flotante. La salida se actualiza cada `500 ms` con indicador **`● En vivo`** y auto-scroll al final (que se pausa automáticamente si subís a leer líneas anteriores).
- **Vista previa rápida**: cada job activo muestra su última línea de salida directamente en la tarjeta sin siquiera abrir el inspector.
- **Control real sobre procesos**:
  - **Pausar / Reanudar** (`SIGSTOP` / `SIGCONT` sobre el grupo de procesos en Linux).
  - **Cancelar** limpiamente.
  - **Relanzar** pidiéndole al asistente que vuelva a ejecutarlo.
- **Aviso automático al asistente**: cada vez que pausás, reanudás o cancelás un job desde la interfaz, el mod le informa automáticamente al agente para que actúe en consecuencia y no quede esperando a ciegas.
