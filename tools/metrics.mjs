#!/usr/bin/env node
/**
 * Tracks GitHub downloads, traffic (views, clones, referrers), stars, and
 * Herdr Gallery indexing status for `Thiscloud Mod Herdr`.
 *
 * Persists daily snapshots into a JSONL history file so GitHub's rolling
 * 14-day traffic window is preserved over time.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_REPO = "mdesantis1984/thiscloud-mod-herdr";
export const GALLERY_LAYOUTS_URL = "https://assets.herdr.dev/layouts/index.json";
export const GALLERY_MODS_URL = "https://assets.herdr.dev/mods/index.json";
export const GALLERY_INDEX_URL = GALLERY_LAYOUTS_URL;

const SLUG_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;

export function validateRepoSlug(repoSlug) {
  const parts = String(repoSlug || "").split("/");
  if (parts.length !== 2) {
    throw new Error(`Invalid GitHub repository slug: ${repoSlug}`);
  }
  const [owner, name] = parts;
  if (
    !SLUG_SEGMENT_RE.test(owner) ||
    !SLUG_SEGMENT_RE.test(name) ||
    owner === "." ||
    owner === ".." ||
    name === "." ||
    name === ".."
  ) {
    throw new Error(`Invalid GitHub repository slug: ${repoSlug}`);
  }
  return { owner, name };
}

const PLATFORM_PATTERNS = [
  { key: "windows-amd64", test: /windows-amd64/i },
  { key: "linux-amd64", test: /linux-amd64/i },
  { key: "linux-arm64", test: /linux-arm64/i },
  { key: "darwin-arm64", test: /darwin-arm64/i },
];

export function defaultHistoryPath(env = process.env, platform = process.platform) {
  if (env.TMH_METRICS_HISTORY) return path.resolve(env.TMH_METRICS_HISTORY);
  if (platform === "win32") {
    const base = env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "thiscloud-mod-herdr", "metrics-history.jsonl");
  }
  if (platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "thiscloud-mod-herdr", "metrics-history.jsonl");
  }
  const base = env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(base, "thiscloud-mod-herdr", "metrics-history.jsonl");
}

function classifyPlatform(assetName) {
  for (const entry of PLATFORM_PATTERNS) {
    if (entry.test.test(assetName)) return entry.key;
  }
  return null;
}

export function aggregateReleases(releases = []) {
  const byPlatform = {
    "windows-amd64": 0,
    "linux-amd64": 0,
    "linux-arm64": 0,
    "darwin-arm64": 0,
  };
  let totalInstallerDownloads = 0;
  let totalAssetDownloads = 0;
  const byRelease = [];

  for (const rel of releases) {
    const assets = Array.isArray(rel?.assets) ? rel.assets : [];
    let installerDownloads = 0;
    let assetDownloads = 0;
    for (const asset of assets) {
      const count = Number(asset?.download_count || 0);
      assetDownloads += count;
      const name = String(asset?.name || "");
      const plat = classifyPlatform(name);
      if (plat) {
        byPlatform[plat] += count;
        installerDownloads += count;
      } else if (/installer/i.test(name)) {
        installerDownloads += count;
      }
    }
    totalInstallerDownloads += installerDownloads;
    totalAssetDownloads += assetDownloads;
    byRelease.push({
      tag: String(rel?.tag_name || ""),
      publishedAt: String(rel?.published_at || ""),
      installerDownloads,
      assetDownloads,
    });
  }

  return {
    releaseCount: releases.length,
    latestTag: byRelease[0]?.tag || null,
    totalInstallerDownloads,
    totalAssetDownloads,
    byPlatform,
    byRelease,
  };
}

export function findGalleryEntry(galleryIndex, fullName = DEFAULT_REPO, kind = "layouts") {
  const entries = Array.isArray(galleryIndex?.[kind])
    ? galleryIndex[kind]
    : Array.isArray(galleryIndex?.layouts)
      ? galleryIndex.layouts
      : Array.isArray(galleryIndex?.mods)
        ? galleryIndex.mods
        : [];
  const target = String(fullName || "").toLowerCase();
  const idx = entries.findIndex((item) => String(item?.fullName || "").toLowerCase() === target);
  if (idx < 0) {
    return {
      listed: false,
      rank: null,
      totalEntries: entries.length,
      totalLayouts: entries.length,
      generatedAt: galleryIndex?.generatedAt || null,
      name: null,
      path: null,
      previewApproved: false,
      indexedStars: null,
    };
  }
  const entry = entries[idx];
  return {
    listed: true,
    rank: idx + 1,
    totalEntries: entries.length,
    totalLayouts: entries.length,
    generatedAt: galleryIndex?.generatedAt || null,
    name: entry.name || null,
    path: typeof entry.path === "string" ? entry.path : "",
    previewApproved: Boolean(entry.previewUrl && String(entry.previewUrl).startsWith("https://assets.herdr.dev/previews/")),
    indexedStars: typeof entry.stars === "number" ? entry.stars : null,
  };
}

export function summarizeSnapshot({
  capturedAt = new Date().toISOString(),
  repo = {},
  releases = [],
  views = null,
  clones = null,
  referrers = null,
  galleryIndex = null,
  galleryLayoutsIndex = null,
  galleryModsIndex = null,
}) {
  const iso = String(capturedAt);
  const date = iso.slice(0, 10);
  const fullName = String(repo.full_name || DEFAULT_REPO);
  const downloads = aggregateReleases(releases);
  const layoutsIdx = galleryLayoutsIndex || galleryIndex;
  const layouts = layoutsIdx ? findGalleryEntry(layoutsIdx, fullName, "layouts") : null;
  const mods = galleryModsIndex ? findGalleryEntry(galleryModsIndex, fullName, "mods") : null;
  const gallery = layouts || mods ? { layouts, mods } : null;
  const topReferrers = Array.isArray(referrers)
    ? referrers.slice(0, 10).map((r) => ({
        referrer: String(r.referrer || ""),
        count: Number(r.count || 0),
        uniques: Number(r.uniques || 0),
      }))
    : [];

  return {
    date,
    capturedAt: iso,
    repo: {
      fullName,
      stars: Number(repo.stargazers_count || 0),
      forks: Number(repo.forks_count || 0),
      watchers: Number(repo.subscribers_count || 0),
      openIssues: Number(repo.open_issues_count || 0),
      topics: Array.isArray(repo.topics) ? repo.topics : [],
    },
    downloads,
    traffic: {
      available: Boolean(views || clones),
      viewsCount: views ? Number(views.count || 0) : null,
      viewsUniques: views ? Number(views.uniques || 0) : null,
      clonesCount: clones ? Number(clones.count || 0) : null,
      clonesUniques: clones ? Number(clones.uniques || 0) : null,
      referrers: topReferrers,
    },
    gallery,
  };
}

export function computeDeltas(current, previous) {
  if (!previous) return null;
  const diff = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : null);
  return {
    sinceDate: previous.date || null,
    stars: diff(current.repo?.stars, previous.repo?.stars),
    forks: diff(current.repo?.forks, previous.repo?.forks),
    watchers: diff(current.repo?.watchers, previous.repo?.watchers),
    installerDownloads: diff(current.downloads?.totalInstallerDownloads, previous.downloads?.totalInstallerDownloads),
    assetDownloads: diff(current.downloads?.totalAssetDownloads, previous.downloads?.totalAssetDownloads),
    viewsUniques: diff(current.traffic?.viewsUniques, previous.traffic?.viewsUniques),
    clonesUniques: diff(current.traffic?.clonesUniques, previous.traffic?.clonesUniques),
  };
}

export function readHistory(historyPath) {
  if (!fs.existsSync(historyPath)) return [];
  const raw = fs.readFileSync(historyPath, "utf8");
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export function recordSnapshot(historyPath, snapshot) {
  const entries = readHistory(historyPath);
  const priorDays = entries.filter((item) => item.date !== snapshot.date);
  const previous = priorDays.length > 0 ? priorDays[priorDays.length - 1] : null;
  const next = [...priorDays, snapshot].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  const serialized = `${next.map((item) => JSON.stringify(item)).join("\n")}\n`;
  fs.writeFileSync(historyPath, serialized, "utf8");

  return { previous, historyCount: next.length };
}

function formatSigned(value) {
  if (typeof value !== "number") return "n/a";
  return value >= 0 ? `+${value}` : String(value);
}

export function formatTextReport(snapshot, delta) {
  const since = delta?.sinceDate ? ` since ${delta.sinceDate}` : "";
  const fmt = (val, d) => (delta && typeof d === "number" ? `${val} (${formatSigned(d)}${since})` : String(val));
  const lines = [
    `=== ${snapshot.repo.fullName} — Metrics (${snapshot.date}) ===`,
    `Stars:               ${fmt(snapshot.repo.stars, delta?.stars)}`,
    `Forks:               ${fmt(snapshot.repo.forks, delta?.forks)}`,
    `Watchers:            ${fmt(snapshot.repo.watchers, delta?.watchers)}`,
    `Installer Downloads: ${fmt(snapshot.downloads.totalInstallerDownloads, delta?.installerDownloads)}`,
    `Total Asset DLs:     ${fmt(snapshot.downloads.totalAssetDownloads, delta?.assetDownloads)}`,
    `By OS:               win=${snapshot.downloads.byPlatform["windows-amd64"]} | linux-x64=${snapshot.downloads.byPlatform["linux-amd64"]} | linux-arm64=${snapshot.downloads.byPlatform["linux-arm64"]} | mac-arm64=${snapshot.downloads.byPlatform["darwin-arm64"]}`,
  ];

  if (snapshot.traffic.available) {
    lines.push(
      `Traffic 14d Views:   ${snapshot.traffic.viewsCount} total / ${fmt(snapshot.traffic.viewsUniques, delta?.viewsUniques)} uniques`,
      `Traffic 14d Clones:  ${snapshot.traffic.clonesCount} total / ${fmt(snapshot.traffic.clonesUniques, delta?.clonesUniques)} uniques`,
    );
    if (snapshot.traffic.referrers.length > 0) {
      const refs = snapshot.traffic.referrers
        .map((r) => `${r.referrer} (${r.uniques}u/${r.count})`)
        .join(", ");
      lines.push(`Top Referrers:       ${refs}`);
    }
  } else {
    lines.push("Traffic 14d:         unavailable (requires repo push scope)");
  }

  if (snapshot.gallery) {
    const formatHub = (label, hub, unit) => {
      if (!hub) return;
      const total = hub.totalEntries ?? hub.totalLayouts ?? 0;
      const updated = hub.generatedAt ? `, index=${hub.generatedAt.slice(0, 16)}Z` : "";
      if (hub.listed) {
        lines.push(
          `${label.padEnd(20)} LISTED (#${hub.rank}/${total}, preview=${hub.previewApproved ? "approved" : "pending"}, path=${hub.path || "/"}${updated})`,
        );
      } else {
        lines.push(`${label.padEnd(20)} not yet indexed (${total} ${unit}${updated})`);
      }
    };
    if ("mods" in snapshot.gallery || "layouts" in snapshot.gallery) {
      formatHub("Herdr Mods Hub:", snapshot.gallery.mods, "mods");
      formatHub("Herdr Layouts Hub:", snapshot.gallery.layouts, "layouts");
    } else {
      formatHub("Herdr Layouts Hub:", snapshot.gallery, "layouts");
    }
  }

  const recentReleases = snapshot.downloads.byRelease.filter((r) => r.assetDownloads > 0).slice(0, 5);
  if (recentReleases.length > 0) {
    lines.push("Recent Releases:");
    for (const rel of recentReleases) {
      lines.push(`  - ${rel.tag} (${rel.publishedAt.slice(0, 10)}): ${rel.installerDownloads} installers / ${rel.assetDownloads} assets`);
    }
  }

  return lines.join("\n");
}

export function formatMarkdownReport(snapshot, delta) {
  const rows = [
    `| Metric | Current | Delta (${delta?.sinceDate || "baseline"}) |`,
    "| --- | ---: | ---: |",
    `| Stars | ${snapshot.repo.stars} | ${formatSigned(delta?.stars)} |`,
    `| Forks | ${snapshot.repo.forks} | ${formatSigned(delta?.forks)} |`,
    `| Installer downloads | ${snapshot.downloads.totalInstallerDownloads} | ${formatSigned(delta?.installerDownloads)} |`,
    `| Total asset downloads | ${snapshot.downloads.totalAssetDownloads} | ${formatSigned(delta?.assetDownloads)} |`,
  ];
  if (snapshot.traffic.available) {
    rows.push(
      `| 14d unique views | ${snapshot.traffic.viewsUniques} | ${formatSigned(delta?.viewsUniques)} |`,
      `| 14d unique clones | ${snapshot.traffic.clonesUniques} | ${formatSigned(delta?.clonesUniques)} |`,
    );
  }
  return rows.join("\n");
}

function githubHttpsGet(apiPath, token) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: "api.github.com",
        port: 443,
        method: "GET",
        path: apiPath,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "User-Agent": "thiscloud-mod-herdr-metrics",
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve({ ok: true, status: res.statusCode, data: JSON.parse(body) });
            } catch (parseErr) {
              reject(parseErr);
            }
          } else {
            resolve({ ok: false, status: res.statusCode || 0, data: null });
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function fetchGitHubJson(owner, name, suffix, { paginate = false, allowError = false } = {}) {
  const safeOwner = encodeURIComponent(owner);
  const safeName = encodeURIComponent(name);
  const endpoint = `repos/${safeOwner}/${safeName}${suffix}`;
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token && !paginate) {
    const res = await githubHttpsGet(`/${endpoint}`, token);
    if (res.ok) return res.data;
    if (allowError) return null;
    throw new Error(`GitHub API ${endpoint} failed with HTTP ${res.status}`);
  }

  try {
    const args = ["api", ...(paginate ? ["--paginate"] : []), endpoint];
    const out = execFileSync("gh", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(out);
  } catch (err) {
    if (allowError) return null;
    throw err;
  }
}

async function fetchGalleryLayoutsIndex() {
  try {
    const res = await fetch(GALLERY_LAYOUTS_URL, {
      headers: { "User-Agent": "thiscloud-mod-herdr-metrics" },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

async function fetchGalleryModsIndex() {
  try {
    const res = await fetch(GALLERY_MODS_URL, {
      headers: { "User-Agent": "thiscloud-mod-herdr-metrics" },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

function parseArgs(argv) {
  const opts = {
    repo: DEFAULT_REPO,
    historyPath: defaultHistoryPath(),
    save: false,
    format: "text",
    checkGallery: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--save") opts.save = true;
    else if (arg === "--json") opts.format = "json";
    else if (arg === "--markdown") opts.format = "markdown";
    else if (arg === "--no-gallery") opts.checkGallery = false;
    else if (arg === "--repo" && argv[i + 1]) {
      opts.repo = argv[i + 1];
      i += 1;
    } else if (arg === "--history" && argv[i + 1]) {
      opts.historyPath = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return opts;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const { owner, name } = validateRepoSlug(opts.repo);
  const [repo, releases, views, clones, referrers, galleryLayoutsIndex, galleryModsIndex] = await Promise.all([
    fetchGitHubJson(owner, name, ""),
    fetchGitHubJson(owner, name, "/releases", { paginate: true }),
    fetchGitHubJson(owner, name, "/traffic/views", { allowError: true }),
    fetchGitHubJson(owner, name, "/traffic/clones", { allowError: true }),
    fetchGitHubJson(owner, name, "/traffic/popular/referrers", { allowError: true }),
    opts.checkGallery ? fetchGalleryLayoutsIndex() : Promise.resolve(null),
    opts.checkGallery ? fetchGalleryModsIndex() : Promise.resolve(null),
  ]);

  const snapshot = summarizeSnapshot({
    repo,
    releases,
    views,
    clones,
    referrers,
    galleryLayoutsIndex,
    galleryModsIndex,
  });
  let previous = null;
  if (opts.save) {
    const res = recordSnapshot(opts.historyPath, snapshot);
    previous = res.previous;
  } else {
    const entries = readHistory(opts.historyPath).filter((item) => item.date !== snapshot.date);
    previous = entries.length > 0 ? entries[entries.length - 1] : null;
  }
  const delta = computeDeltas(snapshot, previous);

  if (opts.format === "json") {
    console.log(JSON.stringify({ snapshot, delta, historyPath: opts.save ? opts.historyPath : null }, null, 2));
  } else if (opts.format === "markdown") {
    console.log(formatMarkdownReport(snapshot, delta));
  } else {
    console.log(formatTextReport(snapshot, delta));
    if (opts.save) {
      console.log(`Snapshot saved to: ${opts.historyPath}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
