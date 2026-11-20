# Contribuir

[Documentación](docs/README.md)

Los cambios en Thiscloud Shell para Herdr siguen un proceso basado en issues y revisiones. Empezá por el issue aprobado y por la documentación correspondiente. Esta guía describe el proceso del repositorio, no una auditoría actual de la protección de ramas en GitHub. Toda la documentación, los issues y los commits se escriben en español rioplatense; los identificadores de código quedan en inglés.

## Proceso

1. Proponé o elegí un issue con un resultado observable, alcance, evidencia de aceptación e [impacto en la entrega](.github/ISSUE_TEMPLATE/documentation.yml). Esperá a que la persona autorizada aplique `status:approved` antes de implementar.
2. Creá una rama desde `develop` con el formato `tipo/descripcion` (por ejemplo, `docs/guia-de-contribucion`). Implementá una unidad de trabajo coherente, con las pruebas y la documentación que correspondan.
3. Ejecutá las verificaciones pertinentes y `git diff --check`; registrá los resultados reales, las limitaciones, los riesgos y el alcance de la reversión. Hacé un commit con el formato Conventional Commits.
4. Abrí un PR hacia `develop` con la [plantilla de PR](.github/PULL_REQUEST_TEMPLATE.md). Incluí `Closes #<número-del-issue-aprobado>`, seleccioná un tipo de cambio, aplicá exactamente una etiqueta `type:*` que corresponda y completá el contexto de la cadena, la verificación y el impacto en la entrega con evidencia concreta. Las cinco clasificaciones de impacto deben coincidir con las opciones del issue vinculado, no solo con lo que espera quien crea el PR.
5. Conseguí las comprobaciones para la base actual y la revisión explícita de la persona responsable antes de fusionar; aprobar una comprobación no equivale a aceptar el cambio. No presentes un cambio que solo afecta al repositorio como una publicación.

Para los PR de unidades de trabajo ordinarias, el [validador](scripts/validate-pr-policy.mjs) suma las líneas agregadas y eliminadas y rechaza más de **1000** líneas modificadas, salvo que una persona administradora del repositorio aplique `size:exception` y el PR incluya una justificación concreta en «Justificación de la excepción de tamaño». Los cortes más chicos (alrededor de 400 líneas) pueden facilitar la revisión, pero son una recomendación opcional, no una regla automatizada. Separá los resultados revisables de forma independiente en PR ordenados; no agrupes trabajo ajeno para completar el presupuesto.

## Modelo de ramas

- La [política de PR](scripts/validate-pr-policy.mjs) acepta ramas de trabajo tipadas hacia `develop`, `develop` hacia `main` para promoción y `fix/descripcion` hacia `main` para correcciones urgentes.
- El proceso documentado revisa las unidades en `develop` antes de promoverlas a `main`. Los PR de promoción pueden agrupar unidades ya revisadas y están exentos del límite de 1000 líneas; no incorpores implementaciones nuevas ahí. Reincorporá a `develop` las correcciones urgentes después de la publicación.
- [CODEOWNERS](.github/CODEOWNERS) identifica a quienes revisan; no acredita los permisos, los métodos de fusión ni las protecciones actuales de GitHub. Respetá los controles vigentes del repositorio y conseguí la autorización de la persona responsable para fusionar.

## Verificación

Desde la raíz del repositorio, ejecutá las comprobaciones que correspondan al área modificada. Los [scripts del paquete](package.json) actuales ofrecen:

```bash
npm run check
git diff --check
```

`npm run check` ejecuta las pruebas de la política de PR y de la comprobación de documentación, y después `docs:check`. Para correr solo la comprobación de enlaces:

```bash
npm run docs:check
```

`docs:check` prueba enlaces locales sin conexión y comprueba las rutas relativas y los fragmentos de encabezados Markdown en los archivos rastreados por Git y en los archivos Markdown nuevos no ignorados. Omite el código entre delimitadores y los destinos remotos sin consultarlos. Para una prueba aislada, usá:

```bash
node scripts/check-docs.mjs --root <directorio-temporal> --file <ruta-markdown-relativa>
```

Repetí `--file` para páginas adicionales. Los enlaces rotos terminan con código 1 y muestran `origen:línea -> destino: motivo`; una raíz inválida termina con código 2. Es una comprobación acotada de enlaces locales, no un analizador completo de CommonMark/HTML. **No** verifica URL remotas, privacidad de Git, versiones ni afirmaciones factuales; revisá esas afirmaciones manualmente. Registrá las comprobaciones ejecutadas y las omitidas, y sus límites. No agregues artefactos generados ni secretos.

## Commits

Usá `tipo(alcance): resultado`, por ejemplo `docs(mantenimiento): aclarar los pasos de contribución`. Los tipos de Conventional Commits (`feat`, `fix`, `docs`, `chore`, etcétera) quedan como están; el resto del mensaje va en español. Incluí las pruebas y la documentación en la misma unidad de trabajo e identificá los archivos o el comportamiento que se pueden revertir sin deshacer trabajo ajeno.

## Lista de revisión

- [ ] El PR vincula un issue aprobado; el impacto en la entrega coincide con sus opciones y cita evidencia concreta.
- [ ] El PR tiene exactamente una etiqueta `type:*`, una rama y un destino válidos, y un Conventional Commit.
- [ ] El PR cumple el límite de 1000 líneas o documenta una excepción aprobada por una persona administradora.
- [ ] Constan las verificaciones reales, las limitaciones, los riesgos y el alcance de la reversión; se repiten las comprobaciones si cambia la base.
- [ ] No hay secretos, artefactos generados ni código de producto ajeno; la aceptación de la persona responsable sigue pendiente hasta que se otorgue de forma explícita.
