/**
 * Cross-platform process, filesystem, clipboard, and path helpers for Herdr QuickJS mods.
 *
 * Eliminates Unix-only `sh`, `mkdir`, `rm`, `tail`, `find`, `xdg-open`, and `wl-paste`
 * assumptions so Windows, Linux, and macOS share one deterministic execution contract.
 */

const WINDOWS_DRIVE_RE = /^[a-zA-Z]:[\\/]/;
const WINDOWS_UNC_RE = /^\\\\[^\\]+\\[^\\]+/;

export function isWindowsPath(p) {
  if (typeof p !== "string") return false;
  const trimmed = p.trim();
  return (
    WINDOWS_DRIVE_RE.test(trimmed)
    || WINDOWS_UNC_RE.test(trimmed)
    || (!trimmed.startsWith("/") && trimmed.includes("\\"))
  );
}

export function isAbsoluteCrossPlatformPath(p) {
  if (typeof p !== "string") return false;
  const trimmed = p.trim();
  if (!trimmed) return false;
  return trimmed.startsWith("/") || WINDOWS_DRIVE_RE.test(trimmed) || WINDOWS_UNC_RE.test(trimmed);
}

export function isWindowsHost({ platform = null, homeDir = "", appHomeDir = "" } = {}) {
  const plat = String(platform ?? "").trim().toLowerCase();
  if (plat === "windows" || plat === "win32") return true;
  if (plat === "linux" || plat === "macos" || plat === "darwin") return false;
  return isWindowsPath(homeDir) || isWindowsPath(appHomeDir);
}

export function isMacHost({ platform = null, homeDir = "" } = {}) {
  const plat = String(platform ?? "").trim().toLowerCase();
  if (plat === "macos" || plat === "darwin") return true;
  if (plat === "linux" || plat === "windows" || plat === "win32") return false;
  return typeof homeDir === "string" && homeDir.trim().startsWith("/Users/");
}

export function normalizeCrossPlatformPath(p, { lowercaseWindowsDrive = false } = {}) {
  if (typeof p !== "string") return "";
  const trimmed = p.trim();
  if (!trimmed) return "";
  let out = trimmed.replace(/\\/g, "/");
  if (out !== "/" && !/^[a-zA-Z]:\/$/.test(out)) {
    out = out.replace(/\/+$/, "");
  }
  if (lowercaseWindowsDrive && /^[A-Z]:\//.test(out)) {
    out = out[0].toLowerCase() + out.slice(1);
  }
  return out;
}

/**
 * Launches a Node.js script completely detached without invoking any OS shell (`sh`/`cmd`),
 * working identically on Linux, Windows (`windowsHide: true`), and macOS.
 */
export function buildDetachedNodeCommand(scriptPath, scriptArgs = []) {
  const loader =
    "import('node:child_process').then(m=>{const c=m.spawn(process.execPath,process.argv.slice(1),{detached:true,stdio:'ignore',windowsHide:true});c.unref();})";
  return {
    command: "node",
    args: ["-e", loader, "--", String(scriptPath), ...scriptArgs.map((a) => String(a))],
  };
}

export function buildOpenExternalCommand(targetPath, { isWindows = false, isMac = false } = {}) {
  if (isWindows) {
    return { command: "explorer.exe", args: [String(targetPath).replace(/\//g, "\\")] };
  }
  if (isMac) {
    return { command: "open", args: [String(targetPath)] };
  }
  return { command: "xdg-open", args: [String(targetPath)] };
}

export function buildClipboardImageCommand(destDir, uid, { isWindows = false, isMac = false } = {}) {
  if (isWindows) {
    const winDir = String(destDir).replace(/\//g, "\\");
    const safeUid = String(uid).replace(/[^a-zA-Z0-9._-]/g, "");
    const psScript = [
      "$ErrorActionPreference = 'Stop'",
      "Add-Type -AssemblyName System.Windows.Forms",
      "Add-Type -AssemblyName System.Drawing",
      "if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) { exit 1 }",
      "$img = [System.Windows.Forms.Clipboard]::GetImage()",
      "if ($null -eq $img) { exit 1 }",
      `$dir = '${winDir.replace(/'/g, "''")}'`,
      "New-Item -ItemType Directory -Force -Path $dir | Out-Null",
      `$file = '${safeUid}.png'`,
      "$out = Join-Path $dir $file",
      "$img.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)",
      "$img.Dispose()",
      "$outSlash = $out -replace '\\\\', '/'",
      'Write-Output ("image/png|" + $outSlash + "|" + $file)',
    ].join("; ");
    return {
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-STA", "-Command", psScript],
    };
  }

  if (isMac) {
    const macScript = [
      'dest_dir="$1"',
      'base="$2"',
      'mkdir -p "$dest_dir"',
      'out="$dest_dir/$base.png"',
      'if command -v pngpaste >/dev/null 2>&1 && pngpaste "$out" 2>/dev/null && [ -s "$out" ]; then',
      '  chmod 600 "$out" 2>/dev/null || true',
      '  printf "image/png|%s|%s.png\\n" "$out" "$base"',
      '  exit 0',
      'fi',
      'if osascript -e "try" -e "set imgData to the clipboard as «class PNGf»" -e "set fp to open for access POSIX file \\"$out\\" with write permission" -e "write imgData to fp" -e "close access fp" -e "return 0" -e "on error" -e "return 1" -e "end try" >/dev/null 2>&1 && [ -s "$out" ]; then',
      '  chmod 600 "$out" 2>/dev/null || true',
      '  printf "image/png|%s|%s.png\\n" "$out" "$base"',
      '  exit 0',
      'fi',
      'rm -f "$out"',
      'exit 1',
    ].join("\n");
    return { command: "sh", args: ["-c", macScript, "_", String(destDir), String(uid)] };
  }

  const linuxScript = [
    'dest_dir="$1"',
    'base="$2"',
    'mkdir -p "$dest_dir"',
    'if command -v wl-paste >/dev/null 2>&1; then',
    '  types="$(wl-paste --list-types 2>/dev/null || true)"',
    '  for mime in image/png image/jpeg image/webp image/gif; do',
    '    if printf "%s\\n" "$types" | grep -qx "$mime"; then',
    '      ext="${mime#image/}"',
    '      [ "$ext" = "jpeg" ] && ext="jpg"',
    '      out="$dest_dir/$base.$ext"',
    '      if wl-paste --no-newline --type "$mime" > "$out" 2>/dev/null && [ -s "$out" ]; then',
    '        chmod 600 "$out" 2>/dev/null || true',
    '        printf "%s|%s|%s\\n" "$mime" "$out" "$base.$ext"',
    '        exit 0',
    '      fi',
    '      rm -f "$out"',
    '    fi',
    '  done',
    'fi',
    'if command -v xclip >/dev/null 2>&1; then',
    '  types="$(xclip -selection clipboard -t TARGETS -o 2>/dev/null || true)"',
    '  for mime in image/png image/jpeg image/webp image/gif; do',
    '    if printf "%s\\n" "$types" | grep -qx "$mime"; then',
    '      ext="${mime#image/}"',
    '      [ "$ext" = "jpeg" ] && ext="jpg"',
    '      out="$dest_dir/$base.$ext"',
    '      if xclip -selection clipboard -t "$mime" -o > "$out" 2>/dev/null && [ -s "$out" ]; then',
    '        chmod 600 "$out" 2>/dev/null || true',
    '        printf "%s|%s|%s\\n" "$mime" "$out" "$base.$ext"',
    '        exit 0',
    '      fi',
    '      rm -f "$out"',
    '    fi',
    '  done',
    'fi',
    'exit 1',
  ].join("\n");
  return { command: "sh", args: ["-c", linuxScript, "_", String(destDir), String(uid)] };
}

export function buildNodeMkdirCommand(targetDir) {
  return {
    command: "node",
    args: ["-e", "import('node:fs').then(fs=>fs.mkdirSync(process.argv[1],{recursive:true}))", "--", String(targetDir)],
  };
}

export function buildNodeRemoveCommand(targetPath) {
  return {
    command: "node",
    args: ["-e", "import('node:fs').then(fs=>fs.rmSync(process.argv[1],{recursive:true,force:true}))", "--", String(targetPath)],
  };
}

export function buildNodeRenameCommand(fromPath, toPath) {
  const code =
    "import('node:fs').then(async fs=>{const p=await import('node:path');const[a,b]=process.argv.slice(1);if(fs.existsSync(b)){console.error('El destino ya existe');process.exit(1)}fs.mkdirSync(p.dirname(b),{recursive:true});fs.renameSync(a,b)})";
  return { command: "node", args: ["-e", code, "--", String(fromPath), String(toPath)] };
}

export function buildNodeCopyCommand(fromPath, toPath) {
  const code =
    "import('node:fs').then(async fs=>{const p=await import('node:path');const[a,b]=process.argv.slice(1);fs.mkdirSync(p.dirname(b),{recursive:true});fs.cpSync(a,b,{recursive:true,force:false,errorOnExist:true})})";
  return { command: "node", args: ["-e", code, "--", String(fromPath), String(toPath)] };
}

export function buildNodeListDirCommand(absDir) {
  const code =
    "import('node:fs').then(fs=>{const d=process.argv[1];const es=fs.readdirSync(d,{withFileTypes:true});let n=0,out='';for(const e of es){if(e.name==='.git')continue;out+=(e.isDirectory()?'d':'f')+'\\0'+e.name+'\\0';if(++n>=500)break;}process.stdout.write(out);})";
  return { command: "node", args: ["-e", code, "--", String(absDir)] };
}

export function buildNodeFindFilesCommand(rootDir, maxDepth = 6) {
  const code =
    "import('node:fs').then(async fs=>{const p=await import('node:path');const root=process.argv[1];const maxD=Number(process.argv[2])||6;const out=[];const walk=(dir,rel,depth)=>{if(depth>maxD||out.length>=4000)return;let es=[];try{es=fs.readdirSync(dir,{withFileTypes:true})}catch{return}for(const e of es){if(e.name==='.git'||e.name==='node_modules'||e.name.startsWith('.'))continue;const r=rel?rel+'/'+e.name:e.name;if(e.isDirectory())walk(p.join(dir,e.name),r,depth+1);else if(e.isFile()){out.push(r);if(out.length>=4000)return}}};walk(root,'',0);process.stdout.write(out.join('\\n'));})";
  return { command: "node", args: ["-e", code, "--", String(rootDir), String(maxDepth)] };
}

export function buildNodeTailBytesCommand(filePath, maxBytes) {
  const code =
    "import('node:fs').then(fs=>{const f=process.argv[1],n=Math.max(1,Number(process.argv[2])||65536);const st=fs.statSync(f);const start=Math.max(0,st.size-n);const len=st.size-start;const buf=Buffer.alloc(len);const fd=fs.openSync(f,'r');try{fs.readSync(fd,buf,0,len,start)}finally{fs.closeSync(fd)}process.stdout.write(buf);})";
  return { command: "node", args: ["-e", code, "--", String(filePath), String(maxBytes)] };
}

export function buildNodeFileSizeCommand(filePath) {
  const code =
    "import('node:fs').then(fs=>{const st=fs.statSync(process.argv[1]);process.stdout.write(String(st.size));})";
  return { command: "node", args: ["-e", code, "--", String(filePath)] };
}

export function buildNodeStageImageCommand(srcPath, destDir, destPath) {
  const code =
    "import('node:fs').then(fs=>{const[src,dir,dst]=process.argv.slice(1);fs.mkdirSync(dir,{recursive:true});fs.copyFileSync(src,dst);try{fs.chmodSync(dst,0o600)}catch{}})";
  return { command: "node", args: ["-e", code, "--", String(srcPath), String(destDir), String(destPath)] };
}

export function buildNodeAlivePidsCommand(pids) {
  const clean = Array.isArray(pids) ? pids.filter((p) => Number.isInteger(p) && p > 0) : [];
  const code =
    "const alive=[];for(const raw of process.argv.slice(1)){const pid=Number.parseInt(raw,10);if(!Number.isInteger(pid)||pid<=0)continue;try{process.kill(pid,0);alive.push(String(pid))}catch(e){if(e&&e.code==='EPERM')alive.push(String(pid))}}process.stdout.write(alive.join('\\n'));";
  return { command: "node", args: ["-e", code, "--", ...clean.map(String)] };
}

export function buildNodeRecentJsonlCommand(sessionsBase, maxCount = 50) {
  const code =
    "import('node:fs').then(async fs=>{const p=await import('node:path');const base=process.argv[1];const maxN=Math.max(1,Number(process.argv[2])||50);const rows=[];const scan=(dir,depth)=>{if(depth>2)return;let es=[];try{es=fs.readdirSync(dir,{withFileTypes:true})}catch{return}for(const e of es){const fp=p.join(dir,e.name);if(e.isDirectory()&&depth<2)scan(fp,depth+1);else if(e.isFile()&&e.name.endsWith('.jsonl')){try{rows.push({m:fs.statSync(fp).mtimeMs,f:fp.replace(/\\\\/g,'/')})}catch{}}}};scan(base,0);rows.sort((a,b)=>b.m-a.m);process.stdout.write(rows.slice(0,maxN).map(r=>r.f).join('\\n'));})";
  return { command: "node", args: ["-e", code, "--", String(sessionsBase), String(maxCount)] };
}

export function buildNodeHeadTailBytesCommand(filePath, sliceBytes = 65536) {
  const code =
    "import('node:fs').then(fs=>{const f=process.argv[1],n=Math.max(1,Number(process.argv[2])||65536);const st=fs.statSync(f);const fd=fs.openSync(f,'r');try{if(st.size<=n*2){const buf=Buffer.alloc(st.size);fs.readSync(fd,buf,0,st.size,0);process.stdout.write(buf)}else{const h=Buffer.alloc(n);fs.readSync(fd,h,0,n,0);const t=Buffer.alloc(n);fs.readSync(fd,t,0,n,st.size-n);process.stdout.write(h);process.stdout.write('\\n');process.stdout.write(t)}}finally{fs.closeSync(fd)}})";
  return { command: "node", args: ["-e", code, "--", String(filePath), String(sliceBytes)] };
}

export function buildNodeAppendLineCommand(filePath, line) {
  const code =
    "import('node:fs').then(fs=>{fs.appendFileSync(process.argv[1],process.argv[2]+'\\n','utf8');})";
  return { command: "node", args: ["-e", code, "--", String(filePath), String(line)] };
}

export function buildLinuxFilteredFilePickerCommand(plan) {
  const pickerScript = [
    'title="$1"; zfilter="$2"; kfilter="$3"',
    'if command -v zenity >/dev/null 2>&1; then',
    '  exec zenity --file-selection --multiple --separator="$(printf \'\\n\')" --title="$title" --file-filter="$zfilter"',
    'fi',
    'if command -v kdialog >/dev/null 2>&1; then',
    '  exec kdialog --getopenfilename --multiple --separate-output "$HOME" "$kfilter" --title "$title"',
    'fi',
    'exit 127',
  ].join("\n");
  return {
    command: "sh",
    args: ["-c", pickerScript, "_", String(plan?.title ?? ""), String(plan?.zenityFilter ?? ""), String(plan?.kdialogFilter ?? "")],
  };
}

export function buildNodePruneOldFilesCommand(dirPath, maxAgeMinutes = 360) {
  const code =
    "import('node:fs').then(async fs=>{const p=await import('node:path');const dir=process.argv[1];const cutoff=Date.now()-(Number(process.argv[2])||360)*60000;if(!fs.existsSync(dir))return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(!e.isFile())continue;const fp=p.join(dir,e.name);try{if(fs.statSync(fp).mtimeMs<cutoff)fs.rmSync(fp,{force:true})}catch{}}})";
  return { command: "node", args: ["-e", code, "--", String(dirPath), String(maxAgeMinutes)] };
}

export function buildNodeWhichBinsCommand(binNames) {
  const code =
    "import('node:fs').then(async fs=>{const p=await import('node:path');const isWin=process.platform==='win32';const dirs=(process.env.PATH||'').split(p.delimiter).filter(Boolean);const exts=isWin?(process.env.PATHEXT||'.EXE;.CMD;.BAT').split(';').filter(Boolean):[''];const out=[];for(const b of process.argv.slice(1)){let ok=false;for(const d of dirs){for(const ex of exts){const cand=p.join(d,b+ex);try{if(fs.statSync(cand).isFile()){ok=true;break}}catch{}}if(ok)break}if(ok)out.push(b)}process.stdout.write(out.join('\\n'));})";
  return { command: "node", args: ["-e", code, "--", ...binNames.map((n) => String(n))] };
}

export function buildMoveToTrashCommand(absTarget, { isWindows = false, isMac = false } = {}) {
  if (isWindows) {
    const winPath = String(absTarget).replace(/\//g, "\\").replace(/'/g, "''");
    const ps = [
      "$ErrorActionPreference = 'Stop'",
      "Add-Type -AssemblyName Microsoft.VisualBasic",
      `$p = '${winPath}'`,
      "if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }",
    ].join("; ");
    return { command: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-Command", ps] };
  }
  if (isMac) {
    const esc = String(absTarget).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return {
      command: "osascript",
      args: ["-e", `tell application "Finder" to delete POSIX file "${esc}"`],
    };
  }
  return { command: "gio", args: ["trash", "--", String(absTarget)] };
}

/**
 * Returns ordered candidate binary paths for `gentle-ai` across Windows, macOS,
 * and Linux so GUI desktop hosts (`herdr.exe` / `herdr-app`) still find `gentle-ai`
 * even when it lives in `~/.pi/gentle-ai/main/...`, `~/.local/bin`, or `~/go/bin`
 * outside the GUI launcher's default `PATH`.
 */
export function resolveGentleAiBinaryCandidates({ homeDir = "", channelCommit = null, isWindows = false } = {}) {
  const cleanHome = normalizeCrossPlatformPath(homeDir);
  const binName = isWindows ? "gentle-ai.exe" : "gentle-ai";
  const out = [];
  const push = (p) => {
    if (p && !out.includes(p)) out.push(p);
  };
  const sha = typeof channelCommit === "string" ? channelCommit.trim().toLowerCase() : "";
  if (cleanHome && /^[0-9a-f]{40}$/.test(sha)) {
    push(`${cleanHome}/.pi/gentle-ai/main/gentle-ai/${sha}/${binName}`);
    if (isWindows) push(`${cleanHome}/.pi/gentle-ai/main/gentle-ai/${sha}/gentle-ai`);
  }
  if (cleanHome) {
    if (isWindows) {
      push(`${cleanHome}/.local/bin/gentle-ai.exe`);
      push(`${cleanHome}/go/bin/gentle-ai.exe`);
      push(`${cleanHome}/.gentle-shell/bin/gentle-ai.exe`);
      push(`${cleanHome}/AppData/Local/Programs/gentle-ai/gentle-ai.exe`);
      push(`${cleanHome}/AppData/Local/Programs/Gentle Shell/gentle-ai.exe`);
      push(`${cleanHome}/AppData/Local/gentle-ai/gentle-ai.exe`);
    } else {
      push(`${cleanHome}/.local/bin/gentle-ai`);
      push(`${cleanHome}/go/bin/gentle-ai`);
      push(`${cleanHome}/.gentle-shell/bin/gentle-ai`);
      push("/usr/local/bin/gentle-ai");
      push("/opt/homebrew/bin/gentle-ai");
    }
  }
  push("gentle-ai");
  return out;
}

const GENTLE_AI_MAIN_SHA_PATH_RE = /\/\.pi\/gentle-ai\/main\/gentle-ai\/([0-9a-f]{40})\//i;

/**
 * Reorders `candidates` with an optional previously resolved binary path without
 * letting a stale `main/gentle-ai/<OLD_SHA>` binary shadow a newer commit from `channel.json`.
 */
export function prioritizeGentleAiCandidates(candidates, cachedBin = null, channelCommit = null) {
  const list = Array.isArray(candidates) ? [...candidates] : [];
  if (typeof cachedBin !== "string" || !cachedBin.trim()) return list;
  const cleanCached = cachedBin.trim();
  const normCached = normalizeCrossPlatformPath(cleanCached);
  const sha = typeof channelCommit === "string" ? channelCommit.trim().toLowerCase() : "";
  const hasChannelSha = /^[0-9a-f]{40}$/.test(sha);
  const cachedShaMatch = GENTLE_AI_MAIN_SHA_PATH_RE.exec(normCached);
  const cachedSha = cachedShaMatch ? cachedShaMatch[1].toLowerCase() : null;

  if (hasChannelSha) {
    // If cached binary points to a different main commit (or a generic fallback when a newer commit exists),
    // keep channel.json's commit-pinned candidates first.
    if (cachedSha && cachedSha !== sha) {
      return list.filter((item) => normalizeCrossPlatformPath(item) !== normCached);
    }
    if (cachedSha === sha) {
      const idx = list.indexOf(cleanCached);
      if (idx > 0) {
        list.splice(idx, 1);
        list.unshift(cleanCached);
      } else if (idx === -1) {
        list.unshift(cleanCached);
      }
      return list;
    }
    // Generic cached path (e.g. bundled or PATH): place right after commit-pinned candidates.
    const filtered = list.filter((item) => item !== cleanCached);
    let insertAt = 0;
    while (insertAt < filtered.length && normalizeCrossPlatformPath(filtered[insertAt]).toLowerCase().includes(`/${sha}/`)) {
      insertAt += 1;
    }
    filtered.splice(insertAt, 0, cleanCached);
    return filtered;
  }

  const idx = list.indexOf(cleanCached);
  if (idx >= 0) list.splice(idx, 1);
  list.unshift(cleanCached);
  return list;
}

export function isBinaryNotFoundError(err) {
  const msg = String(err?.message ?? err ?? "").toLowerCase();
  return (
    msg.includes("program not found")
    || msg.includes("enoent")
    || msg.includes("no such file or directory")
    || msg.includes("cannot find the file")
  );
}

export function formatMissingGentleAiError(err) {
  const raw = String(err?.message ?? err ?? "").trim();
  if (!raw) return "No se pudo consultar gentle-ai.";
  if (isBinaryNotFoundError(raw) && raw.toLowerCase().includes("gentle-ai")) {
    return "gentle-ai no está instalado en este equipo (o no está en el PATH). Instalá Gentle AI para gestionar el modo de revisión desde acá.";
  }
  return raw;
}

/**
 * Discovers bundled Windows `gentle-ai.exe` copies documented in `gentle-pi/docs/windows-enterprise-readiness.md`:
 * - `%LOCALAPPDATA%\gentle-shell\versions\*\node_modules\gentle-pi\.gentle-ai\*\gentle-ai.exe`
 * - `%USERPROFILE%\.gentle-shell-bundle\versions\*\node_modules\gentle-pi\.gentle-ai\*\gentle-ai.exe`
 */
export function buildNodeFindBundledGentleAiCommand(homeDir) {
  const code = `
import('node:fs').then(async (fs) => {
  const path = await import('node:path');
  const home = process.argv[1];
  const localAppData = typeof process.env.LOCALAPPDATA === 'string' && process.env.LOCALAPPDATA.trim()
    ? process.env.LOCALAPPDATA.trim()
    : '';
  const bases = [];
  if (localAppData) bases.push(path.join(localAppData, 'gentle-shell', 'versions'));
  if (home) {
    bases.push(path.join(home, 'AppData', 'Local', 'gentle-shell', 'versions'));
    bases.push(path.join(home, '.gentle-shell-bundle', 'versions'));
  }
  const cmpVerDesc = (a, b) => {
    const pa = String(a).replace(/^v/i, '').split(/[^0-9]+/).map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b).replace(/^v/i, '').split(/[^0-9]+/).map((n) => Number.parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i += 1) {
      const diff = (pb[i] || 0) - (pa[i] || 0);
      if (diff !== 0) return diff;
    }
    return String(b).localeCompare(String(a));
  };
  const seenBase = new Set();
  const hits = [];
  for (const base of bases) {
    const normBase = base.replace(/\\\\/g, '/').toLowerCase();
    if (seenBase.has(normBase)) continue;
    seenBase.add(normBase);
    let vers = [];
    try { vers = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(cmpVerDesc); } catch { continue; }
    for (const v of vers.slice(0, 8)) {
      const gaDir = path.join(base, v, 'node_modules', 'gentle-pi', '.gentle-ai');
      let subs = [];
      try { subs = fs.readdirSync(gaDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(cmpVerDesc); } catch { continue; }
      for (const s of subs.slice(0, 8)) {
        const exe = path.join(gaDir, s, 'gentle-ai.exe');
        try { if (fs.statSync(exe).isFile()) { hits.push(exe.replace(/\\\\/g, '/')); } } catch {}
      }
    }
  }
  if (hits.length > 0) process.stdout.write(hits[0]);
});`.trim();
  return { command: "node", args: ["-e", code, "--", String(homeDir ?? "")] };
}

const DEFAULT_MAX_LOCAL_IMAGE_BYTES = 12 * 1024 * 1024;

/**
 * Encodes local image files (clipboard PNGs or attached images) into base64 payloads
 * via a zero-shell local Node invocation so remote SSH sessions receive real image bytes
 * without relying on unreachable local filesystem paths.
 */
export function buildLocalImagesToBase64Command(images = [], { maxBytes = DEFAULT_MAX_LOCAL_IMAGE_BYTES } = {}) {
  const specs = Array.isArray(images)
    ? images
        .filter((img) => img && typeof img === "object" && typeof img.path === "string" && img.path.trim())
        .slice(0, 12)
        .map((img) => ({
          id: typeof img.id === "string" ? img.id : undefined,
          name: typeof img.name === "string" ? img.name : undefined,
          path: img.path.trim(),
          mimeType: typeof img.mimeType === "string" ? img.mimeType : undefined,
        }))
    : [];
  const cap = Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0
    ? Math.floor(Number(maxBytes))
    : DEFAULT_MAX_LOCAL_IMAGE_BYTES;
  const code = `
import('node:fs').then(async (fs) => {
  const path = await import('node:path');
  const specs = JSON.parse(process.argv[1] || '[]');
  const maxB = Number(process.argv[2]) || ${DEFAULT_MAX_LOCAL_IMAGE_BYTES};
  const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const detectMime = (buf, fp, explicit) => {
    if (Buffer.isBuffer(buf) && buf.length >= 12) {
      if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
      if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
      if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
      if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'image/webp';
    }
    const cleanExp = typeof explicit === 'string' ? explicit.trim().toLowerCase() : '';
    if (allowed.has(cleanExp)) return cleanExp;
    const ext = path.extname(String(fp || '')).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.gif') return 'image/gif';
    return null;
  };
  const encoded = [];
  const failed = [];
  for (const item of specs) {
    try {
      const target = path.resolve(item.path);
      const st = fs.statSync(target);
      if (!st.isFile() || st.size <= 0) {
        failed.push({ id: item.id, name: item.name, reason: 'empty_or_not_file' });
        continue;
      }
      if (st.size > maxB) {
        failed.push({ id: item.id, name: item.name, reason: 'too_large' });
        continue;
      }
      const buf = fs.readFileSync(target);
      const mimeType = detectMime(buf, target, item.mimeType);
      if (!mimeType) {
        failed.push({ id: item.id, name: item.name, reason: 'unsupported_mime' });
        continue;
      }
      const entry = { mimeType, data: buf.toString('base64'), bytes: buf.length };
      if (item.id) entry.id = item.id;
      if (item.name) entry.name = item.name;
      encoded.push(entry);
    } catch (err) {
      failed.push({ id: item.id, name: item.name, reason: String(err && err.code ? err.code : 'read_failed') });
    }
  }
  process.stdout.write(JSON.stringify({ ok: encoded.length > 0, images: encoded, failed }));
});`.trim();
  return { command: "node", args: ["-e", code, "--", JSON.stringify(specs), String(cap)] };
}
