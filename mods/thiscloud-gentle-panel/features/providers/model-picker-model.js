/**
 * Pure model catalog parsing, filtering, provider grouping, and formatting helpers
 * for the Herdr Composer Model Picker popover (Gentle Shell GPUI parity).
 */

import { formatFriendlyModelName } from "../composer/composer-model.js";

export function splitQualifiedModel(raw) {
  if (typeof raw !== "string" || !raw.trim()) return { provider: "", id: "" };
  const trimmed = raw.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx <= 0) return { provider: "", id: trimmed };
  return {
    provider: trimmed.slice(0, slashIdx).trim(),
    id: trimmed.slice(slashIdx + 1).trim(),
  };
}

export function resolveProviderColor(provider, t = {}) {
  const key = typeof provider === "string" ? provider.trim().toLowerCase() : "";
  if (key.includes("agy") || key.includes("google") || key.includes("gemini") || key.includes("agent-bridge")) {
    return t.working ?? t.ansi3 ?? "#eab308";
  }
  if (key.includes("anthropic") || key.includes("claude")) {
    return "#e59967";
  }
  if (key.includes("openai") || key.includes("codex") || key.includes("gpt")) {
    return t.done ?? t.ansi2 ?? "#4ade80";
  }
  if (key.includes("opencode") || key.includes("deepseek") || key.includes("qwen")) {
    return t.ansi6 ?? "#38bdf8";
  }
  if (key.includes("xai") || key.includes("grok") || key.includes("mistral")) {
    return t.ansi5 ?? "#c084fc";
  }
  return t.accent ?? "#f4a8b8";
}

export function formatContextWindowBadge(contextWindow) {
  const n = Number(contextWindow);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 950_000) {
    const millions = Math.round((n / 1_000_000) * 10) / 10;
    return `${millions}M`;
  }
  if (n >= 1_000) {
    return `${Math.round(n / 1_000)}k`;
  }
  return String(Math.round(n));
}

export function isSentinelUnknownModel(provider, id) {
  const p = typeof provider === "string" ? provider.trim().toLowerCase() : "";
  const m = typeof id === "string" ? id.trim().toLowerCase() : "";
  return p === "unknown" || m === "unknown";
}

export function normalizeModelEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const provider = typeof raw.provider === "string" ? raw.provider.trim() : "";
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!provider || !id || isSentinelUnknownModel(provider, id)) return null;
  const name = typeof raw.name === "string" && raw.name.trim()
    ? raw.name.trim()
    : formatFriendlyModelName(id);
  const contextWindow = Number.isFinite(Number(raw.contextWindow)) && Number(raw.contextWindow) > 0
    ? Math.round(Number(raw.contextWindow))
    : null;
  return {
    provider,
    id,
    qualifiedId: `${provider}/${id}`,
    name,
    contextWindow,
    contextBadge: formatContextWindowBadge(contextWindow),
    reasoning: Boolean(raw.reasoning),
  };
}

export function parseModelsCatalog(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.models)) return null;
  const seen = new Set();
  const models = [];
  for (const entry of parsed.models) {
    const norm = normalizeModelEntry(entry);
    if (!norm) continue;
    if (seen.has(norm.qualifiedId)) continue;
    seen.add(norm.qualifiedId);
    models.push(norm);
  }
  const rawCurrent = parsed.current && typeof parsed.current === "object"
    ? {
        provider: typeof parsed.current.provider === "string" ? parsed.current.provider.trim() : "",
        id: typeof parsed.current.id === "string" ? parsed.current.id.trim() : "",
        name: typeof parsed.current.name === "string" ? parsed.current.name.trim() : "",
      }
    : null;
  const current = rawCurrent && !isSentinelUnknownModel(rawCurrent.provider, rawCurrent.id)
    ? rawCurrent
    : null;
  return {
    sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : "",
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    current,
    models,
  };
}

/**
 * Builds a usable fallback catalog from the active session snapshot + saved profiles
 * when the live `thiscloud-models/<slug>.json` catalog is not yet present on disk.
 */
export function buildFallbackModelsCatalog(snapshot, profilesDoc = null) {
  const seen = new Set();
  const models = [];
  const addQualified = (qualified, contextWindow = null, reasoning = false) => {
    const { provider, id } = splitQualifiedModel(qualified);
    if (!provider || !id) return;
    const key = `${provider}/${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const norm = normalizeModelEntry({ provider, id, contextWindow, reasoning });
    if (norm) models.push(norm);
  };

  const snapProvider = typeof snapshot?.model?.provider === "string" ? snapshot.model.provider.trim() : "";
  const snapId = typeof snapshot?.model?.id === "string" ? snapshot.model.id.trim() : "";
  if (snapProvider && snapId) {
    addQualified(
      `${snapProvider}/${snapId}`,
      snapshot?.context?.window ?? null,
      Boolean(snapshot?.model?.effort && snapshot.model.effort !== "off"),
    );
  }

  const snapProfiles = Array.isArray(snapshot?.profiles?.items) ? snapshot.profiles.items : [];
  for (const item of snapProfiles) {
    if (item?.orchestrator?.model) {
      addQualified(
        item.orchestrator.model,
        null,
        Boolean(item.orchestrator.thinking && item.orchestrator.thinking !== "off" && item.orchestrator.thinking !== "inherit"),
      );
    }
    if (Array.isArray(item?.roles)) {
      for (const role of item.roles) {
        if (role?.model && role.model !== "inherit") {
          addQualified(
            role.model,
            null,
            Boolean(role.thinking && role.thinking !== "off" && role.thinking !== "inherit"),
          );
        }
      }
    }
  }

  const profiles = profilesDoc?.profiles && typeof profilesDoc.profiles === "object"
    ? profilesDoc.profiles
    : {};
  for (const profile of Object.values(profiles)) {
    if (!profile || typeof profile !== "object") continue;
    for (const roleCfg of Object.values(profile)) {
      if (roleCfg && typeof roleCfg === "object" && typeof roleCfg.model === "string") {
        addQualified(roleCfg.model, null, Boolean(roleCfg.thinking && roleCfg.thinking !== "off"));
      }
    }
  }
  return models;
}

export function filterModelsForPicker(models, query) {
  const list = Array.isArray(models) ? models : [];
  const cleanQuery = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!cleanQuery) return list;
  const terms = cleanQuery.split(/\s+/).filter(Boolean);
  return list.filter((m) => {
    const haystack = `${m.name} ${m.id} ${m.provider} ${m.qualifiedId}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

/**
 * Groups models into Gentle GPUI's exact picker layout:
 * - Without search query: active model pinned in its own top provider section,
 *   followed by all remaining models grouped alphabetically by provider.
 * - With search query: matching models grouped by provider.
 */
export function buildModelPickerSections(models, { currentProvider = "", currentModelId = "", query = "" } = {}) {
  const normalized = (Array.isArray(models) ? models : [])
    .map((m) => (m?.qualifiedId ? m : normalizeModelEntry(m)))
    .filter(Boolean);

  const filtered = filterModelsForPicker(normalized, query);
  const cleanQuery = typeof query === "string" ? query.trim() : "";
  const activeKey = currentProvider && currentModelId
    ? `${currentProvider.trim()}/${currentModelId.trim()}`
    : "";

  const sections = [];
  const flatItems = [];
  const pushItem = (section, model, isActive) => {
    const item = {
      ...model,
      isActive,
      flatIndex: flatItems.length,
    };
    section.items.push(item);
    flatItems.push(item);
  };

  let remaining = filtered;
  if (!cleanQuery && activeKey) {
    const activeModel = filtered.find((m) => m.qualifiedId === activeKey);
    if (activeModel) {
      const pinnedSection = {
        key: `pinned:${activeModel.provider}`,
        provider: activeModel.provider,
        label: activeModel.provider.toUpperCase(),
        pinned: true,
        items: [],
      };
      pushItem(pinnedSection, activeModel, true);
      sections.push(pinnedSection);
      remaining = filtered.filter((m) => m.qualifiedId !== activeKey);
    }
  }

  const byProvider = new Map();
  for (const model of remaining) {
    const prov = model.provider;
    if (!byProvider.has(prov)) byProvider.set(prov, []);
    byProvider.get(prov).push(model);
  }

  const sortedProviders = Array.from(byProvider.keys()).sort((a, b) => a.localeCompare(b));
  for (const prov of sortedProviders) {
    const section = {
      key: `provider:${prov}`,
      provider: prov,
      label: prov.toUpperCase(),
      pinned: false,
      items: [],
    };
    for (const model of byProvider.get(prov)) {
      pushItem(section, model, Boolean(activeKey && model.qualifiedId === activeKey));
    }
    if (section.items.length > 0) {
      sections.push(section);
    }
  }

  return { sections, flatItems, totalCount: normalized.length };
}
