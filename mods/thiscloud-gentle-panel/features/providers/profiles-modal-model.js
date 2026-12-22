/**
 * Pure lossless parser, serializer, CRUD operations, and diff helpers for
 * `~/.gentle-shell/gentle-ai/profiles.json` (Gentle Shell GPUI Profiles parity).
 */

import { formatFriendlyModelName } from "../composer/composer-model.js";
import { resolveProviderColor, splitQualifiedModel } from "./model-picker-model.js";

export const PROFILES_SCHEMA_KIND = "gentle-pi.agent_model_profiles";

export const KNOWN_GENTLE_ROLES = [
  "orchestrator",
  "gentle-ai-explore",
  "gentle-ai-worker",
  "gentle-ai-verify",
  "review-readability",
  "review-reliability",
  "review-resilience",
  "review-risk",
  "review-validator",
  "review-refuter",
  "jd-judge-a",
  "jd-judge-b",
  "jd-fix-agent",
  "voice-ai",
];

export const PROFILE_EFFORT_OPTIONS = [
  { id: "inherit", label: "heredar" },
  { id: "off", label: "off" },
  { id: "minimal", label: "minimal" },
  { id: "low", label: "low" },
  { id: "medium", label: "medium" },
  { id: "high", label: "high" },
  { id: "xhigh", label: "xhigh" },
];

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

export function resolveProfilesJsonPath(agentDir, fallbackHome = "") {
  const cleanAgent = typeof agentDir === "string" ? agentDir.trim().replace(/\/+$/, "") : "";
  if (cleanAgent) {
    const parent = cleanAgent.replace(/\/[^/]+$/, "");
    if (parent && parent !== cleanAgent) {
      return `${parent}/gentle-ai/profiles.json`;
    }
  }
  const cleanHome = typeof fallbackHome === "string" ? fallbackHome.trim().replace(/\/+$/, "") : "";
  if (cleanHome) {
    return `${cleanHome}/.gentle-shell/gentle-ai/profiles.json`;
  }
  return "";
}

export function isValidProfileName(name) {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (UNSAFE_KEYS.has(trimmed)) return false;
  if (CONTROL_CHAR_PATTERN.test(trimmed)) return false;
  if (trimmed.includes("/") || trimmed.includes("\\")) return false;
  return true;
}

/**
 * Parses `profiles.json` while preserving the full original JSON document (`rawDoc`),
 * including `kind`, `version`, `workflow`, and any unknown keys at any nesting level.
 */
export function parseProfilesDocument(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return {
      ok: true,
      isNewFile: true,
      doc: {
        rawDoc: {
          kind: PROFILES_SCHEMA_KIND,
          version: 1,
          profiles: {},
          active: null,
          workflow: {},
        },
        profiles: {},
        active: null,
        workflow: {},
      },
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return { ok: false, error: `invalid_json:${String(err?.message ?? err)}`, doc: null };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "invalid_root", doc: null };
  }

  const rawProfiles = parsed.profiles && typeof parsed.profiles === "object" && !Array.isArray(parsed.profiles)
    ? parsed.profiles
    : {};
  const profiles = {};
  for (const [profileName, roles] of Object.entries(rawProfiles)) {
    if (UNSAFE_KEYS.has(profileName)) continue;
    if (!roles || typeof roles !== "object" || Array.isArray(roles)) continue;
    const roleMap = {};
    for (const [roleName, cfg] of Object.entries(roles)) {
      if (UNSAFE_KEYS.has(roleName)) continue;
      if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) {
        roleMap[roleName] = cloneJson(cfg);
      }
    }
    profiles[profileName] = roleMap;
  }

  const workflow = parsed.workflow && typeof parsed.workflow === "object" && !Array.isArray(parsed.workflow)
    ? cloneJson(parsed.workflow)
    : {};
  const active = typeof parsed.active === "string" && parsed.active.trim() ? parsed.active.trim() : null;

  return {
    ok: true,
    isNewFile: false,
    doc: {
      rawDoc: cloneJson(parsed),
      profiles,
      active,
      workflow,
    },
  };
}

/**
 * Losslessly serializes a parsed & edited profiles document back into `profiles.json`
 * text, preserving all unknown top-level keys, `kind`, `version`, `workflow`, and
 * unknown per-role fields.
 */
export function serializeProfilesDocument(doc) {
  if (!doc || typeof doc !== "object") {
    throw new Error("Invalid profiles document");
  }
  const base = doc.rawDoc && typeof doc.rawDoc === "object" && !Array.isArray(doc.rawDoc)
    ? cloneJson(doc.rawDoc)
    : { kind: PROFILES_SCHEMA_KIND, version: 1 };

  if (!base.kind) base.kind = PROFILES_SCHEMA_KIND;
  if (typeof base.version !== "number") base.version = 1;

  base.profiles = cloneJson(doc.profiles ?? {});

  if (typeof doc.active === "string" && doc.active.trim()) {
    base.active = doc.active.trim();
  } else if ("active" in base) {
    delete base.active;
  }

  if (doc.workflow && typeof doc.workflow === "object" && Object.keys(doc.workflow).length > 0) {
    base.workflow = cloneJson(doc.workflow);
  } else if ("workflow" in base && (!doc.workflow || Object.keys(doc.workflow).length === 0)) {
    delete base.workflow;
  }

  return `${JSON.stringify(base, null, 2)}\n`;
}

export function listProfileNames(doc) {
  const profiles = doc?.profiles && typeof doc.profiles === "object" ? doc.profiles : {};
  return Object.keys(profiles);
}

export function collectProfileRoleNames(doc, profileName) {
  const profile = doc?.profiles?.[profileName] ?? {};
  const seen = new Set(["orchestrator"]);
  const ordered = ["orchestrator"];

  for (const role of KNOWN_GENTLE_ROLES) {
    if (!seen.has(role)) {
      seen.add(role);
      ordered.push(role);
    }
  }
  for (const role of Object.keys(profile)) {
    if (!seen.has(role) && !UNSAFE_KEYS.has(role)) {
      seen.add(role);
      ordered.push(role);
    }
  }
  return ordered;
}

export function buildProfileRoleRows(doc, profileName, t = {}) {
  const profile = doc?.profiles?.[profileName] ?? {};
  const roleNames = collectProfileRoleNames(doc, profileName);
  return roleNames.map((role) => {
    const cfg = profile[role] && typeof profile[role] === "object" ? profile[role] : {};
    const rawModel = typeof cfg.model === "string" ? cfg.model.trim() : "";
    const { provider, id } = splitQualifiedModel(rawModel);
    const thinking = typeof cfg.thinking === "string" && cfg.thinking.trim()
      ? cfg.thinking.trim().toLowerCase()
      : "inherit";
    return {
      role,
      label: role === "orchestrator" ? "Orchestrator" : role,
      isOrchestrator: role === "orchestrator",
      model: rawModel,
      provider,
      modelId: id,
      modelDisplay: rawModel ? rawModel : "heredar",
      modelFriendly: id ? formatFriendlyModelName(id) : "Heredar",
      providerColor: provider ? resolveProviderColor(provider, t) : (t.dim ?? "#6e6a86"),
      thinking,
      thinkingDisplay: thinking === "inherit" ? "heredar" : thinking,
    };
  });
}

export function createProfileInDoc(doc, name, seedModel = "") {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!isValidProfileName(cleanName)) return { ok: false, error: "Nombre de perfil inválido" };
  if (doc?.profiles && Object.prototype.hasOwnProperty.call(doc.profiles, cleanName)) {
    return { ok: false, error: `Ya existe un perfil llamado "${cleanName}"` };
  }
  const next = cloneJson(doc);
  const roles = {};
  for (const role of KNOWN_GENTLE_ROLES) {
    if (role === "voice-ai") {
      roles[role] = {};
    } else if (seedModel) {
      roles[role] = {
        model: seedModel,
        thinking: role === "orchestrator" ? "high" : "medium",
      };
    } else {
      roles[role] = {};
    }
  }
  next.profiles[cleanName] = roles;
  return { ok: true, doc: next, name: cleanName };
}

export function duplicateProfileInDoc(doc, sourceName, newName) {
  const cleanNew = typeof newName === "string" ? newName.trim() : "";
  if (!isValidProfileName(cleanNew)) return { ok: false, error: "Nombre de perfil inválido" };
  if (!doc?.profiles || !Object.prototype.hasOwnProperty.call(doc.profiles, sourceName)) {
    return { ok: false, error: "Perfil origen no encontrado" };
  }
  if (Object.prototype.hasOwnProperty.call(doc.profiles, cleanNew)) {
    return { ok: false, error: `Ya existe un perfil llamado "${cleanNew}"` };
  }
  const next = cloneJson(doc);
  next.profiles[cleanNew] = cloneJson(doc.profiles[sourceName]);
  if (doc.workflow && Object.prototype.hasOwnProperty.call(doc.workflow, sourceName)) {
    next.workflow[cleanNew] = cloneJson(doc.workflow[sourceName]);
  }
  return { ok: true, doc: next, name: cleanNew };
}

export function renameProfileInDoc(doc, oldName, newName) {
  const cleanNew = typeof newName === "string" ? newName.trim() : "";
  if (!isValidProfileName(cleanNew)) return { ok: false, error: "Nombre de perfil inválido" };
  if (!doc?.profiles || !Object.prototype.hasOwnProperty.call(doc.profiles, oldName)) {
    return { ok: false, error: "Perfil no encontrado" };
  }
  if (cleanNew === oldName) {
    return { ok: true, doc, name: oldName, unchanged: true };
  }
  if (Object.prototype.hasOwnProperty.call(doc.profiles, cleanNew)) {
    return { ok: false, error: `Ya existe un perfil llamado "${cleanNew}"` };
  }
  const next = cloneJson(doc);
  const reordered = {};
  for (const [key, val] of Object.entries(next.profiles)) {
    reordered[key === oldName ? cleanNew : key] = val;
  }
  next.profiles = reordered;
  if (next.workflow && Object.prototype.hasOwnProperty.call(next.workflow, oldName)) {
    const nextWf = {};
    for (const [key, val] of Object.entries(next.workflow)) {
      if (key === cleanNew) continue;
      nextWf[key === oldName ? cleanNew : key] = val;
    }
    next.workflow = nextWf;
  }
  if (next.active === oldName) {
    next.active = cleanNew;
  }
  return { ok: true, doc: next, name: cleanNew, unchanged: false };
}

export function deleteProfileInDoc(doc, profileName) {
  if (!doc?.profiles || !Object.prototype.hasOwnProperty.call(doc.profiles, profileName)) {
    return { ok: false, error: "Perfil no encontrado" };
  }
  const next = cloneJson(doc);
  delete next.profiles[profileName];
  if (next.workflow && Object.prototype.hasOwnProperty.call(next.workflow, profileName)) {
    delete next.workflow[profileName];
  }
  if (next.active === profileName) {
    const remaining = Object.keys(next.profiles);
    next.active = remaining.length > 0 ? remaining[0] : null;
  }
  return { ok: true, doc: next };
}

export function updateProfileRoleInDoc(doc, profileName, roleName, patch = {}) {
  if (!doc?.profiles || !Object.prototype.hasOwnProperty.call(doc.profiles, profileName)) {
    return doc;
  }
  if (!roleName || UNSAFE_KEYS.has(roleName)) return doc;
  const next = cloneJson(doc);
  const existing = next.profiles[profileName][roleName] && typeof next.profiles[profileName][roleName] === "object"
    ? { ...next.profiles[profileName][roleName] }
    : {};

  if (Object.prototype.hasOwnProperty.call(patch, "model")) {
    const cleanModel = typeof patch.model === "string" ? patch.model.trim() : "";
    if (cleanModel) existing.model = cleanModel;
    else delete existing.model;
  }

  if (Object.prototype.hasOwnProperty.call(patch, "thinking")) {
    const cleanThinking = typeof patch.thinking === "string" ? patch.thinking.trim().toLowerCase() : "";
    if (cleanThinking && cleanThinking !== "inherit") existing.thinking = cleanThinking;
    else delete existing.thinking;
  }

  next.profiles[profileName][roleName] = existing;
  return next;
}

export function applyRouteToAllSubagentsInDoc(doc, profileName, patch = {}) {
  if (!doc?.profiles || !Object.prototype.hasOwnProperty.call(doc.profiles, profileName)) {
    return doc;
  }
  let next = doc;
  const roles = collectProfileRoleNames(doc, profileName).filter((r) => r !== "orchestrator");
  for (const role of roles) {
    next = updateProfileRoleInDoc(next, profileName, role, patch);
  }
  return next;
}

export function setDefaultProfileInDoc(doc, profileName) {
  if (!doc?.profiles || !Object.prototype.hasOwnProperty.call(doc.profiles, profileName)) {
    return doc;
  }
  const next = cloneJson(doc);
  next.active = profileName;
  return next;
}

export function isProfilesDocDirty(baselineSerialized, currentDoc) {
  if (!currentDoc) return false;
  try {
    return serializeProfilesDocument(currentDoc) !== baselineSerialized;
  } catch {
    return false;
  }
}

export function suggestDuplicateName(doc, sourceName) {
  const existing = new Set(listProfileNames(doc));
  const base = `${sourceName}-copia`;
  if (!existing.has(base)) return base;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${sourceName}-copia-${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${sourceName}-${Date.now().toString(36).slice(-4)}`;
}
