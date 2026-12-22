/**
 * Pure grouping, filtering, formatting, and state parsing helpers for the
 * native Herdr `Proveedores` modal (Gentle Shell GPUI `features/providers` parity).
 */

export function providerInitial(name) {
  if (typeof name !== "string") return "?";
  const match = name.match(/[A-Za-z0-9]/);
  return match ? match[0].toUpperCase() : "?";
}

export function extractBaseHost(baseUrl) {
  if (typeof baseUrl !== "string" || !baseUrl.trim()) return "";
  try {
    return new URL(baseUrl.trim()).host || "";
  } catch {
    return "";
  }
}

export function formatProviderDetail(provider) {
  if (!provider || typeof provider !== "object") return "";
  const parts = [];
  if (provider.oauth?.label) {
    parts.push(provider.oauth.label);
  } else if (
    provider.configured
    && typeof provider.source === "string"
    && provider.source
    && provider.source !== "stored"
    && provider.source !== "environment"
  ) {
    parts.push(`vía ${provider.source}`);
  }
  const host = extractBaseHost(provider.baseUrl);
  if (host) parts.push(host);
  return parts.join(" · ");
}

export function formatCliBridgeDetail(provider) {
  if (!provider || typeof provider !== "object") return "";
  const parts = [];
  if (provider.id) parts.push(provider.id);
  if (provider.tier) {
    parts.push(provider.tier);
  } else if (provider.statusDetail) {
    parts.push(provider.statusDetail);
  }
  parts.push("sesión oficial CLI (fuera de auth.json)");
  return parts.join(" · ");
}

/**
 * Filters and groups providers into Gentle GPUI's sections plus dedicated
 * CLI Bridges (which authenticate via official local CLI, never `auth.json`):
 * 1. `CON SESIÓN INICIADA` (`configured === true`, non-CLI-bridge)
 * 2. `BRIDGES CLI` (`kind === "cli_bridge"` or `cliBridge != null`)
 * 3. `SUSCRIPCIONES` (`!configured && oauth != null`, subscriptions first)
 * 4. `CLAVES DE API` (`!configured && oauth == null && apiKey != null`)
 */
export function buildProviderGroups(providers, query = "") {
  const list = Array.isArray(providers) ? providers : [];
  const cleanQuery = typeof query === "string" ? query.trim().toLowerCase() : "";
  const terms = cleanQuery ? cleanQuery.split(/\s+/).filter(Boolean) : [];

  const matching = list.filter((p) => {
    if (!p || typeof p !== "object" || !p.id) return false;
    if (!terms.length) return true;
    const extraTerms = Array.isArray(p.searchTerms) ? p.searchTerms.join(" ") : "";
    const hay = `${p.name ?? ""} ${p.id} ${p.oauth?.label ?? ""} ${p.tier ?? ""} ${extraTerms}`.toLowerCase();
    return terms.every((term) => hay.includes(term));
  });

  const signedIn = [];
  const cliBridges = [];
  const subscriptions = [];
  const apiKeys = [];

  for (const p of matching) {
    const isCliBridge = p.kind === "cli_bridge" || Boolean(p.cliBridge);
    if (isCliBridge) {
      const isBlocked = !p.configured && Boolean(p.blockedReason);
      cliBridges.push({
        ...p,
        kind: "cli_bridge",
        initial: providerInitial(p.name || p.id),
        detail: formatCliBridgeDetail(p),
        statusKind: p.configured
          ? "signed_in"
          : (p.missingBinary || isBlocked ? "error" : "degraded"),
        statusLabel: p.configured
          ? "conectado"
          : (p.missingBinary ? "sin binario" : (isBlocked ? "bloqueado" : "sin sesión")),
        canLogin: Boolean(p.cliBridge?.canLogin),
        canLogout: Boolean(p.cliBridge?.canLogout && p.configured),
      });
      continue;
    }

    const enriched = {
      ...p,
      initial: providerInitial(p.name || p.id),
      detail: formatProviderDetail(p),
      statusKind: p.configured
        ? (p.source === "environment" ? "environment" : "signed_in")
        : null,
      statusLabel: p.configured
        ? (p.source === "environment" ? "entorno" : "con sesión")
        : null,
      canLogout: Boolean(p.configured && p.source === "stored"),
    };
    if (p.configured) {
      signedIn.push(enriched);
    } else if (p.oauth) {
      subscriptions.push(enriched);
    } else if (p.apiKey) {
      apiKeys.push(enriched);
    }
  }

  // Subscriptions with `subscription: true` come first (matching gentle-shell-gpui list.rs:208)
  subscriptions.sort((a, b) => {
    const aSub = a.oauth?.subscription ? 0 : 1;
    const bSub = b.oauth?.subscription ? 0 : 1;
    if (aSub !== bSub) return aSub - bSub;
    return String(a.name || a.id).localeCompare(String(b.name || b.id));
  });

  const groups = [];
  if (signedIn.length > 0) {
    groups.push({ key: "signed_in", title: "CON SESIÓN INICIADA", count: signedIn.length, items: signedIn });
  }
  if (cliBridges.length > 0) {
    groups.push({
      key: "cli_bridges",
      title: "BRIDGES CLI",
      subtitle: "Usa la sesión oficial del CLI local · no se guarda en auth.json",
      count: cliBridges.length,
      items: cliBridges,
    });
  }
  if (subscriptions.length > 0) {
    groups.push({ key: "subscriptions", title: "SUSCRIPCIONES", count: subscriptions.length, items: subscriptions });
  }
  if (apiKeys.length > 0) {
    groups.push({ key: "api_keys", title: "CLAVES DE API", count: apiKeys.length, items: apiKeys });
  }

  return { groups, totalMatching: matching.length };
}

export function parseProvidersListOutput(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return { ok: false, providers: [], error: "Respuesta vacía" };
  const lines = stdout.trim().split("\n").reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
        return {
          ok: parsed.ok,
          providers: Array.isArray(parsed.providers) ? parsed.providers : [],
          error: typeof parsed.error === "string" ? parsed.error : null,
        };
      }
    } catch {
      // Keep scanning previous lines.
    }
  }
  return { ok: false, providers: [], error: "No se pudo interpretar la lista de proveedores" };
}

export function parseCliBridgesOutput(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return { ok: false, bridges: [], error: "Respuesta vacía" };
  const lines = stdout.trim().split("\n").reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
        return {
          ok: parsed.ok,
          bridges: Array.isArray(parsed.bridges) ? parsed.bridges : [],
          error: typeof parsed.error === "string" ? parsed.error : null,
        };
      }
    } catch {
      // Keep scanning previous lines.
    }
  }
  return { ok: false, bridges: [], error: "No se pudo interpretar el estado de bridges CLI" };
}
