import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyFlow, reviewBudget, sizeExceptionRationale, validatePolicy } from '../../tools/validate-pr-policy.mjs';

const evidence = 'La política y sus pruebas cambian juntas.';

function issueBody(impact = 'Requiere cambio de documentación', issueEvidence = evidence) {
  return `### Impacto en la entrega

${impact}

### Evidencia del impacto

${issueEvidence}`;
}

function request(overrides = {}) {
  return {
    additions: 20,
    author: 'contributor',
    baseRef: 'develop',
    body: `Closes #41

## Impacto en la entrega

- Documentación: actualizada
- API pública: sin cambios
- Migración: no requerida
- Compatibilidad: sin cambios
- Notas de versión: no requeridas
- Evidencia: ${evidence}`,
    deletions: 5,
    headRef: 'fix/review-budget-exceptions',
    ...overrides,
  };
}

function validate(overrides = {}) {
  return validatePolicy({
    pullRequest: request(),
    labels: ['status:approved', 'type:bug'],
    linkedIssueApproved: true,
    linkedIssueBody: issueBody(),
    ...overrides,
  });
}

test('acepta una unidad de trabajo ordinaria, aprobada y dentro del presupuesto', () => {
  const result = validate();
  assert.equal(result.changedLines, 25);
  assert.equal(result.exception, false);
  assert.equal(result.typeLabel, 'type:bug');
  assert.equal(result.reference, 'issue #41');
});

test('acepta un PR hijo exactamente en el presupuesto de revisión', () => {
  const result = validate({ pullRequest: request({ additions: reviewBudget, deletions: 0 }), labels: ['type:feature'] });
  assert.equal(result.changedLines, reviewBudget);
  assert.equal(result.exception, false);
});

test('rechaza una rama con nombre inválido', () => {
  assert.throws(
    () => validate({ pullRequest: request({ headRef: 'Mi-Rama' }) }),
    /Flujo de ramas inválido: Mi-Rama -> develop/,
  );
  assert.throws(
    () => validate({ pullRequest: request({ headRef: 'feature/algo' }) }),
    /Flujo de ramas inválido/,
  );
  assert.throws(() => classifyFlow({ author: 'x', baseRef: 'main', headRef: 'docs/algo' }), /Flujo de ramas inválido/);
});

test('exige exactamente una etiqueta type:*', () => {
  assert.throws(() => validate({ labels: ['status:approved'] }), /exactamente una etiqueta type:\*, pero hay 0/);
  assert.throws(() => validate({ labels: ['type:bug', 'type:docs'] }), /exactamente una etiqueta type:\*, pero hay 2/);
});

test('exige una referencia a un issue', () => {
  assert.throws(
    () => validate({ pullRequest: request({ body: request().body.replace('Closes #41', 'Sin referencia') }) }),
    /Closes, Fixes o Resolves seguido de un número de issue/,
  );
});

test('rechaza un issue vinculado sin status:approved', () => {
  assert.throws(() => validate({ linkedIssueApproved: false }), /issue vinculado #41 no tiene status:approved/);
});

test('exige impacto en la entrega estructurado en los cambios humanos', () => {
  assert.throws(
    () => validate({ pullRequest: request({ body: 'Closes #42' }) }),
    /exactamente una sección Impacto en la entrega/,
  );
});

test('rechaza opciones de impacto sin elegir y evidencia de relleno', () => {
  assert.throws(
    () => validate({ pullRequest: request({ body: request().body.replace('Documentación: actualizada', 'Documentación: actualizada o no requerida') }) }),
    /clasificar Documentación/,
  );
  assert.throws(
    () => validate({ pullRequest: request({ body: request().body.replace(evidence, 'N/A') }) }),
    /Evidencia concreta/,
  );
});

test('rechaza campos y secciones de impacto duplicados en el PR', () => {
  assert.throws(
    () => validate({ pullRequest: request({ body: request().body.replace('- Evidencia:', '- Documentación: no requerida\n- Evidencia:') }) }),
    /exactamente una clasificación de Documentación/,
  );
  assert.throws(
    () => validate({ pullRequest: request({ body: `${request().body}\n\n## Impacto en la entrega\n\n${request().body}` }) }),
    /exactamente una sección Impacto en la entrega/,
  );
});

test('rechaza un impacto contradictorio en el issue y la discrepancia entre issue y PR', () => {
  assert.throws(
    () => validate({ linkedIssueBody: issueBody('Requiere cambio de documentación\nSin impacto para las personas usuarias') }),
    /no puede combinar «Sin impacto para las personas usuarias»/,
  );
  assert.throws(
    () => validate({ linkedIssueBody: issueBody('Sin impacto para las personas usuarias') }),
    /Documentación no coincide con el issue vinculado #41/,
  );
});

test('exige las opciones exactas del formulario de issue', () => {
  assert.throws(
    () => validate({ linkedIssueBody: issueBody('Requiere cambio de documentaciónes') }),
    /Impacto en la entrega inválido/,
  );
  assert.throws(
    () => validate({ linkedIssueBody: issueBody('Requiere cambio de documentación', '_No response_') }),
    /Evidencia del impacto concreta/,
  );
});

test('acepta varias opciones de impacto del issue separadas por comas', () => {
  const body = request().body
    .replace('API pública: sin cambios', 'API pública: cambió')
    .replace('Migración: no requerida', 'Migración: requerida');
  const result = validate({
    pullRequest: request({ body }),
    linkedIssueBody: issueBody('Requiere cambio de documentación, Cambia la API pública, Requiere migración'),
  });
  assert.equal(result.impact['API pública'], 'cambió');
  assert.equal(result.impact['Migración'], 'requerida');
});

test('rechaza un PR sobre el presupuesto sin excepción', () => {
  assert.throws(
    () => validate({ pullRequest: request({ additions: reviewBudget + 1, deletions: 0 }), labels: ['type:bug'] }),
    /el presupuesto de revisión es 1000/,
  );
});

test('exige una justificación concreta para la etiqueta de excepción', () => {
  assert.throws(
    () => validate({
      pullRequest: request({ additions: reviewBudget + 1, deletions: 0, body: `${request().body}\n\n## Justificación de la excepción de tamaño\n\n_No aplica._` }),
      labels: ['size:exception', 'type:bug'],
      exceptionPermission: 'admin',
    }),
    /no tiene Justificación de la excepción de tamaño/,
  );
});

test('exige autoridad de administración para una excepción', () => {
  assert.throws(
    () => validate({
      pullRequest: request({ additions: reviewBudget + 1, deletions: 0, body: `${request().body}\n\n## Justificación de la excepción de tamaño\n\nEl archivo generado es indivisible.` }),
      labels: ['size:exception', 'type:bug'],
      exceptionPermission: 'write',
    }),
    /persona administradora del repositorio/,
  );
});

test('acepta una excepción documentada y aplicada por administración', () => {
  const result = validate({
    pullRequest: request({ additions: reviewBudget + 1, deletions: 0, body: `${request().body}\n\n## Justificación de la excepción de tamaño\n\nEl archivo generado es indivisible.` }),
    labels: ['size:exception', 'type:bug'],
    exceptionPermission: 'admin',
  });
  assert.equal(result.exception, true);
});

test('mantiene las promociones exentas del presupuesto de revisión', () => {
  const result = validate({
    pullRequest: request({ additions: reviewBudget + 500, deletions: 0, baseRef: 'main', headRef: 'develop' }),
    labels: ['type:chore'],
  });
  assert.equal(result.promotion, true);
  assert.equal(result.exception, false);
});

test('extrae solo una sección de justificación completada', () => {
  assert.equal(
    sizeExceptionRationale('## Justificación de la excepción de tamaño\n\nLa salida generada no se puede dividir.\n\n## Verificación\nOK'),
    'La salida generada no se puede dividir.',
  );
  assert.equal(sizeExceptionRationale('## Justificación de la excepción de tamaño\n\n_No response_'), '');
  assert.equal(sizeExceptionRationale('## Justificación de la excepción de tamaño\n\n_No aplica._'), '');
});

test('mantiene los cuerpos generados por Dependabot exentos de los metadatos de entrega', () => {
  const result = validatePolicy({
    pullRequest: request({ author: 'dependabot[bot]', body: 'Actualización de dependencia generada.', headRef: 'dependabot/github_actions/develop/example-1.0.0' }),
    labels: ['type:chore'],
  });
  assert.equal(result.automation, true);
  assert.equal(result.impact, undefined);
});
