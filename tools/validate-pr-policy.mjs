import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const exec = promisify(execFile);
const branchPattern = /^(feat|fix|chore|docs|style|refactor|perf|test|build|ci|revert)\/[a-z0-9._-]+$/;
const exceptionLabel = 'size:exception';
export const reviewBudget = 1000;

function fail(message) {
  throw new Error(message);
}

export function classifyFlow({ author, baseRef, headRef }) {
  if (author === 'dependabot[bot]' && baseRef === 'develop' && headRef.startsWith('dependabot/')) {
    return { automation: true, promotion: false };
  }
  if (baseRef === 'main' && headRef === 'develop') {
    return { automation: false, promotion: true };
  }
  if (baseRef === 'main' && /^fix\/[a-z0-9._-]+$/.test(headRef)) {
    return { automation: false, promotion: false };
  }
  if (baseRef === 'develop' && branchPattern.test(headRef)) {
    return { automation: false, promotion: false };
  }
  fail(`Flujo de ramas inválido: ${headRef} -> ${baseRef}`);
}

export function issueReference(body) {
  return body.match(/(?:closes|fixes|resolves)\s+#(\d+)/i)?.[1];
}

export function sizeExceptionRationale(body) {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{1,6}\s+justificación de la excepción de tamaño\s*$/i.test(line));
  if (start < 0) return '';

  const rationale = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s+/.test(line)) break;
    rationale.push(line);
  }
  const value = rationale.join('\n').trim();
  const normalized = value.replace(/^_+|_+$/g, '').trim();
  return /^(?:no aplica|no response)\.?$/i.test(normalized) ? '' : value;
}

const impactOptions = new Map([
  ['Documentación', ['actualizada', 'no requerida']],
  ['API pública', ['cambió', 'sin cambios']],
  ['Migración', ['requerida', 'no requerida']],
  ['Compatibilidad', ['cambió', 'sin cambios']],
  ['Notas de versión', ['requeridas', 'no requeridas']],
]);
const noImpactOption = 'Sin impacto para las personas usuarias';
const issueImpactOptions = new Map([
  ['Requiere cambio de documentación', ['Documentación', 'actualizada']],
  ['Cambia la API pública', ['API pública', 'cambió']],
  ['Requiere migración', ['Migración', 'requerida']],
  ['Cambia la compatibilidad', ['Compatibilidad', 'cambió']],
  ['Requiere nota de versión', ['Notas de versión', 'requeridas']],
]);

function sectionLines(body, heading) {
  const lines = body.split(/\r?\n/);
  const pattern = new RegExp(`^#{1,6}\\s+${heading}\\s*$`, 'i');
  const starts = lines.flatMap((line, index) => pattern.test(line) ? [index] : []);
  if (starts.length !== 1) fail(`El cuerpo del PR debe contener exactamente una sección ${heading}.`);
  const section = [];
  for (const line of lines.slice(starts[0] + 1)) {
    if (/^#{1,6}\s+/.test(line)) break;
    section.push(line);
  }
  return section;
}

export function deliveryImpact(body) {
  const section = sectionLines(body, 'Impacto en la entrega');
  const impact = {};
  for (const [field, allowed] of impactOptions) {
    const matches = section.filter((line) => new RegExp(`^- ${field}:`, 'i').test(line));
    if (matches.length !== 1) fail(`Impacto en la entrega debe contener exactamente una clasificación de ${field}.`);
    const value = matches[0].replace(new RegExp(`^- ${field}:`, 'i'), '').replaceAll('`', '').trim().toLowerCase();
    if (!allowed.includes(value)) fail(`Impacto en la entrega debe clasificar ${field}: ${allowed.join(' o ')}.`);
    impact[field] = value;
  }
  const evidenceLines = section.filter((line) => /^- Evidencia:/i.test(line));
  if (evidenceLines.length !== 1) fail('Impacto en la entrega debe contener exactamente una entrada de Evidencia.');
  const evidence = evidenceLines[0].replace(/^- Evidencia:/i, '').trim();
  if (!evidence || /^(?:n\/?a|ninguna?|no aplica)\.?$/i.test(evidence)) {
    fail('Impacto en la entrega debe incluir Evidencia concreta.');
  }
  return { ...impact, Evidencia: evidence };
}

export function issueDeliveryImpact(body) {
  const submitted = sectionLines(body, 'Impacto en la entrega')
    .flatMap((line) => line.split(','))
    .map((value) => value.replace(/^-\s+/, '').trim())
    .filter(Boolean);
  const allowed = new Set([...issueImpactOptions.keys(), noImpactOption]);
  const unknown = submitted.filter((value) => !allowed.has(value));
  if (unknown.length > 0) fail(`El issue vinculado tiene un Impacto en la entrega inválido: ${unknown.join(', ')}.`);
  const selected = submitted.filter((value) => issueImpactOptions.has(value));
  const noImpact = submitted.includes(noImpactOption);
  if (selected.length === 0 && !noImpact) fail('El issue vinculado debe clasificar el Impacto en la entrega.');
  if (noImpact && selected.length > 0) fail(`El issue vinculado no puede combinar «${noImpactOption}» con otro Impacto en la entrega.`);

  const impact = {
    'Documentación': 'no requerida',
    'API pública': 'sin cambios',
    'Migración': 'no requerida',
    Compatibilidad: 'sin cambios',
    'Notas de versión': 'no requeridas',
  };
  for (const option of selected) {
    const [field, value] = issueImpactOptions.get(option);
    impact[field] = value;
  }
  const evidence = sectionLines(body, 'Evidencia del impacto').join('\n').trim();
  if (!evidence || /^(?:n\/?a|ninguna?|no aplica|_no response_)\.?$/i.test(evidence)) {
    fail('El issue vinculado debe incluir Evidencia del impacto concreta.');
  }
  return { ...impact, Evidencia: evidence };
}

export function validatePolicy({ pullRequest, labels, linkedIssueApproved, linkedIssueBody, exceptionPermission }) {
  const { automation, promotion } = classifyFlow(pullRequest);
  if (!automation && !promotion && !branchPattern.test(pullRequest.headRef)) {
    fail(`Nombre de rama inválido: ${pullRequest.headRef}`);
  }

  const typeLabels = labels.filter((label) => label.startsWith('type:'));
  if (typeLabels.length !== 1) {
    fail(`Se esperaba exactamente una etiqueta type:*, pero hay ${typeLabels.length}.`);
  }

  let reference = 'automatización de Dependabot';
  const impact = automation ? undefined : deliveryImpact(pullRequest.body);
  if (!automation) {
    const issueNumber = issueReference(pullRequest.body);
    if (!issueNumber) fail('El cuerpo del PR debe contener Closes, Fixes o Resolves seguido de un número de issue.');
    if (!linkedIssueApproved) fail(`El issue vinculado #${issueNumber} no tiene status:approved.`);
    const issueImpact = issueDeliveryImpact(linkedIssueBody ?? '');
    for (const field of impactOptions.keys()) {
      if (impact[field] !== issueImpact[field]) {
        fail(`Impacto en la entrega: ${field} no coincide con el issue vinculado #${issueNumber}.`);
      }
    }
    reference = `issue #${issueNumber}`;
  }

  const changedLines = pullRequest.additions + pullRequest.deletions;
  let exception = false;
  if (!promotion && changedLines > reviewBudget) {
    if (!labels.includes(exceptionLabel)) {
      fail(`El PR tiene ${changedLines} líneas modificadas; el presupuesto de revisión es ${reviewBudget}.`);
    }
    if (!sizeExceptionRationale(pullRequest.body)) {
      fail(`El PR tiene ${changedLines} líneas modificadas y ${exceptionLabel}, pero no tiene Justificación de la excepción de tamaño.`);
    }
    if (exceptionPermission !== 'admin') {
      fail(`${exceptionLabel} debe aplicarlo una persona administradora del repositorio.`);
    }
    exception = true;
  }

  return { automation, changedLines, exception, impact, promotion, reference, typeLabel: typeLabels[0] };
}

async function ghJson(args) {
  const { stdout } = await exec('gh', ['api', ...args]);
  return JSON.parse(stdout);
}

async function exceptionPermission(repository, pullRequestNumber) {
  const { stdout } = await exec('gh', [
    'api',
    '--paginate',
    `repos/${repository}/issues/${pullRequestNumber}/events?per_page=100`,
    '--jq',
    `.[] | select((.event == "labeled" or .event == "unlabeled") and .label.name == "${exceptionLabel}") | {event, actor: .actor.login}`,
  ]);
  const events = stdout.trim() ? stdout.trim().split('\n').map(JSON.parse) : [];
  const latest = events.at(-1);
  if (!latest || latest.event !== 'labeled') return undefined;
  const permission = await ghJson([`repos/${repository}/collaborators/${latest.actor}/permission`]);
  return permission.permission;
}

export async function main(env = process.env) {
  const repository = env.REPOSITORY;
  if (!repository || !env.GITHUB_EVENT_PATH) fail('REPOSITORY y GITHUB_EVENT_PATH son obligatorias.');

  const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  const source = event.pull_request;
  const pullRequest = {
    additions: source.additions,
    author: source.user.login,
    baseRef: source.base.ref,
    body: source.body ?? '',
    deletions: source.deletions,
    headRef: source.head.ref,
  };
  const flow = classifyFlow(pullRequest);
  const labels = await ghJson([`repos/${repository}/issues/${source.number}/labels?per_page=100`]);
  const labelNames = labels.map(({ name }) => name);

  let linkedIssueApproved;
  let linkedIssueBody;
  if (!flow.automation) {
    const issueNumber = issueReference(pullRequest.body);
    if (issueNumber) {
      const issue = await ghJson([`repos/${repository}/issues/${issueNumber}`]);
      linkedIssueApproved = issue.labels.some(({ name }) => name === 'status:approved');
      linkedIssueBody = issue.body ?? '';
    }
  }

  const changedLines = pullRequest.additions + pullRequest.deletions;
  const permission = !flow.promotion && changedLines > reviewBudget && labelNames.includes(exceptionLabel)
    ? await exceptionPermission(repository, source.number)
    : undefined;
  const result = validatePolicy({ pullRequest, labels: labelNames, linkedIssueApproved, linkedIssueBody, exceptionPermission: permission });
  const exception = result.exception ? `, ${exceptionLabel}` : '';
  console.log(`La política de PR se cumple para #${source.number} (${pullRequest.headRef} -> ${pullRequest.baseRef}, ${result.typeLabel}, ${result.changedLines} líneas modificadas, ${result.reference}${exception}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
