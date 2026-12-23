# Espacio de trabajo, Sidebar y Pestañas

[Documentación](../README.md) · [Guía inicial](../getting-started.md) · [Inicio](../../README.md)

Este módulo organiza todos tus proyectos y sesiones abiertas para que puedas saltar de uno a otro sin perder el foco.

![Vista principal del espacio de trabajo](../assets/screenshots/workspace-overview.png)

## Qué incluye y cómo se usa

### 1. Barra lateral izquierda (`thiscloud-sidebar`)
- **Proyectos activos arriba**: cada proyecto con una sesión de IA abierta aparece automáticamente arriba, en orden alfabético y agrupando sus *worktrees* (ramas en carpetas vinculadas) junto al proyecto principal.
- **Proyectos inactivos plegables**: tocá el ícono del ojo junto a `+` (o el título `Inactivos`) para ocultarlos cuando solo querés ver en qué estás trabajando ahora.
- **Buscador rápido (`Buscar space...`)**: escribí el nombre del proyecto, rama o carpeta y apretá `Enter` para abrirlo al instante (busca también en inactivos aunque estén ocultos).
- **Menús con clic derecho**:
  - Sobre un **proyecto (`Space`)**: abrir una nueva sesión en 1 clic, elegir qué asistente lanzar, duplicar pestaña, abrir terminal común, renombrar, cambiar color o cerrar.
  - Sobre un **agente abierto**: iniciar sesión limpia (`/new` o `/clear`), duplicar conservando el mismo entorno, interrumpir si está trabajando, fijar arriba o cerrar.

### 2. Pestañas y menú `+` multi-home (`thiscloud-tabs`)
- Detecta automáticamente todos los entornos de **Gentle Shell** (por ejemplo *personal* y *work*) y **Pi puro** instalados en tu equipo, sin editar archivos a mano.
- Apretando **`+`** podés elegir con un clic (o teclas `1..9`) con qué entorno abrir la nueva pestaña, o agregar carpetas personalizadas con el botón **`+ Home`**.

### 3. Barra derecha de secciones (Activity Rail)
- 8 secciones en un clic: **Archivos**, **Cambios**, **Tareas**, **Agentes y Jobs**, **Estadísticas**, **Integraciones**, **MCP Servers** y **Sesiones**.
- Abajo incluye control de **zoom en vivo (`- 100% +`)**, indicador de **actualizaciones** y accesos directos a **Perfiles**, **Proveedores**, **Uso** y **Configuración**.
