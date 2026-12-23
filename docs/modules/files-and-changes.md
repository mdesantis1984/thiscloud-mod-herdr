# Archivos, Visor flotante y Cambios Git

[Documentación](../README.md) · [Guía inicial](../getting-started.md) · [Inicio](../../README.md)

Revisá la estructura de tu proyecto y controlá cada línea que modifica la IA sin salir del escritorio.

![Card de Cambios Git en el panel derecho](../assets/screenshots/files-and-changes.png)

## 1. Explorador de Archivos (`Files`)

- **Navegación y búsqueda instantánea**: buscá archivos por nombre desde `Buscar archivos` y distinguí tipos al instante con íconos por lenguaje y marcas de estado Git.
- **Crear archivos y carpetas**: botones rápidos en el encabezado para crear archivos o carpetas nuevas dentro del proyecto.
- **Menú contextual completo (clic derecho)**: abrir en visor flotante, abrir con la app del sistema, copiar ruta relativa o absoluta, mostrar en el explorador del sistema, renombrar, duplicar, cortar, copiar, pegar y mover a la papelera. El menú calcula automáticamente el alto de tu ventana y se invierte hacia arriba o habilita scroll para que **ninguna opción quede recortada**.
- **Visor flotante (`File Viewer`)**: previsualiza código con resaltado, Markdown, HTML, SVG e imágenes en una ventana arrastrable y redimensionable.

## 2. Cambios Git (`Changes`) y Diff Inspector

- **Árbol de cambios en vivo**: lista todos los archivos modificados (`M`), agregados (`A`), borrados (`D`) o sin seguimiento (`?`) con conteo de líneas (`+N / -M`).
- **Diff Inspector flotante**: tocá cualquier archivo (o `Ver diffs ↗`) para revisar el cambio línea por línea con color verde/rojo, copiar la ruta o copiar el diff completo antes de aceptar o commitear.
- **Pie de estado Git**: la barra inferior del panel muestra siempre la rama activa y el total de archivos modificados (`±N`).

## 3. Tareas (`Todos`) y Sesiones (`Sessions`)

- **Tareas**: refleja en tiempo real la lista de pasos o el plan activo de tu sesión, con barra de progreso y estado por tarea.
- **Sesiones**: permite explorar el historial de conversaciones del proyecto y retomar una sesión anterior con un clic.
