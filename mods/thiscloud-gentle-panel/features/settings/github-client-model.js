/**
 * Pure GitHub API client helpers for `Thiscloud Mod Herdr`:
 * - Parses `gh auth status` (official GitHub CLI session, never touches tokens)
 * - Parses raw HTTP responses from `gh api -i` and `curl -sS -L -i` (status, ETag, rate-limit headers, body)
 * - Manages persistent ETag + TTL cache so opening/switching screens makes 0 unnecessary requests
 *   and `304 Not Modified` responses consume 0 GitHub API quota
 * - Builds clear Rioplatense Spanish diagnostics explaining the 60 vs 5.000 req/h limit
 */

export const GITHUB_API_CACHE_STORAGE_KEY = "thiscloud.githubApiCache.v1";
export const GITHUB_CHANGELOG_CACHE_TTL_MS = 30 * 60 * 1000;
export const GITHUB_AUTH_TTL_MS = 5 * 60 * 1000;
export const GITHUB_MAX_CACHE_ENTRIES = 24;
export const GITHUB_MAX_CACHED_BODY_CHARS = 120 * 1024;
export const GITHUB_LOGIN_COMMAND = "gh auth login --web -h github.com";

/**
 * Parses `gh auth status` output into a normalized auth state.
 */
export function parseGhAuthStatus(stdout = "", stderr = "", exitCode = 1) {
  const combined = `${stdout ?? ""}\n${stderr ?? ""}`;
  if (exitCode === 127 || /\b(?:enoent|not found|no such file)\b/i.test(combined)) {
    return {
      ghInstalled: false,
      loggedIn: false,
      account: null,
      rateLimitPerHour: 60,
      source: "anonymous",
      checkedAt: Date.now(),
    };
  }
  const accountMatch = /Logged in to github\.com(?:\s+as|\s+account)\s+([A-Za-z0-9_.-]+)/i.exec(combined);
  const loggedIn = exitCode === 0 && Boolean(accountMatch);
  return {
    ghInstalled: true,
    loggedIn,
    account: loggedIn ? accountMatch[1] : null,
    rateLimitPerHour: loggedIn ? 5000 : 60,
    source: loggedIn ? "gh" : "anonymous",
    checkedAt: Date.now(),
  };
}

/**
 * Parses combined headers + body emitted by `gh api -i` or `curl -sS -L -i`.
 * Handles chained HTTP redirect blocks by inspecting the final response block.
 */
export function parseHttpResponseWithHeaders(raw = "") {
  if (typeof raw !== "string" || !raw.trim()) {
    return {
      status: 0,
      etag: null,
      rateLimitLimit: null,
      rateLimitRemaining: null,
      rateLimitReset: null,
      isRateLimited: false,
      body: "",
    };
  }

  const normalized = raw.replace(/\r\n/g, "\n");
  let headerBlock = "";
  let body = normalized;

  if (/^HTTP\/\d/i.test(normalized)) {
    let cursor = normalized;
    while (/^HTTP\/\d/i.test(cursor)) {
      const sepIdx = cursor.indexOf("\n\n");
      if (sepIdx === -1) {
        headerBlock = cursor;
        body = "";
        break;
      }
      headerBlock = cursor.slice(0, sepIdx);
      const rest = cursor.slice(sepIdx + 2);
      if (/^HTTP\/\d/i.test(rest)) {
        cursor = rest;
        continue;
      }
      body = rest;
      break;
    }
  } else {
    return {
      status: 0,
      etag: null,
      rateLimitLimit: null,
      rateLimitRemaining: null,
      rateLimitReset: null,
      isRateLimited: /rate limit/i.test(normalized),
      body: normalized,
    };
  }

  const lines = headerBlock.split("\n");
  const statusMatch = /^HTTP\/[0-9.]+\s+(\d{3})\b/i.exec(lines[0] ?? "");
  const status = statusMatch ? Number.parseInt(statusMatch[1], 10) : 0;

  let etag = null;
  let rateLimitLimit = null;
  let rateLimitRemaining = null;
  let rateLimitReset = null;

  for (let i = 1; i < lines.length; i += 1) {
    const colon = lines[i].indexOf(":");
    if (colon <= 0) continue;
    const key = lines[i].slice(0, colon).trim().toLowerCase();
    const val = lines[i].slice(colon + 1).trim();
    if (key === "etag" && val) {
      etag = val;
    } else if (key === "x-ratelimit-limit") {
      const n = Number.parseInt(val, 10);
      if (Number.isFinite(n)) rateLimitLimit = n;
    } else if (key === "x-ratelimit-remaining") {
      const n = Number.parseInt(val, 10);
      if (Number.isFinite(n)) rateLimitRemaining = n;
    } else if (key === "x-ratelimit-reset") {
      const n = Number.parseInt(val, 10);
      if (Number.isFinite(n)) rateLimitReset = n;
    }
  }

  const isRateLimited =
    status === 429 ||
    (status === 403 && (rateLimitRemaining === 0 || /rate limit/i.test(body)));

  return {
    status,
    etag,
    rateLimitLimit,
    rateLimitRemaining,
    rateLimitReset,
    isRateLimited,
    body,
  };
}

/**
 * Checks whether a cached GitHub API entry is still fresh under `ttlMs`.
 */
export function isGithubCacheFresh(entry, ttlMs = GITHUB_CHANGELOG_CACHE_TTL_MS, now = Date.now()) {
  if (!entry || typeof entry !== "object") return false;
  if (typeof entry.body !== "string" || !entry.body.length) return false;
  if (!Number.isFinite(entry.fetchedAt)) return false;
  return now - entry.fetchedAt < ttlMs;
}

/**
 * Compacts oversized GitHub `/compare/` JSON responses by dropping huge `files[]` diffs
 * while preserving `ahead_by` and commit metadata consumed by `parseGitHubCompareNotes`.
 */
export function compactGithubCachedBody(cacheKey, body) {
  if (typeof body !== "string" || !body) return body;
  if (typeof cacheKey !== "string" || !cacheKey.includes("/compare/")) return body;
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.commits)) return body;
    const commits = parsed.commits.slice(-15).map((c) => ({
      sha: typeof c?.sha === "string" ? c.sha : "",
      commit: {
        message: typeof c?.commit?.message === "string" ? c.commit.message.split(/\r?\n/, 1)[0].slice(0, 200) : "",
        author: {
          date: typeof c?.commit?.author?.date === "string" ? c.commit.author.date : null,
        },
      },
    }));
    return JSON.stringify({
      ahead_by: typeof parsed.ahead_by === "number" ? parsed.ahead_by : commits.length,
      commits,
    });
  } catch {
    return body;
  }
}

/**
 * Normalizes and bounds a persisted GitHub API cache map (evicting oldest entries past the cap).
 */
export function upsertGithubCacheEntry(cacheMap, cacheKey, entry, maxEntries = GITHUB_MAX_CACHE_ENTRIES) {
  const next = cacheMap && typeof cacheMap === "object" ? { ...cacheMap } : {};
  if (!cacheKey || !entry || typeof entry.body !== "string") return next;
  const compactedBody = compactGithubCachedBody(cacheKey, entry.body);
  if (compactedBody.length > GITHUB_MAX_CACHED_BODY_CHARS) return next;
  next[cacheKey] = {
    etag: typeof entry.etag === "string" && entry.etag ? entry.etag : null,
    body: compactedBody,
    fetchedAt: Number.isFinite(entry.fetchedAt) ? entry.fetchedAt : Date.now(),
    source: entry.source === "gh" ? "gh" : "anonymous",
  };
  const keys = Object.keys(next);
  if (keys.length > maxEntries) {
    keys
      .sort((a, b) => (next[a]?.fetchedAt ?? 0) - (next[b]?.fetchedAt ?? 0))
      .slice(0, keys.length - maxEntries)
      .forEach((k) => {
        delete next[k];
      });
  }
  return next;
}

/**
 * Formats minutes remaining until GitHub rate-limit reset epoch seconds.
 */
export function formatRateLimitResetMinutes(resetEpochSeconds, nowMs = Date.now()) {
  if (!Number.isFinite(resetEpochSeconds) || resetEpochSeconds <= 0) return null;
  const diffMs = resetEpochSeconds * 1000 - nowMs;
  if (diffMs <= 0) return null;
  const mins = Math.max(1, Math.ceil(diffMs / 60000));
  return mins === 1 ? "1 min" : `${mins} min`;
}

/**
 * Builds a structured Rioplatense Spanish error notice for GitHub changelog/update failures,
 * clearly explaining the 60 req/h (unauthenticated) vs 5.000 req/h (GitHub CLI login) limit.
 */
export function buildGithubErrorNotice({
  productLabel = "este componente",
  rateLimited = false,
  rateLimitReset = null,
  authStatus = null,
  rawError = null,
  nowMs = Date.now(),
} = {}) {
  const loggedIn = Boolean(authStatus?.loggedIn);
  const ghInstalled = authStatus ? authStatus.ghInstalled !== false : true;
  const resetLabel = formatRateLimitResetMinutes(rateLimitReset, nowMs);
  const title = `No se pudieron obtener las notas oficiales de ${productLabel} desde GitHub.`;

  if (!loggedIn) {
    const reason = rateLimited
      ? `Alcanzaste el límite de consultas sin sesión de GitHub (60 por hora por IP)${resetLabel ? ` — se reinicia en ~${resetLabel}` : ""}.`
      : "No tenés sesión iniciada en GitHub CLI y GitHub rechazó o limitó la consulta anónima.";
    return {
      title,
      reason,
      explanation:
        "Sin iniciar sesión, GitHub limita la API pública a 60 requests por hora por IP. Si iniciás sesión con GitHub CLI (gh auth login), pasás a 5.000 requests por hora y además te queda lista la cuenta para futuras integraciones con GitHub.",
      rateLimited: Boolean(rateLimited),
      needsLogin: true,
      ghInstalled,
      loginCommand: GITHUB_LOGIN_COMMAND,
    };
  }

  if (rateLimited) {
    return {
      title,
      reason: `Se alcanzó temporalmente el límite de consultas de tu cuenta de GitHub (5.000/h)${resetLabel ? ` — se reinicia en ~${resetLabel}` : ""}.`,
      explanation:
        "Usamos caché local y ETag (304) para no consumir cuota innecesaria. Probá nuevamente cuando se reinicie la ventana.",
      rateLimited: true,
      needsLogin: false,
      ghInstalled,
      loginCommand: GITHUB_LOGIN_COMMAND,
    };
  }

  return {
    title,
    reason: rawError || "Error de red o respuesta inválida al consultar la API de GitHub.",
    explanation: null,
    rateLimited: false,
    needsLogin: false,
    ghInstalled,
    loginCommand: GITHUB_LOGIN_COMMAND,
  };
}
