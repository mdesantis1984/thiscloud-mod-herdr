#!/usr/bin/env node
/**
 * Fast, read-only local session statistics collector for `Thiscloud Mod Herdr`,
 * mirroring `gentle-pi/lib/stats-collector.ts` so the "Uso -> Estadísticas locales"
 * modal matches Gentle Shell GPUI's exact totals, 30-day daily chart, models,
 * providers, and projects without Herdr's 1 MiB readTextFile cap.
 */

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const DAY_MS = 24 * 60 * 60 * 1000;
const COST_PRECISION = 1e9;
const MAX_CONCURRENCY = 16;
const MONTHS_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function localDayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayUtc(key) {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function shiftDay(key, delta) {
  return new Date(dayUtc(key) + delta * DAY_MS).toISOString().slice(0, 10);
}

export function formatShortDayEs(key) {
  const parts = key.split("-").map(Number);
  if (parts.length !== 3 || !Number.isFinite(parts[1]) || !Number.isFinite(parts[2])) return key;
  return `${parts[2]} ${MONTHS_ES[parts[1] - 1] ?? ""}`.trim();
}

function nonNeg(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
}

function roundCost(v) {
  return Math.round(v * COST_PRECISION) / COST_PRECISION;
}

function formatCompactTokensExact(n) {
  const v = nonNeg(n);
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${m.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (v >= 1_000) {
    const k = v / 1_000;
    return `${k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(v));
}

function formatCostExact(c) {
  const v = nonNeg(c);
  if (v === 0) return "$0";
  return `$${v.toFixed(2)}`;
}

function projectDisplayName(cwd) {
  if (typeof cwd !== "string" || !cwd.trim()) return "Sin proyecto";
  const parts = cwd.trim().replace(/\/+$/, "").split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : cwd.trim();
}

async function listTopLevelSessionFiles(sessionsDirs) {
  const seenReal = new Set();
  const files = [];

  for (const dir of sessionsDirs) {
    if (typeof dir !== "string" || !dir.trim()) continue;
    let realRoot;
    try {
      realRoot = fs.realpathSync(dir.trim());
    } catch {
      continue;
    }
    let projectDirs;
    try {
      projectDirs = await fsp.readdir(realRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of projectDirs) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const subDir = path.join(realRoot, entry.name);
      let children;
      try {
        children = await fsp.readdir(subDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const child of children) {
        if (!child.isFile() || !child.name.endsWith(".jsonl")) continue;
        const full = path.join(subDir, child.name);
        let realFile = full;
        try {
          realFile = fs.realpathSync(full);
        } catch {
          // Keep full path if realpath fails.
        }
        if (seenReal.has(realFile)) continue;
        seenReal.add(realFile);
        files.push(full);
      }
    }
  }
  return files;
}

async function parseSessionFileStream(filePath) {
  return new Promise((resolve) => {
    let sawFirst = false;
    let record = null;
    const stream = fs.createReadStream(filePath, { encoding: "utf8" });
    stream.on("error", () => resolve(null));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on("line", (line) => {
      if (!sawFirst) {
        if (!line.trim()) return;
        sawFirst = true;
        try {
          const header = JSON.parse(line);
          if (header?.type !== "session") return;
          const startedAt = typeof header.timestamp === "string" ? Date.parse(header.timestamp) : NaN;
          record = {
            id: typeof header.id === "string" && header.id ? header.id : path.basename(filePath),
            cwd: typeof header.cwd === "string" ? header.cwd : "",
            startedAt: Number.isFinite(startedAt) ? startedAt : 0,
            messages: [],
          };
        } catch {
          record = null;
        }
        return;
      }
      if (!record || !line.includes('"assistant"')) return;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        return;
      }
      if (!parsed || parsed.type !== "message" || parsed.message?.role !== "assistant") return;
      const u = parsed.message.usage;
      if (!u || typeof u !== "object") return;
      const ts = typeof parsed.timestamp === "string" ? Date.parse(parsed.timestamp) : NaN;
      if (!Number.isFinite(ts)) return;
      const input = nonNeg(u.input);
      const output = nonNeg(u.output);
      const cacheRead = nonNeg(u.cacheRead);
      const cacheWrite = nonNeg(u.cacheWrite);
      const total = typeof u.totalTokens === "number" && Number.isFinite(u.totalTokens) && u.totalTokens >= 0
        ? u.totalTokens
        : input + output + cacheRead + cacheWrite;
      const cost = nonNeg(u.cost?.total ?? u.cost);
      const provider = typeof parsed.message.provider === "string" && parsed.message.provider.trim()
        ? parsed.message.provider.trim()
        : "unknown";
      const model = typeof parsed.message.model === "string" && parsed.message.model.trim()
        ? parsed.message.model.trim()
        : "unknown";
      record.messages.push({ timestamp: ts, provider, model, input, output, cacheRead, cacheWrite, total, cost });
    });
    rl.on("close", () => resolve(record));
    rl.on("error", () => resolve(null));
  });
}

function summarizeRange(records, range, nowMs) {
  const todayKey = localDayKey(nowMs);
  const rangeDays = range === "7d" ? 7 : range === "30d" ? 30 : null;
  const minDayKey = rangeDays ? shiftDay(todayKey, -(rangeDays - 1)) : null;

  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let total = 0;
  let cost = 0;
  let sessions = 0;
  let messages = 0;

  const activeDaySet = new Set();
  const dayTokens = new Map();
  const dayCosts = new Map();
  const modelMap = new Map();
  const providerMap = new Map();
  const projectMap = new Map();

  for (const rec of records) {
    if (!rec || !Array.isArray(rec.messages) || rec.messages.length === 0) continue;
    let sessionMatched = false;
    let sessionMsgs = 0;
    let sessionTokens = 0;
    let sessionCost = 0;

    for (const msg of rec.messages) {
      const dk = localDayKey(msg.timestamp);
      if (minDayKey && dk < minDayKey) continue;
      sessionMatched = true;
      sessionMsgs += 1;
      sessionTokens += msg.total;
      sessionCost += msg.cost;

      messages += 1;
      input += msg.input;
      output += msg.output;
      cacheRead += msg.cacheRead;
      cacheWrite += msg.cacheWrite;
      total += msg.total;
      cost += msg.cost;

      activeDaySet.add(dk);
      dayTokens.set(dk, (dayTokens.get(dk) ?? 0) + msg.total);
      dayCosts.set(dk, (dayCosts.get(dk) ?? 0) + msg.cost);

      const m = modelMap.get(msg.model) ?? { model: msg.model, messages: 0, tokens: 0, cost: 0 };
      m.messages += 1;
      m.tokens += msg.total;
      m.cost += msg.cost;
      modelMap.set(msg.model, m);

      const p = providerMap.get(msg.provider) ?? { provider: msg.provider, messages: 0, tokens: 0, cost: 0 };
      p.messages += 1;
      p.tokens += msg.total;
      p.cost += msg.cost;
      providerMap.set(msg.provider, p);
    }

    if (sessionMatched) {
      sessions += 1;
      const cwd = rec.cwd || "";
      const projKey = cwd || "Sin proyecto";
      const pr = projectMap.get(projKey) ?? {
        project: projectDisplayName(cwd),
        cwd,
        sessions: 0,
        messages: 0,
        tokens: 0,
        cost: 0,
      };
      pr.sessions += 1;
      pr.messages += sessionMsgs;
      pr.tokens += sessionTokens;
      pr.cost += sessionCost;
      projectMap.set(projKey, pr);
    }
  }

  // Build 30-day chart buckets ending today (exact Gentle GPUI "LAST 30 DAYS" window).
  const days30 = [];
  let peakTokens = 0;
  let peakCost = 0;
  for (let i = 29; i >= 0; i -= 1) {
    const key = shiftDay(todayKey, -i);
    const tVal = dayTokens.get(key) ?? 0;
    const cVal = roundCost(dayCosts.get(key) ?? 0);
    if (tVal > peakTokens) peakTokens = tVal;
    if (cVal > peakCost) peakCost = cVal;
    days30.push({
      dayKey: key,
      shortLabel: formatShortDayEs(key),
      tokens: tVal,
      tokensLabel: formatCompactTokensExact(tVal),
      cost: cVal,
      costLabel: formatCostExact(cVal),
    });
  }

  const models = [...modelMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.cost - a.cost)
    .map((m) => ({
      model: m.model,
      messages: m.messages,
      tokens: m.tokens,
      tokensLabel: formatCompactTokensExact(m.tokens),
      cost: roundCost(m.cost),
      costLabel: formatCostExact(m.cost),
      share: total > 0 ? Math.round((m.tokens / total) * 100) : 0,
      shareLabel: `${total > 0 ? Math.round((m.tokens / total) * 100) : 0}%`,
    }));

  const providers = [...providerMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.cost - a.cost)
    .map((p) => ({
      provider: p.provider,
      messages: p.messages,
      tokens: p.tokens,
      tokensLabel: formatCompactTokensExact(p.tokens),
      cost: roundCost(p.cost),
      costLabel: formatCostExact(p.cost),
      share: total > 0 ? Math.round((p.tokens / total) * 100) : 0,
      shareLabel: `${total > 0 ? Math.round((p.tokens / total) * 100) : 0}%`,
    }));

  const projects = [...projectMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions)
    .map((pr) => ({
      project: pr.project,
      cwd: pr.cwd,
      sessions: pr.sessions,
      messages: pr.messages,
      tokens: pr.tokens,
      tokensLabel: formatCompactTokensExact(pr.tokens),
      cost: roundCost(pr.cost),
      costLabel: formatCostExact(pr.cost),
    }));

  return {
    sessions,
    messages,
    activeDays: activeDaySet.size,
    totalTokens: total,
    totalTokensLabel: formatCompactTokensExact(total),
    inputLabel: formatCompactTokensExact(input),
    outputLabel: formatCompactTokensExact(output),
    cacheReadLabel: formatCompactTokensExact(cacheRead),
    cacheWriteLabel: formatCompactTokensExact(cacheWrite),
    cost: roundCost(cost),
    costLabel: formatCostExact(cost),
    last30Days: {
      days: days30,
      startLabel: days30[0]?.shortLabel ?? "",
      endLabel: days30[days30.length - 1]?.shortLabel ?? "",
      peakTokens,
      peakTokensLabel: `peak ${formatCompactTokensExact(peakTokens)}`,
      peakCost,
      peakCostLabel: `peak ${formatCostExact(peakCost)}`,
    },
    models,
    providers,
    projects,
  };
}

export async function collectLocalStatsForDirs(sessionsDirs, nowMs = Date.now()) {
  const files = await listTopLevelSessionFiles(sessionsDirs);
  const records = [];
  let cursor = 0;

  async function worker() {
    while (cursor < files.length) {
      const idx = cursor++;
      const rec = await parseSessionFileStream(files[idx]);
      if (rec && rec.messages.length > 0) records.push(rec);
    }
  }

  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, Math.max(1, files.length)) }, () => worker());
  await Promise.all(workers);

  return {
    scannedFiles: files.length,
    sourceLabel: "Desde Gentle Shell",
    ranges: {
      all: summarizeRange(records, "all", nowMs),
      "30d": summarizeRange(records, "30d", nowMs),
      "7d": summarizeRange(records, "7d", nowMs),
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const dirs = process.argv.slice(2).filter(Boolean);
  collectLocalStatsForDirs(dirs)
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch((err) => {
      process.stderr.write(`${String(err?.message ?? err)}\n`);
      process.exit(1);
    });
}
