import { execFileSync } from 'node:child_process';
import { lstat, readFile, readlink, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

function inside(root, path) {
  const rel = relative(root, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

async function safePath(root, path) {
  if (!inside(root, path)) return null;
  // Inspect every path segment without following links. A dangling link may
  // still point outside the root, so realpath/ancestor fallback is not safe.
  let current = root;
  let pending = relative(root, path).split(sep).filter(Boolean);
  const visited = new Set();
  while (pending.length) {
    const part = pending.shift();
    const next = resolve(current, part);
    if (!inside(root, next)) return null;
    let stat;
    try {
      stat = await lstat(next);
    } catch (error) {
      if (error.code === 'ENOENT') return { path: next, exists: false };
      if (error.code === 'ELOOP') return null;
      throw error;
    }
    if (!stat.isSymbolicLink()) { current = next; continue; }
    if (visited.has(next)) return null;
    visited.add(next);
    const target = resolve(current, await readlink(next));
    if (!inside(root, target)) return null;
    pending = [...relative(root, target).split(sep).filter(Boolean), ...pending];
    current = root;
  }
  return { path: current, exists: true };
}

function stripCode(line) {
  return line.replace(/(`+)(.*?)\1/g, '');
}

function withoutComments(line, state) {
  let output = '';
  for (let i = 0; i < line.length;) {
    if (state.comment) {
      const close = line.indexOf('-->', i);
      if (close < 0) break;
      state.comment = false;
      i = close + 3;
    } else if (line.startsWith('<!--', i)) {
      state.comment = true;
      i += 4;
    } else if (line[i] === '`') {
      const run = /^`+/.exec(line.slice(i))[0];
      const close = line.indexOf(run, i + run.length);
      if (close < 0) { output += line[i]; i++; }
      else { output += line.slice(i, close + run.length); i = close + run.length; }
    } else { output += line[i]; i++; }
  }
  return output;
}

function visibleLines(text, keepInlineCode = false) {
  let fence = null;
  const state = { comment: false };
  return text.split(/\r?\n/).map((line) => {
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length) fence = null;
      return '';
    }
    // A fence opening inside a comment is not a fence; a comment marker inside
    // fenced code must not hide visible content after the fence closes.
    if (!state.comment && /^ {0,3}(`{3,}|~{3,})/.test(line)) {
      fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)[1];
      return '';
    }
    const visible = withoutComments(line, state);
    return keepInlineCode ? visible : stripCode(visible);
  });
}

function anchors(lines) {
  const found = new Set();
  for (const line of lines) {
    const heading = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const plain = heading[1].replace(/<[^>]+>/g, '').replace(/!?(?:\[([^\]]+)\])\([^)]*\)/g, '$1')
        .replace(/[*_~`]/g, '').toLowerCase();
      const slug = plain.replace(/[^\p{L}\p{N}_\-\s]/gu, '').replace(/\s/g, '-');
      let id = slug;
      for (let suffix = 1; found.has(id); suffix++) id = `${slug}-${suffix}`;
      found.add(id);
    }
    for (const match of line.matchAll(/<[^>]*\bid=["']([^"']+)["'][^>]*>/gi)) found.add(match[1]);
  }
  return found;
}

function destination(raw) {
  // Angle brackets permit spaces; unwrapped destinations do not. Optional titles are supported.
  const match = /^\s*(?:<([^>]+)>|([^\s]+))(?:\s+["'][^"']*["'])?\s*$/.exec(raw);
  return (match?.[1] ?? match?.[2])?.replace(/\\([()])/g, '$1') ?? null;
}

function closingParenthesis(line, start) {
  let depth = 1;
  let angle = false;
  let quote = null;
  for (let i = start + 1; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (!quote && line[i] === '<') angle = true;
    else if (!quote && line[i] === '>') angle = false;
    else if (!angle && (line[i] === '"' || line[i] === "'")) {
      if (!quote) quote = line[i];
      else if (quote === line[i]) quote = null;
    }
    else if (!angle && !quote && line[i] === '(') depth++;
    else if (!angle && !quote && line[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

function links(lines) {
  const definitions = new Map();
  for (const line of lines) {
    const definition = /^ {0,3}\[([^\]]+)\]:\s*(.*)$/.exec(line);
    if (definition) definitions.set(definition[1].toLowerCase().replace(/\s+/g, ' '), destination(definition[2]));
  }
  const found = [];
  lines.forEach((line, index) => {
    if (/^ {0,3}\[[^\]]+\]:/.test(line)) return;
    // Bounded Markdown subset: inline links/images, full/collapsed/shortcut references.
    const pattern = /!?\[([^\]]+)\]/g;
    for (let match; (match = pattern.exec(line));) {
      if (match.index > 0 && line[match.index - 1] === '\\') continue;
      let end = match.index + match[0].length;
      let reference = match[1];
      if (line[end] === '(') {
        const close = closingParenthesis(line, end);
        if (close < 0) found.push({ line: index + 1, target: line.slice(end), invalid: true });
        else {
          const raw = line.slice(end + 1, close);
          const target = destination(raw);
          found.push({ line: index + 1, target: target ?? raw, invalid: target === null });
          end = close + 1;
        }
      } else {
        const ref = line[end] === '[' ? /^\[([^\]]*)\]/.exec(line.slice(end)) : null;
        if (ref) { reference = ref[1] || reference; end += ref[0].length; }
        const key = reference.toLowerCase().replace(/\s+/g, ' ');
        if (definitions.has(key)) found.push({ line: index + 1, target: definitions.get(key), invalid: definitions.get(key) === null });
        else if (ref) found.push({ line: index + 1, target: `[${key}]`, reason: 'falta la definición de la referencia' });
      }
      pattern.lastIndex = end;
    }
  });
  return found;
}

export async function checkDocs({ root, files } = {}) {
  if (!root) throw new Error('raíz inválida: falta el directorio');
  let actualRoot;
  try {
    actualRoot = await realpath(root);
    if (!(await lstat(actualRoot)).isDirectory()) throw new Error('no es un directorio');
  } catch {
    throw new Error('raíz inválida: el directorio no existe o no se puede leer');
  }
  if (!files) {
    try {
      const gitRoot = execFileSync('git', ['-C', actualRoot, 'rev-parse', '--show-toplevel']).toString('utf8').trim();
      if (resolve(gitRoot) !== actualRoot) throw new Error('no es la raíz del repositorio');
      files = execFileSync('git', ['-C', actualRoot, 'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*.md'])
        .toString('utf8').split('\0').filter(Boolean);
    } catch {
      throw new Error('raíz inválida: se necesita un repositorio Git');
    }
  }
  const errors = [];
  const cache = new Map();
  async function content(path) {
    if (!cache.has(path)) cache.set(path, readFile(path, 'utf8'));
    return cache.get(path);
  }
  for (const source of files) {
    const sourcePath = resolve(actualRoot, source);
    const safeSource = await safePath(actualRoot, sourcePath);
    if (!safeSource || !safeSource.exists) throw new Error(`raíz inválida: origen inseguro o inexistente ${source}`);
    let text;
    try { text = await content(sourcePath); } catch { throw new Error(`raíz inválida: no se puede leer el origen ${source}`); }
    for (const link of links(visibleLines(text))) {
      const { line, target } = link;
      const issue = (reason) => errors.push(`${source}:${line} -> ${target}: ${reason}`);
      if (link.reason || link.invalid) { issue(link.reason ?? 'sintaxis de enlace inválida'); continue; }
      if (!target || /^(?:https?:|mailto:|tel:|\/\/)/i.test(target)) continue;
      if (/^[a-z][a-z\d+.-]*:/i.test(target)) { issue('esquema de URL no soportado'); continue; }
      const hash = target.indexOf('#');
      const beforeHash = hash < 0 ? target : target.slice(0, hash);
      const fragmentRaw = hash < 0 ? '' : target.slice(hash + 1);
      const pathRaw = beforeHash.split('?')[0];
      let file, fragment;
      try {
        file = decodeURIComponent(pathRaw);
        fragment = decodeURIComponent(fragmentRaw);
      } catch { issue('codificación de URL inválida'); continue; }
      if (file.startsWith('/') || file.startsWith('\\') || isAbsolute(file) || file.includes('\0') || file.includes('\\')) {
        issue('ruta insegura'); continue;
      }
      let result = await safePath(actualRoot, file ? resolve(sourcePath, '..', file) : sourcePath);
      if (!result) { issue('ruta insegura'); continue; }
      if (!result.exists) { issue('la ruta no existe'); continue; }
      let dest = result.path;
      const stat = await lstat(dest);
      if (stat.isDirectory()) {
        result = await safePath(actualRoot, resolve(dest, 'README.md'));
        if (!result) { issue('ruta insegura'); continue; }
        if (!result.exists) { issue('el directorio no tiene README.md de entrada'); continue; }
        dest = result.path;
      }
      if (fragment && dest.toLowerCase().endsWith('.md')) {
        let headings;
        try { headings = anchors(visibleLines(await content(dest), true)); } catch { issue('no se puede leer la ruta'); continue; }
        if (!headings.has(fragment)) issue('falta el fragmento');
      }
    }
  }
  return errors.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  let root = process.cwd();
  const files = [];
  let explicit = false;
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] === '--root' && args[i + 1]) root = args[i + 1];
    else if (args[i] === '--file' && args[i + 1]) { files.push(args[i + 1]); explicit = true; }
    else { console.error('raíz inválida: se esperaba --root DIR y --file RUTA repetido'); process.exit(2); }
  }
  try {
    const errors = await checkDocs({ root, files: explicit ? files : undefined });
    if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
    else console.log('Enlaces locales de Markdown: OK');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
