import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'check-docs.mjs');

async function fixture(files) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'check-docs-')));
  execFileSync('git', ['init', '--quiet', root]);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

function run(root, args = []) {
  return spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8' });
}

test('acepta enlaces locales y fragmentos válidos', async () => {
  const root = await fixture({
    'README.md': '# Inicio\n\nVer la [guía](docs/guia.md#paso-uno) y el [índice](docs).\n',
    'docs/README.md': '# Índice\n',
    'docs/guia.md': '# Guía\n\n## Paso uno\n',
  });
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Enlaces locales de Markdown: OK/);
    assert.equal(result.stderr, '');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('termina con código 1 ante un enlace roto y un fragmento faltante', async () => {
  const root = await fixture({
    'README.md': '# Inicio\n\n[roto](docs/no-existe.md) y [fragmento](docs/guia.md#inexistente)\n',
    'docs/guia.md': '# Guía\n',
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /README\.md:3 -> docs\/no-existe\.md: la ruta no existe/);
    assert.match(result.stderr, /README\.md:3 -> docs\/guia\.md#inexistente: falta el fragmento/);
    assert.equal(result.stdout, '');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('ignora enlaces dentro de bloques de código y destinos remotos', async () => {
  const root = await fixture({
    'README.md': '# Inicio\n\n```md\n[roto](no-existe.md)\n```\n\n[remoto](https://example.com/no-se-consulta)\n',
  });
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('termina con código 2 si la raíz no es un repositorio Git', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'check-docs-nogit-')));
  try {
    const result = run(root);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /raíz inválida/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('los badges de CI en README.md y README.en.md apuntan a ci-push.yml en main (no a ci.yml de PR)', async () => {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  for (const name of ['README.md', 'README.en.md']) {
    const content = await readFile(join(repoRoot, name), 'utf8');
    assert.match(
      content,
      /actions\/workflows\/ci-push\.yml\/badge\.svg\?branch=main/,
      `${name} debe apuntar el badge de CI a ci-push.yml?branch=main`,
    );
    assert.doesNotMatch(
      content,
      /actions\/workflows\/ci\.yml\/badge\.svg\?branch=main/,
      `${name} no debe usar ci.yml (solo pull_request) para el badge de main`,
    );
  }
});
