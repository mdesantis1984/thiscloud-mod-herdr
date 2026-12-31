# Guía rápida para empezar desde cero

[Inicio](../README.md) · [Documentación](README.md) · [English](getting-started.en.md)

Esta guía está escrita en **lenguaje simple**, pensada para cualquier persona que recién arranca a usar un asistente de inteligencia artificial en su computadora y no quiere pelearse con configuraciones técnicas.

## ¿Qué es Thiscloud Mod Herdr?

Imaginá que trabajás con un asistente de IA (como **Gentle Shell** o **Pi**) que lee tus carpetas, edita archivos y ejecuta comandos por vos. Normalmente esos asistentes viven en una pantalla negra de texto (una terminal), donde es difícil ver tus archivos, seguir tareas largas o adjuntar fotos y audios.

**Thiscloud Mod Herdr** convierte esa pantalla en un **escritorio visual completo** dentro de [Herdr](https://herdr.dev):

- A la **izquierda**, tenés tus proyectos organizados (activos arriba, inactivos plegables).
- En el **centro**, ves la conversación con tu asistente y abajo un **cuadro de mensajes moderno** donde podés escribir, adjuntar imágenes/audio/video o **hablar por micrófono con `F8`** (sin pagar servicios en la nube).
- A la **derecha**, tenés una barra de íconos para ver en un clic tus **Archivos**, **Cambios**, **Tareas**, **Agentes y procesos en vivo**, **Integraciones**, **MCP Servers** y **Configuración**.

---

## Paso 1: Elegí cómo instalarlo

### Opción A — Instalador automático (la más simple, recomendada)

Descargá el archivo de tu sistema operativo desde [Releases de GitHub](https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/latest):

| Sistema operativo | Archivo a descargar |
| --- | --- |
| **Windows (64 bits)** | `thiscloud-mod-herdr-installer-windows-amd64.exe` |
| **Linux (x64)** | `thiscloud-mod-herdr-installer-linux-amd64` |
| **Linux (ARM64)** | `thiscloud-mod-herdr-installer-linux-arm64` |
| **macOS (Apple Silicon)** | `thiscloud-mod-herdr-installer-darwin-arm64` |

Qué hace el instalador solo al ejecutarlo:
1. Detecta si ya tenés **Herdr** instalado.
2. Si no lo tenés o está desactualizado, lo instala o actualiza desde los servidores oficiales de `herdr.dev`.
3. Instala **Thiscloud Mod Herdr** completo (interfaz, 9 temas y extensiones) y lo deja activado por defecto.

En **Linux o macOS**:
```bash
chmod +x ./thiscloud-mod-herdr-installer-*
./thiscloud-mod-herdr-installer-*
```

En **Windows (PowerShell)**:
```powershell
.\thiscloud-mod-herdr-installer-windows-amd64.exe
```

### Opción B — Pedile a tu agente de IA que lo instale por vos

Si ya usás **Antigravity, Claude Code, Codex, Gentle Shell o Cursor**, simplemente copiá y pegá el prompt del recuadro **"Instalalo con tu agente de IA"** del [README principal](../README.md#instalalo-con-tu-agente-de-ia-copiar-y-pegar). El agente hace todo el proceso y verifica que no haya errores.

---

## Paso 2: Tu primer recorrido de 3 minutos

1. **Abrí Herdr**: vas a ver el escritorio de **Thiscloud** ya activado.
2. **Elegí una carpeta de proyecto**: en la barra izquierda, tocá **`+`** junto a `Spaces`, seleccioná la carpeta donde querés trabajar y elegí tu asistente (por ejemplo **Gentle Shell** o **Pi**).
3. **Escribí o dictá tu primer pedido**:
   - Usá el cuadro de texto de abajo para escribir normalmente (usá `Shift+Enter` para saltos de línea y `Enter` para enviar).
   - Si preferís hablar en vez de escribir, apretá **`F8`** (o el botón del micrófono) para dictar en tu propia PC sin internet con el nuevo motor **Telegram TinyASR INT4** (`~90 MiB` RAM, `0 MB` VRAM).
   - Si querés mostrarle una captura, un audio o un video al asistente, tocá el ícono del clip (`📎`); los audios y videos se transcriben localmente en tu CPU.
4. **Explorá la barra derecha (Activity Rail)**:
   - **Archivos**: navegá, buscá o abrí archivos con clic derecho.
   - **Cambios**: mirá exactamente qué modificó la IA antes de aprobarlo.
   - **Agentes y Jobs**: seguí en tiempo real qué subagentes o comandos largos están corriendo (e incluso pausarlos o cancelarlos).
   - **Configuración (`⚙`)**: cambiá entre **9 temas visuales**, ajustá el tamaño de letra o buscá actualizaciones con un clic.

---

## Paso 3: Comprobar que todo quedó sano

Si alguna vez querés verificar que la instalación está perfecta, abrí una terminal y corré:

```bash
herdr-app status
```

Si ves `"layout": "thiscloud-herdr"` y `"errors": []`, está todo funcionando al 100 %.

## Siguiente paso

Conocé en detalle cada módulo de la pantalla en el [índice de módulos](README.md#guía-módulo-por-módulo).
