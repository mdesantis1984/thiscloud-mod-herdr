# Automatización

| Workflow | Disparador | Contrato |
| --- | --- | --- |
| `ci.yml` | Pull requests | Prueba la política de PR y las comprobaciones de documentación, verifica los enlaces locales de Markdown y comprueba los espacios en blanco del parche en `ubuntu-latest` |
| `ci-push.yml` | Pushes a `main` y `develop` | Ejecuta las mismas verificaciones que `ci.yml` en `ubuntu-latest` |
| `pr-policy.yml` | Cambios en los metadatos del pull request | Exige el nombre de la rama, un issue aprobado vinculado, una única etiqueta `type:*` y el presupuesto de 1000 líneas en `ubuntu-latest` |
| `macos-prerelease-verify.yml` | Manual (`workflow_dispatch`) y pull requests que tocan instalador/actualizador | Compila `darwin-arm64`, corre `go test`, `npm run check` y la matriz multi-escenario (`tools/verify-updater-matrix.mjs`) en `macos-15` (Apple Silicon) |

Las acciones externas están fijadas por SHA de commit. Dependabot actualiza esas fijaciones mediante pull requests revisables. Los workflows usan permisos de solo lectura salvo que un trabajo necesite explícitamente permisos de publicación.

Todavía no hay un workflow de publicación: el despliegue de este repositorio se define en una unidad de trabajo posterior.

La protección del repositorio exige las comprobaciones de CI y de política tanto en `main` como en `develop`. Los PR de promoción de `develop` a `main` pueden superar las 1000 líneas agregadas solo porque cada unidad de trabajo incluida ya se revisó bajo ese límite.

Los workflows de pull request corren en ejecutores hospedados por GitHub. Ningún workflow de este repositorio usa un ejecutor propio.
