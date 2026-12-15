# Política de seguridad

[Inicio](README.md) · [Documentación](docs/README.md)

Los reportes de seguridad de Thiscloud Mod Herdr deben usar los informes privados de vulnerabilidades de GitHub. No publiques vulnerabilidades, credenciales, datos personales ni ejemplos funcionales de explotación en issues ni en pull requests públicos.

## Versiones con soporte

| Rama / versión | Con soporte |
| --- | --- |
| `0.5.x` (`develop` / próximo release `main`) | Sí |
| `< 0.5.0` | No |

## Cómo reportar una vulnerabilidad

Abrí la pestaña `Security` del repositorio y seleccioná `Report a vulnerability`. Incluí la versión o revisión afectada, el impacto, una reproducción mínima y un medio de contacto seguro. Si los informes privados no están disponibles, no publiques los detalles en issues ni en pull requests públicos.

## Invariantes de seguridad del proyecto

- Ningún archivo del repositorio contiene tokens, credenciales ni rutas personales hardcodeadas.
- Los feeds locales de sesión, historial y estados se escriben con permisos `0600` y reemplazo atómico.
- Los bridges externos opcionales (como `agy`) usan exclusivamente su CLI oficial y nunca escriben ni leen secretos en `auth.json`.
- Cada cambio hacia `develop` o `main` pasa por el gate de seguridad automatizado (SAST, detección de secretos, SCA y SBOM).

## Tratamiento

La persona responsable del mantenimiento confirmará la recepción del reporte, validará su impacto, coordinará la solución y publicará un aviso de seguridad cuando corresponda. Los secretos comprometidos se revocan y se eliminan del historial; borrar únicamente el código fuente no se considera una solución.
