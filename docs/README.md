# Documentación de Thiscloud Mod Herdr

[Inicio](../README.md) · [English](README.en.md)

Esta página organiza la documentación del repositorio por necesidad y lista únicamente páginas verificables que existen hoy.

## Elegir un recorrido

| Necesidad | Comenzar por | Alcance |
| --- | --- | --- |
| Conocer el proyecto, instalarlo y probarlo | [README principal](../README.md) ([English](../README.en.md)) | Instalación multi-home, Pi puro, voz offline y prueba rápida |
| Entender protocolos, feeds, voz y seguridad | [Arquitectura](architecture.md) ([English](architecture.en.md)) | Contratos `desktop-feed/v1`, `bridge-feed/v1`, cgroups y límites |
| Operar desde un agente IA | [Skill portable](../skill/thiscloud-mod-herdr/SKILL.md) | Procedimiento de instalación, validación y diagnóstico |
| Contribuir y revisar cambios | [Contribución](../CONTRIBUTING.md) y [gobierno](governance.md) | Gitflow, política de PR y criterios de revisión |
| Reportar una vulnerabilidad | [Política de seguridad](../SECURITY.md) | Reporte privado de vulnerabilidades |
| Normas de colaboración | [Código de conducta](../CODE_OF_CONDUCT.md) | Convivencia y canal de reporte |
| Procedencia y licencias | [Avisos de terceros](../THIRD_PARTY_NOTICES.md) y [Licencia MIT](../LICENSE) | Atribuciones de Gentle Shell, Lucide, PvRecorder, sherpa-onnx y faster-whisper |

## Contrato documental

- La documentación principal vive en español rioplatense con espejo en inglés (`README.en.md`, `docs/README.en.md`, `docs/architecture.en.md`); los identificadores de código y tests se mantienen en inglés.
- Cada afirmación técnica sobre el producto debe estar respaldada por código y verificación ejecutable.
- Todos los enlaces locales se validan automáticamente con `npm run docs:check`.
