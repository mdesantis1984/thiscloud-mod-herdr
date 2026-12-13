const ICON_BASE = "mods/thiscloud-gentle-panel/icons/files";

const ICONS = {
  folder: `${ICON_BASE}/folder.svg`,
  folderOpen: `${ICON_BASE}/folder-open.svg`,
  file: `${ICON_BASE}/file.svg`,
  code: `${ICON_BASE}/code.svg`,
  docker: `${ICON_BASE}/docker.svg`,
  git: `${ICON_BASE}/git.svg`,
  markdown: `${ICON_BASE}/markdown.svg`,
  json: `${ICON_BASE}/json.svg`,
  terminal: `${ICON_BASE}/terminal.svg`,
  database: `${ICON_BASE}/database.svg`,
  image: `${ICON_BASE}/image.svg`,
  lock: `${ICON_BASE}/lock.svg`,
  config: `${ICON_BASE}/config.svg`,
  package: `${ICON_BASE}/package.svg`,
  web: `${ICON_BASE}/web.svg`,
  test: `${ICON_BASE}/test.svg`,
};

const FOLDER_COLORS = {
  src: "#60a5fa",
  apps: "#60a5fa",
  packages: "#60a5fa",
  crates: "#f97316",
  lib: "#38bdf8",
  shared: "#38bdf8",
  docs: "#38bdf8",
  doc: "#38bdf8",
  test: "#4ade80",
  tests: "#4ade80",
  __tests__: "#4ade80",
  spec: "#4ade80",
  scripts: "#34d399",
  bin: "#34d399",
  ".github": "#a78bfa",
  ".git": "#f05032",
  ".engram": "#f472b6",
  ".pi": "#fbbf24",
  ".agents": "#c084fc",
  odd: "#fbbf24",
  design: "#ec4899",
  assets: "#ec4899",
  icons: "#ec4899",
  images: "#ec4899",
  img: "#ec4899",
  config: "#fb923c",
  infra: "#fb923c",
  docker: "#2496ed",
  proxmox: "#fb923c",
  "proxmox-homelab": "#fb923c",
  mods: "#c084fc",
  layouts: "#38bdf8",
  services: "#14b8a6",
  data: "#14b8a6",
  db: "#14b8a6",
  node_modules: "#64748b",
  ".venv": "#64748b",
  dist: "#64748b",
  build: "#64748b",
  target: "#64748b",
};

const EXACT_FILES = {
  dockerfile: { icon: ICONS.docker, color: "#2496ed", badge: "DKR", label: "Docker" },
  ".dockerignore": { icon: ICONS.docker, color: "#2496ed", badge: "DKR", label: "Docker Ignore" },
  ".gitignore": { icon: ICONS.git, color: "#f05032", badge: "GIT", label: "Git Ignore" },
  ".gitattributes": { icon: ICONS.git, color: "#f05032", badge: "GIT", label: "Git Attributes" },
  ".gitmodules": { icon: ICONS.git, color: "#f05032", badge: "GIT", label: "Git Modules" },
  "package.json": { icon: ICONS.package, color: "#4ade80", badge: "NPM", label: "Node Package" },
  "package-lock.json": { icon: ICONS.lock, color: "#4ade80", badge: "LCK", label: "NPM Lock" },
  "pnpm-lock.yaml": { icon: ICONS.lock, color: "#f59e0b", badge: "LCK", label: "PNPM Lock" },
  "yarn.lock": { icon: ICONS.lock, color: "#38bdf8", badge: "LCK", label: "Yarn Lock" },
  "cargo.toml": { icon: ICONS.package, color: "#f97316", badge: "RS", label: "Cargo Manifest" },
  "cargo.lock": { icon: ICONS.lock, color: "#f97316", badge: "LCK", label: "Cargo Lock" },
  "go.mod": { icon: ICONS.package, color: "#00add8", badge: "GO", label: "Go Module" },
  "go.sum": { icon: ICONS.lock, color: "#00add8", badge: "LCK", label: "Go Checksums" },
  "pyproject.toml": { icon: ICONS.package, color: "#3776ab", badge: "PY", label: "Python Project" },
  "requirements.txt": { icon: ICONS.package, color: "#3776ab", badge: "PY", label: "Python Requirements" },
  "tsconfig.json": { icon: ICONS.config, color: "#3178c6", badge: "TS", label: "TypeScript Config" },
  "jsconfig.json": { icon: ICONS.config, color: "#f7df1e", badge: "JS", label: "JavaScript Config" },
  makefile: { icon: ICONS.terminal, color: "#f97316", badge: "MK", label: "Makefile" },
  "agents.md": { icon: ICONS.markdown, color: "#fbbf24", badge: "AGT", label: "Agents Guide" },
  "readme.md": { icon: ICONS.markdown, color: "#38bdf8", badge: "MD", label: "README" },
  license: { icon: ICONS.lock, color: "#94a3b8", badge: "LIC", label: "License" },
};

const EXT_MAP = {
  ts: { icon: ICONS.code, color: "#3178c6", badge: "TS", label: "TypeScript" },
  tsx: { icon: ICONS.code, color: "#38bdf8", badge: "TSX", label: "TypeScript JSX" },
  mts: { icon: ICONS.code, color: "#3178c6", badge: "TS", label: "TypeScript ESM" },
  cts: { icon: ICONS.code, color: "#3178c6", badge: "TS", label: "TypeScript CJS" },
  js: { icon: ICONS.code, color: "#f7df1e", badge: "JS", label: "JavaScript" },
  jsx: { icon: ICONS.code, color: "#38bdf8", badge: "JSX", label: "React JSX" },
  mjs: { icon: ICONS.code, color: "#f7df1e", badge: "MJS", label: "JavaScript ESM" },
  cjs: { icon: ICONS.code, color: "#f7df1e", badge: "CJS", label: "JavaScript CJS" },
  py: { icon: ICONS.code, color: "#3776ab", badge: "PY", label: "Python" },
  rs: { icon: ICONS.code, color: "#f97316", badge: "RS", label: "Rust" },
  go: { icon: ICONS.code, color: "#00add8", badge: "GO", label: "Go" },
  cs: { icon: ICONS.code, color: "#a855f7", badge: "C#", label: "C#" },
  csproj: { icon: ICONS.package, color: "#a855f7", badge: "NET", label: ".NET Project" },
  sln: { icon: ICONS.package, color: "#a855f7", badge: "SLN", label: ".NET Solution" },
  java: { icon: ICONS.code, color: "#ef4444", badge: "JV", label: "Java" },
  kt: { icon: ICONS.code, color: "#a855f7", badge: "KT", label: "Kotlin" },
  c: { icon: ICONS.code, color: "#60a5fa", badge: "C", label: "C" },
  cpp: { icon: ICONS.code, color: "#60a5fa", badge: "C++", label: "C++" },
  h: { icon: ICONS.code, color: "#a78bfa", badge: "H", label: "Header" },
  lua: { icon: ICONS.code, color: "#60a5fa", badge: "LUA", label: "Lua" },
  html: { icon: ICONS.web, color: "#e34f26", badge: "HTM", label: "HTML" },
  htm: { icon: ICONS.web, color: "#e34f26", badge: "HTM", label: "HTML" },
  css: { icon: ICONS.web, color: "#38bdf8", badge: "CSS", label: "CSS" },
  scss: { icon: ICONS.web, color: "#ec4899", badge: "SCS", label: "SCSS" },
  vue: { icon: ICONS.web, color: "#4ade80", badge: "VUE", label: "Vue" },
  svelte: { icon: ICONS.web, color: "#f97316", badge: "SVL", label: "Svelte" },
  md: { icon: ICONS.markdown, color: "#38bdf8", badge: "MD", label: "Markdown" },
  mdx: { icon: ICONS.markdown, color: "#38bdf8", badge: "MDX", label: "MDX" },
  json: { icon: ICONS.json, color: "#f59e0b", badge: "JSN", label: "JSON" },
  jsonc: { icon: ICONS.json, color: "#f59e0b", badge: "JSN", label: "JSONC" },
  jsonl: { icon: ICONS.json, color: "#f59e0b", badge: "JSL", label: "JSON Lines" },
  yml: { icon: ICONS.config, color: "#c084fc", badge: "YML", label: "YAML" },
  yaml: { icon: ICONS.config, color: "#c084fc", badge: "YML", label: "YAML" },
  toml: { icon: ICONS.config, color: "#c084fc", badge: "TML", label: "TOML" },
  ini: { icon: ICONS.config, color: "#94a3b8", badge: "INI", label: "INI Config" },
  conf: { icon: ICONS.config, color: "#94a3b8", badge: "CFG", label: "Config" },
  env: { icon: ICONS.lock, color: "#fbbf24", badge: "ENV", label: "Environment" },
  sh: { icon: ICONS.terminal, color: "#4ade80", badge: "SH", label: "Shell Script" },
  bash: { icon: ICONS.terminal, color: "#4ade80", badge: "SH", label: "Bash Script" },
  zsh: { icon: ICONS.terminal, color: "#4ade80", badge: "ZSH", label: "Zsh Script" },
  ps1: { icon: ICONS.terminal, color: "#38bdf8", badge: "PS1", label: "PowerShell" },
  sql: { icon: ICONS.database, color: "#14b8a6", badge: "SQL", label: "SQL" },
  sqlite: { icon: ICONS.database, color: "#14b8a6", badge: "DB", label: "SQLite" },
  db: { icon: ICONS.database, color: "#14b8a6", badge: "DB", label: "Database" },
  prisma: { icon: ICONS.database, color: "#38bdf8", badge: "PRM", label: "Prisma" },
  tf: { icon: ICONS.config, color: "#8b5cf6", badge: "TF", label: "Terraform" },
  hcl: { icon: ICONS.config, color: "#8b5cf6", badge: "HCL", label: "HCL" },
  png: { icon: ICONS.image, color: "#ec4899", badge: "IMG", label: "PNG Image" },
  jpg: { icon: ICONS.image, color: "#ec4899", badge: "IMG", label: "JPEG Image" },
  jpeg: { icon: ICONS.image, color: "#ec4899", badge: "IMG", label: "JPEG Image" },
  webp: { icon: ICONS.image, color: "#ec4899", badge: "IMG", label: "WebP Image" },
  gif: { icon: ICONS.image, color: "#ec4899", badge: "GIF", label: "GIF Image" },
  svg: { icon: ICONS.image, color: "#fbbf24", badge: "SVG", label: "SVG Vector" },
  ico: { icon: ICONS.image, color: "#ec4899", badge: "ICO", label: "Icon" },
  pdf: { icon: ICONS.file, color: "#f87171", badge: "PDF", label: "PDF Document" },
  xml: { icon: ICONS.code, color: "#fb923c", badge: "XML", label: "XML" },
  lock: { icon: ICONS.lock, color: "#94a3b8", badge: "LCK", label: "Lockfile" },
  pem: { icon: ICONS.lock, color: "#f87171", badge: "KEY", label: "Certificate" },
  key: { icon: ICONS.lock, color: "#f87171", badge: "KEY", label: "Key" },
};

const EDITOR_LANG_MAP = {
  ts: "js",
  tsx: "js",
  mts: "js",
  cts: "js",
  jsx: "js",
  mjs: "js",
  cjs: "js",
  toml: "yaml",
  jsonc: "json",
  jsonl: "json",
  svelte: "html",
  vue: "html",
  sh: "bash",
  zsh: "bash",
  dockerfile: "bash",
};

/**
 * Resolves a color-coded tech/tool/folder icon descriptor for any file or directory entry.
 */
export function resolveFileIcon(name, isDir, isOpen = false) {
  const clean = typeof name === "string" ? name.trim() : "";
  const lower = clean.toLowerCase();

  if (isDir) {
    const color = FOLDER_COLORS[lower] ?? (lower.startsWith(".") ? "#94a3b8" : "#eab308");
    return {
      icon: isOpen ? ICONS.folderOpen : ICONS.folder,
      color,
      badge: null,
      label: lower.startsWith(".") ? "Hidden Folder" : "Folder",
    };
  }

  if (EXACT_FILES[lower]) return EXACT_FILES[lower];
  if (lower.startsWith("dockerfile") || lower.startsWith("docker-compose") || lower.startsWith("compose.") && (lower.endsWith(".yml") || lower.endsWith(".yaml"))) {
    return { icon: ICONS.docker, color: "#2496ed", badge: "DKR", label: "Docker" };
  }
  if (lower.startsWith(".env")) {
    return { icon: ICONS.lock, color: "#fbbf24", badge: "ENV", label: "Environment" };
  }
  if (/\.?(?:eslint|prettier|vite|vitest|webpack|rollup|tailwind|babel)\b/i.test(lower)) {
    return { icon: ICONS.config, color: "#a78bfa", badge: "CFG", label: "Tool Config" };
  }
  if (/\.(?:test|spec)\.[a-z0-9]+$/i.test(lower) || /^test[-_].+\.[a-z0-9]+$/i.test(lower)) {
    return { icon: ICONS.test, color: "#4ade80", badge: "TST", label: "Test File" };
  }

  const dotIdx = lower.lastIndexOf(".");
  const ext = dotIdx > 0 ? lower.slice(dotIdx + 1) : "";
  if (ext && EXT_MAP[ext]) return EXT_MAP[ext];

  return {
    icon: ICONS.file,
    color: "#94a3b8",
    badge: ext ? ext.slice(0, 3).toUpperCase() : null,
    label: ext ? `${ext.toUpperCase()} File` : "File",
  };
}

/**
 * Maps a relative file path to a syntax-highlighting language supported by GPUI `EditorState`.
 */
export function resolveEditorLanguage(relPath) {
  const clean = typeof relPath === "string" ? relPath.trim() : "";
  const base = clean.split("/").pop()?.toLowerCase() ?? "";
  if (base.startsWith("dockerfile")) return "bash";
  if (base === "makefile") return "bash";
  const dotIdx = base.lastIndexOf(".");
  const ext = dotIdx > 0 ? base.slice(dotIdx + 1) : "txt";
  return EDITOR_LANG_MAP[ext] ?? ext;
}
