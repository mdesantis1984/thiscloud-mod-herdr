# Thiscloud Shell para Herdr

> **Tu terminal, con la marca y los temas de Thiscloud.**

Mod de Herdr basado en Gentle Shell, con la marca de Thiscloud, seis presets de tema de Thiscloud Center y un selector dentro de la aplicación.

[Documentación](docs/README.md) · [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) · [Herdr](https://herdr.dev)

[![CI](https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mdesantis1984/thiscloud-mod-herdr/actions/workflows/ci.yml) `estado: v0.2.0` · `versión publicada: v0.2.0` · MIT · español

## Qué es

Thiscloud Shell para Herdr es un fork de la carpeta `herdr/` de Gentle Shell: conserva la base de mods, layout y atajos de teclado, y le suma la marca de Thiscloud, seis presets de tema de Thiscloud Center (con colores y tipografía) y un selector dentro de la aplicación para elegir el preset activo. Toda la interfaz y la documentación están en español rioplatense.

El proyecto está en desarrollo y todavía no se publicó: no hay versiones, instalador ni paquetes disponibles.

## Qué está disponible hoy

| Superficie | Estado real |
| --- | --- |
| Repositorio y gobierno | Plantillas de issues y de PR, política de PR, CI, LabSecurity y documentación base. |
| Layout `thiscloud-herdr` y barra lateral derecha (`42px`) | Barra fija de iconos con 8 secciones dedicadas (`Archivos`, `Cambios`, `To Do`, `Agentes`, `Estadísticas`, `Integraciones`, `MCP Servers`, `Sesiones`) y 3 accesos a modales (`Perfiles`, `Proveedores`, `Uso`). |
| Composer nativo de Herdr (`thiscloud-gentle-panel`) | Mascota 3D animada, dictado por voz (`F8`), menú de adjuntos (`Imagen`, `Audio`, `Video`) con transcripción local `faster-whisper` y ETA en vivo, permisos (`Normal`, `Auto`, `YOLO`, `SUPER YOLO`), selector de esfuerzo, límites del plan y modal de Uso. |
| Selector de modelos, Gestor de perfiles y Proveedores | Cambio de modelo en vivo (`thiscloud.set-model/v1`), edición lossless/renombrado de `profiles.json` (`0600`) con `apply_profile`, y gestión nativa de `Proveedores` (OAuth y Claves de API vía `ModelRuntime`). |
| Tema `rosefall-pink` y sincronización TUI | Tema oficial integrado y extensión `thiscloud-herdr-tui-sync.js` que oculta paneles duplicados del TUI sin perder el composer al colapsar el cajón. |
| Instalación local (`npm run install:herdr`) | Instalador multi-home (descubre automáticamente los homes de `~/.gentle-shell/config.json` y admite `--agent-dir` repetible) con `--dry-run`, `--status` y `--uninstall`, validado con `npm run check` y `herdr-app check`. |

## Cómo encaja

```mermaid
flowchart LR
  A[Aplicación Herdr] --> B[Mods thiscloud-*]
  B --> C[Feeds de Gentle Shell]
  D[Temas de Thiscloud] --> E[Selector dentro de la aplicación]
  E --> A
```

Los mods `thiscloud-*` leen los mismos feeds de datos que escribe la extensión de Pi de Gentle Shell; por eso las rutas de datos de Gentle Shell no se renombran.

## Recorrer el repositorio

| Ruta | Responsabilidad |
| --- | --- |
| `mods/` | Mods `thiscloud-*` de Herdr (en incorporación). |
| `layouts/` | Layout `thiscloud-shell` (en incorporación). |
| `themes/` | Temas de Herdr con los presets de Thiscloud (en incorporación). |
| `scripts/` | Política de PR y comprobación de enlaces de la documentación. |
| `docs/` | Documentación del repositorio y gobierno. |
| `.github/` | Issues, CI y gobierno del repositorio. |

La [guía de documentación](docs/README.md) indica qué páginas existen. Antes de contribuir, consultá [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md) y el [gobierno del repositorio](docs/governance.md).

## Agradecimientos

Thiscloud Shell para Herdr se construye sobre trabajo abierto que merece crédito explícito:

- [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell) es la base de este mod. Gracias a su creador, [Gentleman Programming](https://github.com/Gentleman-Programming) (Alan Buscaglia), por publicarlo como software abierto.
- [Herdr](https://herdr.dev) es la aplicación que este mod extiende.
- Pi, de Mario Zechner, es la base sobre la que se construye Gentle Shell; su licencia MIT original se conserva en [`LICENSE`](LICENSE).
- Node.js y GitHub Actions hacen posible la cadena verificable de desarrollo y entrega.

Las licencias y procedencias aplicables viven junto a cada paquete o recurso. Este agradecimiento no reemplaza sus textos legales.

## Licencia

Este proyecto se distribuye bajo la licencia MIT. Los derechos de autor son «Copyright (c) 2026 Thiscloud» y el aviso original «Copyright (c) 2025 Mario Zechner», que se conserva. Consultá el texto completo en [`LICENSE`](LICENSE) y la procedencia de lo redistribuido en [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Participar

Las contribuciones son bienvenidas cuando respetan la base de Gentle Shell, la accesibilidad y la evidencia ejecutable. Empezá por un [issue](https://github.com/mdesantis1984/thiscloud-mod-herdr/issues) y seguí el flujo de [`CONTRIBUTING.md`](CONTRIBUTING.md).
