# Documentación de Thiscloud Mod Herdr

[Inicio](../README.md) · [English](README.en.md)

Esta página organiza toda la documentación del proyecto para que encuentres lo que necesitás en segundos, tanto si recién empezás con asistentes de IA como si querés contribuir al código.

## Elegí tu recorrido

| Necesidad | Empezá por | Qué vas a encontrar |
| --- | --- | --- |
| Nunca usé esto y quiero arrancarlo fácil | [Guía para empezar desde cero](getting-started.md) ([English](getting-started.en.md)) | Explicación sin jerga, instalación en 1 paso y recorrido de 3 minutos |
| Instalarlo rápido o con mi agente de IA | [README principal](../README.md) ([English](../README.en.md)) | Instalador binario multiplataforma, capturas reales y prompt copiar-y-pegar |
| Operar instalación y diagnóstico desde un agente | [Skill portable](../skill/thiscloud-mod-herdr/SKILL.md) | Procedimiento automático, verificación `SHA-256` y solución de problemas |
| Entender la arquitectura limpia y cómo crecer | [Arquitectura](architecture.md) ([English](architecture.en.md)) | Estructura modular, vertical slices, contratos IPC y diagramas Mermaid |
| Contribuir, abrir PRs o revisar cambios | [Contribución](../CONTRIBUTING.md) y [Gobierno](governance.md) | Gitflow, política de PR, TDD y guardas arquitectónicas |
| Reportar vulnerabilidades o ver licencias | [Seguridad](../SECURITY.md), [Avisos de terceros](../THIRD_PARTY_NOTICES.md) y [MIT](../LICENSE) | Canal privado de seguridad y créditos de proyectos usados |

## Guía módulo por módulo

Cada pantalla de la aplicación tiene su propia guía clara y corta:

| Módulo | Guía | Para qué sirve |
| --- | --- | --- |
| **Espacio de trabajo y Sidebar** | [workspace-and-sidebar.md](modules/workspace-and-sidebar.md) | Proyectos activos/inactivos, buscador, menú `+` multi-home y menús contextuales |
| **Composer y Voz offline (`F8`)** | [composer-and-voice.md](modules/composer-and-voice.md) | Cuadro de mensajes, adjuntos, dictado sin internet, diccionario de reemplazos y transcripción |
| **Agentes y Jobs en vivo** | [agents-and-jobs.md](modules/agents-and-jobs.md) | Subagentes paralelos, actividad de herramientas, procesos largos en vivo, pausa/reanudación y cancelación |
| **Archivos y Cambios Git** | [files-and-changes.md](modules/files-and-changes.md) | Explorador de archivos, menú contextual completo, visor flotante y revisión de diffs |
| **MCP, Integraciones y Proveedores** | [mcp-and-integrations.md](modules/mcp-and-integrations.md) | Servidores MCP por sesión/global, reconexión sin caché, íconos oficiales y login directo de puentes |
| **Configuración, Temas y Actualizaciones** | [settings-models-and-updates.md](modules/settings-models-and-updates.md) | 9 temas en vivo, tipografía y Mesa de lectura, perfiles, modelos, actualizaciones y Changelog |

## Contrato documental

- La documentación principal está en español claro con espejo en inglés (`README.en.md`, `docs/README.en.md`, `docs/getting-started.en.md`, `docs/architecture.en.md`); los identificadores de código y tests se mantienen en inglés.
- Todas las capturas se generan en vivo en un sandbox aislado (`Xvfb`) sin exponer datos personales ni proyectos privados.
- Todos los enlaces locales se validan automáticamente con `npm run docs:check`.
