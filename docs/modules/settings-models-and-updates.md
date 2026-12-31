# Configuración, Temas, Tipografía y Actualizaciones

[Documentación](../README.md) · [Guía inicial](../getting-started.md) · [Inicio](../../README.md)

Desde el ícono de engranaje (`⚙`) en la esquina inferior derecha accedés a toda la personalización visual y mantenimiento de tu entorno, con cambios aplicados en vivo.

<table>
  <tr>
    <td width="50%">
      <img src="../assets/screenshots/live-themes-settings.png" width="100%" alt="Configuración de Temas y colores con 9 presets en vivo">
      <br><strong>9 temas en vivo estilo Gentle GPUI</strong>
    </td>
    <td width="50%">
      <img src="../assets/screenshots/typography-reading-desk.png" width="100%" alt="Configuración de Tipografía y ventanas con Mesa de lectura">
      <br><strong>Tipografía en vivo y Mesa de lectura</strong>
    </td>
  </tr>
</table>

## Qué encontrás en Configuración

### 1. General → Gentle Shell
- Muestra las carpetas activas, el lanzador, el repositorio abierto, el modo de revisión y la salud real del entorno (**`Operativo`** en verde, reconociendo automáticamente configuraciones válidas con o sin `models.json`).
- **Pantalla limpia de sesión**: activada por defecto para ocultar banners largos al iniciar la terminal y limpiar la pantalla al hacer `/new` o `/quit`.

### 2. Apariencia → Temas y colores
- **9 presets en vivo**: `Rosefall Pink`, `Gentleman-Cute`, `Gentleman-Sexy`, `Gentle`, `Gentle Light`, `Studio`, `Studio Light`, `Clay` y `Clay Light`.
- Se aplican al instante sin consumir GPU ni RAM extra, con filtros (`Todos`, `Oscuros`, `Claros`), buscador, **editor de color de acento** e **`Importar` / `Exportar JSON`**.

### 3. Apariencia → Dictado y onda de voz
- **Motor de voz y transcripción local**: elegí en vivo el motor para dictado `F8` (**Automático** con **Telegram TinyASR INT4** primero, **TinyASR INT4**, **Parakeet CPU** o **Whisper**), el motor para adjuntos de audio/video `📎` (**Automático**, **TinyASR INT4** o **faster-whisper**) y el idioma (`es`, `en`, `pt`, `it` o `auto`).
- **Diccionario nativo de reemplazos** con alta/baja, botón `Cargar sugerencias dev/IA` (66 reglas técnicas curadas) y **Probador en vivo** (en TinyASR además alimenta el *context biasing* BPE nativo).
- Selector de las **3 animaciones de onda** al dictar con `F8`.

### 4. Apariencia → Tipografía y ventanas
- Controles en vivo de tamaño de interfaz (`10–20 px`), tamaño de terminal/código (`10–28 px`), zoom global y selector de fuentes instaladas en tu sistema con **Mesa de lectura** interactiva.

### 5. Modelos, Perfiles e Integraciones
- **Modo de revisión** y **Perfiles** de trabajo para alternar configuraciones sin editar archivos.
- **Instalación y módulos**: perfiles `Gentle Stack` o `Pi standalone`, setup guiado de voz offline y conexión oficial con `GitHub CLI` (pasa de 60 a 5.000 consultas/hora con caché ETag `304`).

### 6. Actualizaciones y Novedades (`Changelog`)
- **Gentle Shell y Engram** y **Herdr y Thiscloud Mod**: detectan actualizaciones disponibles (incluyendo paquetes de extensiones Pi multi-home), muestran progreso paso a paso en vivo y consola streaming.
- **Cierre persistente de carteles**: cuando cerrás (`✕`) el aviso de una actualización completada, **no vuelve a aparecer** en ninguna sesión presente ni futura.
- **Novedades y changelog**: historial completo por versión y herramienta, con botón **`Último log`** por si querés consultar el detalle técnico de la última instalación cuando lo necesites.
