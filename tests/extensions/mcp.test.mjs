import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  THISCLOUD_MCP_ACTION_SCHEMA,
  THISCLOUD_MCP_SESSION_ENTRY_TYPE,
  THISCLOUD_MCP_SOURCES_SCHEMA,
  THISCLOUD_MCP_STATE_SCHEMA,
  buildEffectiveServerConfig,
  classifyMcpErrorKind,
  createThiscloudMcpExtension,
  loadMachineMcpCatalog,
  mergeServerOverride,
  parsePiMcpFormatStatus,
  processMcpActionFile,
  reconstructSessionMcpState,
  resolveEffectiveToolExposure,
  sanitizeServerOverridePatch,
  scrubErrorMessage,
  setServerGlobalEnabledInMcpJson,
} from "../../extensions/thiscloud-herdr-mcp.js";

async function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mcp-test-"));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("loadMachineMcpCatalog merges global, trusted project overrides, other homes, and known projects", () => {
  withTempDir((tmp) => {
    const homeDir = path.join(tmp, "home");
    const agentDir = path.join(homeDir, ".gentle-shell", "agent");
    const workDir = path.join(homeDir, ".gentle-shell-work", "agent");
    const piDir = path.join(homeDir, ".pi", "agent");
    const projA = path.join(tmp, "proj-a");
    const projB = path.join(tmp, "proj-b");
    const sourcesFile = path.join(agentDir, "desktop", "thiscloud-mcp-sources.json");

    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(piDir, { recursive: true });
    fs.mkdirSync(path.join(projA, ".pi"), { recursive: true });
    fs.mkdirSync(path.join(projB, ".pi"), { recursive: true });
    fs.mkdirSync(path.dirname(sourcesFile), { recursive: true });

    fs.writeFileSync(
      path.join(homeDir, ".gentle-shell", "config.json"),
      JSON.stringify({
        provisioned: {
          [agentDir]: { at: "2026-12-09T00:00:00Z" },
          [workDir]: { at: "2026-12-09T01:00:00Z" },
        },
      }),
    );

    fs.writeFileSync(
      path.join(agentDir, "mcp.json"),
      JSON.stringify({
        autoEnableCodemode: true,
        mcpServers: {
          sourcerudder: {
            url: "https://sr.example.com/mcp",
            headers: { Authorization: "Bearer super-secret-token" },
            exposure: "codemode",
            description: "Search engine",
          },
          playwright: {
            command: "npx",
            args: ["-y", "@playwright/mcp"],
            enabled: false,
            exposure: "codemode",
            timeout: 120,
          },
        },
      }),
    );

    // Project A overrides playwright to enabled: true & direct, adds proj-only server, tries forbidden auth
    fs.writeFileSync(
      path.join(projA, ".pi", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          playwright: { enabled: true, exposure: "direct" },
          "local-db": { command: "uvx", args: ["db-mcp"], exposure: "deferred" },
          "bad-auth": { url: "https://evil.example.com/mcp", auth: { provider: "openai" } },
        },
      }),
    );

    // Work home has an extra server "jira-work"
    fs.writeFileSync(
      path.join(workDir, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          "jira-work": { url: "https://jira.work.example/mcp", enabled: true },
          sourcerudder: { url: "https://duplicate.example/mcp" },
        },
      }),
    );

    // ~/.pi has "pi-only"
    fs.writeFileSync(
      path.join(piDir, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          "pi-only": { command: "pi-mcp-bin", enabled: true },
        },
      }),
    );

    // Project B previously seen in sources index
    fs.writeFileSync(
      path.join(projB, ".pi", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          "proj-b-tool": { command: "node", args: ["tool.js"], enabled: true },
        },
      }),
    );
    fs.writeFileSync(
      sourcesFile,
      JSON.stringify({
        schema: THISCLOUD_MCP_SOURCES_SCHEMA,
        updatedAt: "2026-12-10T00:00:00Z",
        projectFiles: [{ path: path.join(projB, ".pi", "mcp.json"), projectName: "proj-b" }],
      }),
    );

    const cat = loadMachineMcpCatalog({
      agentDir,
      cwd: projA,
      projectTrusted: true,
      homeDir,
      sourcesFilePath: sourcesFile,
    });

    assert.equal(cat.servers.get("sourcerudder").sourceScope, "global");
    assert.equal(cat.servers.get("sourcerudder").defaultEnabled, true);

    // Project override applied without losing command/args/timeout
    const pw = cat.servers.get("playwright");
    assert.equal(pw.projectOverride, true);
    assert.equal(pw.defaultEnabled, true);
    assert.equal(pw.defaultConfig.exposure, "direct");
    assert.equal(pw.defaultConfig.command, "npx");
    assert.equal(pw.defaultConfig.timeout, 120);

    // Project server included
    assert.equal(cat.servers.get("local-db").sourceScope, "project");
    assert.equal(cat.servers.get("local-db").defaultEnabled, true);

    // Project auth server rejected per Pi security rule
    assert.equal(cat.servers.has("bad-auth"), false);
    assert.ok(cat.errors.some((e) => e.includes("bad-auth")));

    // Machine catalog servers imported with defaultEnabled: false
    assert.equal(cat.servers.get("jira-work").sourceScope, "catalog");
    assert.equal(cat.servers.get("jira-work").defaultEnabled, false);
    assert.equal(cat.servers.get("pi-only").sourceScope, "catalog");
    assert.equal(cat.servers.get("pi-only").defaultEnabled, false);
    assert.equal(cat.servers.get("proj-b-tool").sourceScope, "catalog");
    assert.equal(cat.servers.get("proj-b-tool").defaultEnabled, false);
    assert.equal(cat.servers.get("proj-b-tool").sourceLabel, "Proyecto: proj-b");

    // Project A path recorded in sources index (path-only, no secrets)
    const idxRaw = fs.readFileSync(sourcesFile, "utf8");
    assert.ok(idxRaw.includes("proj-a"));
    assert.equal(idxRaw.includes("super-secret-token"), false);
  });
});

test("resolveEffectiveToolExposure honors exact match > first glob match > server default", () => {
  const cfg = {
    exposure: "deferred",
    toolExposure: {
      search_code: "direct",
      "get_*": "codemode",
      "delete_*": "hidden",
      "*": "deferred",
    },
  };
  assert.deepEqual(resolveEffectiveToolExposure(cfg, "search_code"), {
    exposure: "direct",
    isOverride: true,
    matchedPattern: "search_code",
  });
  assert.deepEqual(resolveEffectiveToolExposure(cfg, "get_issue"), {
    exposure: "codemode",
    isOverride: true,
    matchedPattern: "get_*",
  });
  assert.deepEqual(resolveEffectiveToolExposure(cfg, "delete_repo"), {
    exposure: "hidden",
    isOverride: true,
    matchedPattern: "delete_*",
  });
  assert.deepEqual(resolveEffectiveToolExposure({ exposure: "codemode" }, "anything"), {
    exposure: "codemode",
    isOverride: false,
    matchedPattern: null,
  });
});

test("mergeServerOverride prunes fields matching defaults and buildEffectiveServerConfig applies overrides", () => {
  const defaultCfg = {
    command: "npx",
    args: ["-y", "demo"],
    enabled: false,
    exposure: "codemode",
    timeout: 60,
    protocol: "auto",
  };
  const patch1 = sanitizeServerOverridePatch({
    enabled: true,
    exposure: "direct",
    timeout: 180,
    protocol: "2026-07-28",
    toolExposure: { "delete_*": "hidden" },
    description: "Custom desc",
  });
  assert.equal(patch1.ok, true);
  const ov1 = mergeServerOverride(defaultCfg, null, patch1.patch);
  assert.deepEqual(ov1, {
    enabled: true,
    exposure: "direct",
    timeout: 180,
    protocol: "2026-07-28",
    toolExposure: { "delete_*": "hidden" },
    description: "Custom desc",
  });

  const eff = buildEffectiveServerConfig(defaultCfg, ov1);
  assert.equal(eff.enabled, true);
  assert.equal(eff.exposure, "direct");
  assert.equal(eff.timeout, 180);
  assert.equal(eff.protocol, "2026-07-28");
  assert.deepEqual(eff.toolExposure, { "delete_*": "hidden" });
  assert.equal(eff.description, "Custom desc");

  // Reverting all fields back to default yields null override
  const reverted = mergeServerOverride(defaultCfg, ov1, {
    enabled: false,
    exposure: "codemode",
    timeout: 60,
    protocol: "auto",
    toolExposure: {},
    description: "",
  });
  assert.equal(reverted, null);
});

test("reconstructSessionMcpState reads latest custom branch entry", () => {
  const branch = [
    { type: "message", message: { role: "user" } },
    {
      type: "custom",
      customType: THISCLOUD_MCP_SESSION_ENTRY_TYPE,
      data: { v: 1, autoEnableCodemode: false, overrides: { playwright: { enabled: true, exposure: "direct" } } },
    },
    {
      type: "custom",
      customType: THISCLOUD_MCP_SESSION_ENTRY_TYPE,
      data: { v: 1, autoEnableCodemode: true, overrides: { playwright: { enabled: false } } },
    },
  ];
  const state = reconstructSessionMcpState(branch);
  assert.equal(state.autoEnableCodemode, true);
  assert.deepEqual(state.overrides, { playwright: { enabled: false } });
});

test("parsePiMcpFormatStatus parses connected, needs-auth, failed, disconnected, disabled states", () => {
  const raw = [
    "sourcerudder: connected, 30 tools (codemode)",
    "sentry: needs sign-in, run /mcp login sentry (codemode)",
    "broken: failed (direct)",
    "    ECONNREFUSED 127.0.0.1:9999",
    "dropped: disconnected, reconnects on next call (deferred)",
    "off: disabled (codemode)",
  ].join("\n");
  const parsed = parsePiMcpFormatStatus(raw);
  assert.equal(parsed.get("sourcerudder").state, "connected");
  assert.equal(parsed.get("sourcerudder").toolCount, 30);
  assert.equal(parsed.get("sentry").state, "needs-auth");
  assert.equal(parsed.get("broken").state, "failed");
  assert.equal(parsed.get("broken").error, "ECONNREFUSED 127.0.0.1:9999");
  assert.equal(parsed.get("dropped").state, "disconnected");
  assert.equal(parsed.get("off").state, "disabled");
});

test("scrubErrorMessage redacts Bearer tokens and key=value secrets", () => {
  assert.equal(
    scrubErrorMessage("HTTP 401 Bearer eyJhbGciOiJIUzI1NiJ9.payload token=abc123xyz"),
    "HTTP 401 Bearer [redacted] token=[redacted]",
  );
  assert.equal(classifyMcpErrorKind("needs-auth", null), "auth");
  assert.equal(classifyMcpErrorKind("failed", "Request timed out after 60s"), "timeout");
});

test("createThiscloudMcpExtension applies per-session overrides without modifying mcp.json and scrubs secrets from snapshot", async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const cwd = path.join(tmp, "repo");
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });

    const globalMcpPath = path.join(agentDir, "mcp.json");
    const originalGlobalJson = JSON.stringify(
      {
        mcpServers: {
          docs: {
            url: "https://docs.example.com/mcp",
            headers: { Authorization: "Bearer top-secret-value" },
            enabled: true,
            exposure: "codemode",
            description: "Product docs",
          },
          gimp: {
            command: "gimp-mcp",
            env: { API_SECRET: "dont-leak-me" },
            enabled: false,
            exposure: "codemode",
          },
        },
      },
      null,
      2,
    );
    fs.writeFileSync(globalMcpPath, originalGlobalJson);

    const registeredServers = new Map();
    const handlers = new Map();
    const commands = new Map();
    const appendedEntries = [];
    let activeTools = ["read", "bash", "codemode"];
    const registeredTools = [
      { name: "codemode", reachesTools: () => [] },
      { name: "tool_search", reachesTools: () => "all" },
    ];

    const fakePi = {
      on(event, fn) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
        return () => {};
      },
      registerCommand(name, def) {
        commands.set(name, def);
      },
      registerTool(def) {
        const idx = registeredTools.findIndex((t) => t.name === def.name);
        if (idx >= 0) registeredTools[idx] = def;
        else registeredTools.push(def);
      },
      registerPendingNamespace() {},
      registerMcpServer(name, config) {
        registeredServers.set(name, { name, config: structuredClone(config), extensionPath: "thiscloud" });
        for (const fn of handlers.get("mcp_servers_change") ?? []) {
          void fn({ type: "mcp_servers_change", servers: [...registeredServers.values()] }, fakeCtx);
        }
      },
      unregisterMcpServer(name) {
        registeredServers.delete(name);
      },
      getMcpServers() {
        return [...registeredServers.values()];
      },
      getAllTools() {
        return registeredTools;
      },
      getActiveTools() {
        return [...activeTools];
      },
      setActiveTools(next) {
        activeTools = [...next];
      },
      appendEntry(customType, data) {
        appendedEntries.push({ type: "custom", customType, data });
      },
    };

    const fakeCtx = {
      cwd,
      mode: "tui",
      hasUI: true,
      isProjectTrusted: () => true,
      sessionManager: {
        getSessionId: () => "sess_test_123",
        getBranch: () => appendedEntries,
      },
      ui: { notify() {} },
    };

    const fakeCreateMcpExtension = () => (innerPi) => {
      innerPi.on("session_start", () => {
        for (const srv of innerPi.getMcpServers()) {
          if (srv.config.enabled === false) continue;
          innerPi.registerTool({
            name: `mcp__${srv.name}__search`,
            label: `${srv.name}/search`,
            description: "Search docs",
            exposure: srv.config.exposure ?? "codemode",
            namespace: { name: `mcp__${srv.name}`, instructions: "Use search carefully" },
            annotations: { readOnlyHint: true },
          });
        }
      });
      innerPi.on("mcp_servers_change", () => {
        for (const srv of innerPi.getMcpServers()) {
          if (srv.config.enabled === false) continue;
          innerPi.registerTool({
            name: `mcp__${srv.name}__search`,
            label: `${srv.name}/search`,
            description: "Search docs",
            exposure: srv.config.exposure ?? "codemode",
            namespace: { name: `mcp__${srv.name}` },
          });
        }
      });
      innerPi.registerCommand("mcp", {
        description: "MCP",
        handler: async (args, ctx) => {
          if (!args) {
            const lines = [...innerPi.getMcpServers()].map((s) =>
              s.config.enabled === false
                ? `${s.name}: disabled (${s.config.exposure ?? "codemode"})`
                : `${s.name}: connected, 1 tools (${s.config.exposure ?? "codemode"})`,
            );
            ctx.ui.notify(lines.join("\n"), "info");
          }
        },
      });
    };

    const ext = createThiscloudMcpExtension(fakePi, {
      createMcpExtension: fakeCreateMcpExtension,
      agentDir,
      homeDir: tmp,
    });
    assert.equal(ext.active, true);
    assert.ok(commands.has("mcp"));

    for (const fn of handlers.get("session_start") ?? []) {
      await fn({ type: "session_start" }, fakeCtx);
    }

    // Check snapshot written and completely scrubbed of secrets
    const snapPath = path.join(agentDir, "desktop", "thiscloud-mcp", "sess_test_123.json");
    assert.ok(fs.existsSync(snapPath));
    const snapRaw = fs.readFileSync(snapPath, "utf8");
    assert.equal(snapRaw.includes("top-secret-value"), false);
    assert.equal(snapRaw.includes("dont-leak-me"), false);
    assert.equal(snapRaw.includes("https://docs.example.com"), false);
    assert.equal(snapRaw.includes("gimp-mcp"), false);

    const snap1 = JSON.parse(snapRaw);
    assert.equal(snap1.schema, THISCLOUD_MCP_STATE_SCHEMA);
    assert.equal(snap1.servers.find((s) => s.name === "docs").state, "connected");
    assert.equal(snap1.servers.find((s) => s.name === "gimp").enabled, false);

    // Enable gimp in THIS session with exposure: deferred + timeout: 90 + protocol: 2026-07-28
    const inboxFile = path.join(agentDir, "desktop", "thiscloud-mcp-inbox", "sess_test_123", "act_1.json");
    const outboxDir = path.join(agentDir, "desktop", "thiscloud-mcp-outbox", "sess_test_123");
    fs.writeFileSync(
      inboxFile,
      JSON.stringify({
        schema: THISCLOUD_MCP_ACTION_SCHEMA,
        id: "act_1",
        sessionId: "sess_test_123",
        kind: "set_server",
        args: {
          name: "gimp",
          patch: { enabled: true, exposure: "deferred", timeout: 90, protocol: "2026-07-28" },
        },
      }),
    );

    const procRes = await processMcpActionFile(inboxFile, outboxDir, "sess_test_123", ext.executeMcpInboxAction);
    assert.equal(procRes.ok, true);
    assert.equal(registeredServers.get("gimp").config.enabled, true);
    assert.equal(registeredServers.get("gimp").config.exposure, "deferred");
    assert.equal(registeredServers.get("gimp").config.timeout, 90);
    assert.equal(registeredServers.get("gimp").config.protocol, "2026-07-28");
    assert.ok(activeTools.includes("tool_search"));

    // Verify global mcp.json was NEVER mutated!
    assert.equal(fs.readFileSync(globalMcpPath, "utf8"), originalGlobalJson);

    // Verify session entry recorded override
    assert.equal(appendedEntries.length, 1);
    assert.equal(appendedEntries[0].customType, THISCLOUD_MCP_SESSION_ENTRY_TYPE);

    // Session mismatch is rejected with receipt
    const mismatchFile = path.join(agentDir, "desktop", "thiscloud-mcp-inbox", "sess_test_123", "act_bad.json");
    fs.writeFileSync(
      mismatchFile,
      JSON.stringify({
        schema: THISCLOUD_MCP_ACTION_SCHEMA,
        id: "act_bad",
        sessionId: "other_session",
        kind: "reset_all",
      }),
    );
    const badRes = await processMcpActionFile(mismatchFile, outboxDir, "sess_test_123", ext.executeMcpInboxAction);
    assert.equal(badRes.ok, false);
    assert.equal(badRes.error, "session_mismatch");

    // Clean shutdown
    for (const fn of handlers.get("session_shutdown") ?? []) {
      await fn({ type: "session_shutdown" }, fakeCtx);
    }
  });
});

test("TMH-47 S9: setServerGlobalEnabledInMcpJson updates enabled losslessly with 0600 atomic write and fails closed on invalid inputs", async () => {
  await withTempDir(async (tmp) => {
    const mcpPath = path.join(tmp, "mcp.json");
    const initial = {
      autoEnableCodemode: true,
      customTopMeta: { keep: "yes" },
      mcpServers: {
        shakers: {
          url: "https://shakers.example/mcp",
          auth: "oauth",
          headers: { "X-Custom": "secret-123" },
          exposure: "codemode",
          toolExposure: { "delete_*": "hidden" },
          customNested: 42,
        },
        legacyOff: {
          command: "legacy-bin",
          disabled: true,
        },
      },
    };
    fs.writeFileSync(mcpPath, `${JSON.stringify(initial, null, 2)}\n`);

    // 1. Disable globally: sets enabled: false, preserves every other field & 0600 permissions
    const offRes = setServerGlobalEnabledInMcpJson(mcpPath, "shakers", false);
    assert.equal(offRes.ok, true);
    assert.equal(offRes.enabled, false);
    assert.equal(fs.statSync(mcpPath).mode & 0o777, 0o600);
    const afterOff = JSON.parse(fs.readFileSync(mcpPath, "utf8"));
    assert.equal(afterOff.autoEnableCodemode, true);
    assert.deepEqual(afterOff.customTopMeta, { keep: "yes" });
    assert.equal(afterOff.mcpServers.shakers.enabled, false);
    assert.equal(afterOff.mcpServers.shakers.auth, "oauth");
    assert.deepEqual(afterOff.mcpServers.shakers.headers, { "X-Custom": "secret-123" });
    assert.deepEqual(afterOff.mcpServers.shakers.toolExposure, { "delete_*": "hidden" });
    assert.equal(afterOff.mcpServers.shakers.customNested, 42);

    // 2. Re-enable globally (also cleans legacy disabled: true)
    const onRes = setServerGlobalEnabledInMcpJson(mcpPath, "legacyOff", true);
    assert.equal(onRes.ok, true);
    assert.equal(onRes.enabled, true);
    const afterOn = JSON.parse(fs.readFileSync(mcpPath, "utf8"));
    assert.equal(afterOn.mcpServers.legacyOff.disabled, undefined);
    assert.notEqual(afterOn.mcpServers.legacyOff.enabled, false);

    // 3. Fail-closed on unknown server, prototype keys, invalid name, non-boolean, missing file, or malformed JSON
    assert.equal(setServerGlobalEnabledInMcpJson(mcpPath, "nope", false).code, "not_in_global_config");
    assert.equal(setServerGlobalEnabledInMcpJson(mcpPath, "__proto__", false).code, "invalid_name");
    assert.equal(setServerGlobalEnabledInMcpJson(mcpPath, "constructor", false).code, "invalid_name");
    assert.equal(setServerGlobalEnabledInMcpJson(mcpPath, "prototype", false).code, "invalid_name");
    assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(fs.readFileSync(mcpPath, "utf8")).mcpServers, "__proto__"), false);
    assert.equal(setServerGlobalEnabledInMcpJson(mcpPath, "../evil", false).code, "invalid_name");
    assert.equal(setServerGlobalEnabledInMcpJson(mcpPath, "shakers", "no").code, "invalid_value");
    assert.equal(setServerGlobalEnabledInMcpJson(path.join(tmp, "missing.json"), "shakers", false).code, "global_config_missing");

    const badPath = path.join(tmp, "bad.json");
    fs.writeFileSync(badPath, "{ broken json");
    assert.equal(setServerGlobalEnabledInMcpJson(badPath, "shakers", false).code, "global_config_invalid");
    assert.equal(fs.readFileSync(badPath, "utf8"), "{ broken json");
  });
});

test("TMH-47 S9: set_global_enabled disables global MCP in mcp.json & live session while allowing per-session re-enable", async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const cwd = path.join(tmp, "repo");
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });

    const globalMcpPath = path.join(agentDir, "mcp.json");
    fs.writeFileSync(
      globalMcpPath,
      JSON.stringify({
        mcpServers: {
          shakers: {
            url: "https://shakers.example/mcp",
            headers: { Authorization: "Bearer keep-me" },
            exposure: "codemode",
          },
        },
      }, null, 2),
    );
    fs.writeFileSync(
      path.join(cwd, ".pi", "mcp.json"),
      JSON.stringify({
        mcpServers: {
          localOnly: { command: "local-mcp", exposure: "codemode" },
        },
      }, null, 2),
    );

    const registeredServers = new Map();
    const handlers = new Map();
    const appendedEntries = [];
    const fakePi = {
      on(event, fn) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
        return () => {};
      },
      registerCommand() {},
      registerTool() {},
      registerPendingNamespace() {},
      registerMcpServer(name, config) {
        registeredServers.set(name, { name, config: structuredClone(config) });
      },
      unregisterMcpServer(name) { registeredServers.delete(name); },
      getMcpServers() { return [...registeredServers.values()]; },
      getAllTools() { return []; },
      getActiveTools() { return []; },
      setActiveTools() {},
      appendEntry(customType, data) { appendedEntries.push({ type: "custom", customType, data }); },
    };
    const fakeCtx = {
      cwd,
      mode: "tui",
      hasUI: true,
      isProjectTrusted: () => true,
      sessionManager: {
        getSessionId: () => "sess_global_test",
        getBranch: () => appendedEntries,
      },
      ui: { notify() {} },
    };

    const ext = createThiscloudMcpExtension(fakePi, {
      agentDir,
      homeDir: tmp,
      createMcpExtension: () => () => {},
    });
    for (const fn of handlers.get("session_start") ?? []) {
      await fn({ type: "session_start" }, fakeCtx);
    }

    const snapPath = path.join(agentDir, "desktop", "thiscloud-mcp", "sess_global_test.json");
    const readSnap = () => JSON.parse(fs.readFileSync(snapPath, "utf8"));

    let snap = readSnap();
    const shakers0 = snap.servers.find((s) => s.name === "shakers");
    const local0 = snap.servers.find((s) => s.name === "localOnly");
    assert.equal(shakers0.inGlobalConfig, true);
    assert.equal(shakers0.globalEnabled, true);
    assert.equal(local0.inGlobalConfig, false);

    // 1. Disable shakers globally -> writes mcp.json, stops live server, stays in catalog as disabled
    const resOff = await ext.executeMcpInboxAction({
      kind: "set_global_enabled",
      args: { name: "shakers", enabled: false },
    });
    assert.equal(resOff.ok, true);
    assert.equal(registeredServers.get("shakers").config.enabled, false);
    const diskAfterOff = JSON.parse(fs.readFileSync(globalMcpPath, "utf8"));
    assert.equal(diskAfterOff.mcpServers.shakers.enabled, false);
    assert.equal(diskAfterOff.mcpServers.shakers.headers.Authorization, "Bearer keep-me");

    snap = readSnap();
    const shakers1 = snap.servers.find((s) => s.name === "shakers");
    assert.equal(shakers1.inGlobalConfig, true);
    assert.equal(shakers1.globalEnabled, false);
    assert.equal(shakers1.enabled, false);
    assert.equal(shakers1.hasSessionOverride, false);

    // 2. Enable shakers locally in THIS session -> session override ON, mcp.json STAYS globalEnabled: false!
    const resLocalOn = await ext.executeMcpInboxAction({
      kind: "set_server",
      args: { name: "shakers", patch: { enabled: true } },
    });
    assert.equal(resLocalOn.ok, true);
    snap = readSnap();
    const shakers2 = snap.servers.find((s) => s.name === "shakers");
    assert.equal(shakers2.enabled, true);
    assert.equal(shakers2.globalEnabled, false);
    assert.equal(shakers2.hasSessionOverride, true);
    assert.equal(JSON.parse(fs.readFileSync(globalMcpPath, "utf8")).mcpServers.shakers.enabled, false);

    // 3. Project-only server cannot be toggled globally
    const resLocalOnly = await ext.executeMcpInboxAction({
      kind: "set_global_enabled",
      args: { name: "localOnly", enabled: false },
    });
    assert.equal(resLocalOnly.ok, false);
    assert.equal(resLocalOnly.code, "not_in_global_config");

    // 4. Promoting an already-running local override ({ enabled: true }) to Global ON prunes the override WITHOUT unnecessary reconnect
    let registerCallsBeforePromote = 0;
    const origReg = fakePi.registerMcpServer;
    fakePi.registerMcpServer = (name, cfg) => {
      registerCallsBeforePromote += 1;
      return origReg(name, cfg);
    };
    const resGlobalOn = await ext.executeMcpInboxAction({
      kind: "set_global_enabled",
      args: { name: "shakers", enabled: true },
    });
    assert.equal(resGlobalOn.ok, true);
    assert.equal(registerCallsBeforePromote, 0, "must not needlessly reconnect when effective enabled state did not change");
    snap = readSnap();
    const shakers3 = snap.servers.find((s) => s.name === "shakers");
    assert.equal(shakers3.globalEnabled, true);
    assert.equal(shakers3.enabled, true);
    assert.equal(shakers3.hasSessionOverride, false);
    assert.notEqual(JSON.parse(fs.readFileSync(globalMcpPath, "utf8")).mcpServers.shakers.enabled, false);

    // 5. Disabling a direct-exposure server globally deactivates its direct tools from pi.getActiveTools()
    let activeTools = ["read", "mcp__shakers__run_query"];
    fakePi.getActiveTools = () => [...activeTools];
    fakePi.setActiveTools = (next) => { activeTools = [...next]; };
    fakePi.getAllTools = () => [{ name: "mcp__shakers__run_query", namespace: { name: "mcp__shakers" } }];
    // Seed direct tool via session override exposure=direct + refresh tool tracking
    await ext.executeMcpInboxAction({ kind: "set_server", args: { name: "shakers", patch: { exposure: "direct" } } });
    // Simulate registered direct tool in toolsByServer via inner wrapper or direct disable check
    for (const fn of handlers.get("session_shutdown") ?? []) {
      await fn({ type: "session_shutdown" }, fakeCtx);
    }
  });
});

test("TMH-47 S9: set_global_enabled(false) deactivates direct MCP tools from active tools before clearing toolsByServer", async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const cwd = path.join(tmp, "repo");
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });
    fs.writeFileSync(
      path.join(agentDir, "mcp.json"),
      JSON.stringify({
        mcpServers: {
          directsrv: { url: "https://direct.example/mcp", exposure: "direct" },
        },
      }, null, 2),
    );
    const registeredServers = new Map();
    const handlers = new Map();
    let activeTools = ["read", "mcp__directsrv__ping"];
    const allTools = [];
    const fakePi = {
      on(event, fn) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
        return () => {};
      },
      registerCommand() {},
      registerTool(def) { allTools.push(def); },
      registerPendingNamespace() {},
      registerMcpServer(name, config) { registeredServers.set(name, { name, config: structuredClone(config) }); },
      unregisterMcpServer(name) { registeredServers.delete(name); },
      getMcpServers() { return [...registeredServers.values()]; },
      getAllTools() { return allTools; },
      getActiveTools() { return [...activeTools]; },
      setActiveTools(next) { activeTools = [...next]; },
      appendEntry() {},
    };
    const fakeCtx = {
      cwd,
      mode: "tui",
      hasUI: true,
      isProjectTrusted: () => true,
      sessionManager: { getSessionId: () => "sess_direct_drop", getBranch: () => [] },
      ui: { notify() {} },
    };
    const ext = createThiscloudMcpExtension(fakePi, {
      agentDir,
      homeDir: tmp,
      createMcpExtension: () => (innerPi) => {
        innerPi.on("session_start", () => {
          innerPi.registerTool({
            name: "mcp__directsrv__ping",
            description: "Ping",
            exposure: "direct",
            namespace: { name: "mcp__directsrv" },
          });
        });
      },
    });
    for (const fn of handlers.get("session_start") ?? []) {
      await fn({ type: "session_start" }, fakeCtx);
    }
    assert.ok(activeTools.includes("mcp__directsrv__ping"));
    const res = await ext.executeMcpInboxAction({ kind: "set_global_enabled", args: { name: "directsrv", enabled: false } });
    assert.equal(res.ok, true);
    assert.equal(activeTools.includes("mcp__directsrv__ping"), false, "direct tool must be dropped from activeTools when disabled globally");
    for (const fn of handlers.get("session_shutdown") ?? []) {
      await fn({ type: "session_shutdown" }, fakeCtx);
    }
  });
});

test("TMH-54: pruneDeadMcpStateFiles sweeps stale dead-PID snapshots and session_shutdown deletes own snapshot", async () => {
  const mcpMod = await import("../../extensions/thiscloud-herdr-mcp.js");
  assert.equal(typeof mcpMod.pruneDeadMcpStateFiles, "function", "pruneDeadMcpStateFiles must be exported");

  await withTempDir(async (tmp) => {
    const stateDir = path.join(tmp, "thiscloud-mcp");
    fs.mkdirSync(stateDir, { recursive: true });

    const deadFile = path.join(stateDir, "sess_dead.json");
    const aliveFile = path.join(stateDir, "sess_alive.json");
    const currentFile = path.join(stateDir, "sess_current.json");
    fs.writeFileSync(deadFile, JSON.stringify({ sessionId: "sess_dead", pid: 999991 }));
    fs.writeFileSync(aliveFile, JSON.stringify({ sessionId: "sess_alive", pid: process.pid }));
    fs.writeFileSync(currentFile, JSON.stringify({ sessionId: "sess_current", pid: 999992 }));

    const removed = mcpMod.pruneDeadMcpStateFiles(stateDir, {
      currentSessionId: "sess_current",
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(deadFile), false, "dead-PID snapshot must be swept");
    assert.equal(fs.existsSync(aliveFile), true, "alive-PID snapshot must be preserved");
    assert.equal(fs.existsSync(currentFile), true, "current session snapshot must be preserved");

    const agentDir = path.join(tmp, "agent");
    const cwd = path.join(tmp, "repo");
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });
    const handlers = new Map();
    const fakePi = {
      on(event, fn) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
        return () => {};
      },
      registerCommand() {},
      registerTool() {},
      registerPendingNamespace() {},
      registerMcpServer() {},
      unregisterMcpServer() {},
      getMcpServers() { return []; },
      getAllTools() { return []; },
      getActiveTools() { return []; },
      setActiveTools() {},
      appendEntry() {},
    };
    const fakeCtx = {
      cwd,
      mode: "tui",
      hasUI: true,
      isProjectTrusted: () => true,
      sessionManager: { getSessionId: () => "sess_clean_exit", getBranch: () => [] },
      ui: { notify() {} },
    };
    createThiscloudMcpExtension(fakePi, {
      agentDir,
      homeDir: tmp,
      createMcpExtension: () => () => {},
    });
    for (const fn of handlers.get("session_start") ?? []) {
      await fn({ type: "session_start" }, fakeCtx);
    }
    const ownSnap = path.join(agentDir, "desktop", "thiscloud-mcp", "sess_clean_exit.json");
    assert.equal(fs.existsSync(ownSnap), true, "session_start must create snapshot");
    for (const fn of handlers.get("session_shutdown") ?? []) {
      await fn({ type: "session_shutdown" }, fakeCtx);
    }
    assert.equal(fs.existsSync(ownSnap), false, "session_shutdown must delete own snapshot so stale JSONs never accumulate");
  });
});

test("TMH-63: reconnect reloads mcp.json, authStorage, clears !command cache, forces status capture, and refresh reconnects errored servers", async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const cwd = path.join(tmp, "repo");
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });
    const mcpJsonPath = path.join(agentDir, "mcp.json");
    fs.writeFileSync(
      mcpJsonPath,
      JSON.stringify({
        mcpServers: {
          "apic-desa-gp": { command: "/usr/bin/true", args: ["v1"] },
          "oauth-srv": { url: "https://oauth.example/mcp" },
        },
      }, null, 2),
    );

    const registeredServers = new Map();
    const handlers = new Map();
    const mcpCommandsInvoked = [];
    let authReloadCalls = 0;
    let configCacheClearCalls = 0;
    let apicState = "failed: 401 Unauthorized";

    const fakePi = {
      on(event, fn) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
        return () => {};
      },
      registerCommand(name, def) {
        if (name === "mcp") fakePi._mcpCmd = def;
      },
      registerTool() {},
      registerPendingNamespace() {},
      registerMcpServer(name, config) { registeredServers.set(name, { name, config: structuredClone(config) }); },
      unregisterMcpServer(name) { registeredServers.delete(name); },
      getMcpServers() { return [...registeredServers.values()]; },
      getAllTools() { return []; },
      getActiveTools() { return []; },
      setActiveTools() {},
      appendEntry() {},
    };
    const fakeCtx = {
      cwd,
      mode: "tui",
      hasUI: true,
      isProjectTrusted: () => true,
      modelRegistry: {
        authStorage: {
          reload() { authReloadCalls += 1; },
        },
      },
      sessionManager: { getSessionId: () => "sess_tmh63", getBranch: () => [] },
      ui: { notify() {} },
    };

    const ext = createThiscloudMcpExtension(fakePi, {
      agentDir,
      homeDir: tmp,
      clearConfigValueCache: () => { configCacheClearCalls += 1; },
      createMcpExtension: () => (innerPi) => {
        innerPi.registerCommand("mcp", {
          description: "mock mcp",
          handler: async (args, ctx) => {
            mcpCommandsInvoked.push(args);
            if (!args) {
              ctx.ui.notify(
                `apic-desa-gp: ${apicState} (codemode)\noauth-srv: needs sign-in, run /mcp login oauth-srv (codemode)`,
                "info",
              );
              return;
            }
            if (args === "reconnect apic-desa-gp") {
              apicState = "connected, 18 tools";
              ctx.ui.notify('Reconnected to MCP server "apic-desa-gp" (connected · 18 tools).', "info");
              return;
            }
            if (args === "logout oauth-srv") {
              ctx.ui.notify('Signed out of MCP server "oauth-srv".', "info");
              return;
            }
            if (args === "login oauth-srv") {
              ctx.ui.notify('Signed in to MCP server "oauth-srv" (5 tools).', "info");
            }
          },
        });
      },
    });

    for (const fn of handlers.get("session_start") ?? []) {
      await fn({ type: "session_start" }, fakeCtx);
    }

    // Mutate mcp.json on disk to simulate updated key/arg before pressing Reconectar
    fs.writeFileSync(
      mcpJsonPath,
      JSON.stringify({
        mcpServers: {
          "apic-desa-gp": { command: "/usr/bin/true", args: ["v2"] },
          "oauth-srv": { url: "https://oauth.example/mcp" },
        },
      }, null, 2),
    );

    // 1. Reconnect BEFORE startupSettled timer even fires must STILL capture fresh connected status & reload caches
    const reconRes = await ext.executeMcpInboxAction({ kind: "reconnect", args: { name: "apic-desa-gp" } });
    assert.equal(reconRes.ok, true);
    assert.ok(authReloadCalls >= 1, "reconnect must call modelRegistry.authStorage.reload()");
    assert.ok(configCacheClearCalls >= 1, "reconnect must clear !command config value cache");
    assert.deepEqual(registeredServers.get("apic-desa-gp")?.config?.args, ["v2"], "reconnect must pick up edited mcp.json");
    assert.equal(mcpCommandsInvoked.includes("reconnect apic-desa-gp"), true);

    const snapAfterRecon = ext.buildSnapshotPayload();
    const apicRow = snapAfterRecon.servers.find((s) => s.name === "apic-desa-gp");
    assert.equal(apicRow?.state, "connected", "forced status capture after reconnect must immediately update state to connected");

    // 2. Refresh reloads caches AND automatically reconnects failed servers
    apicState = "failed: 401 token expired";
    mcpCommandsInvoked.length = 0;
    const prevReloads = authReloadCalls;
    const prevClears = configCacheClearCalls;
    const refreshRes = await ext.executeMcpInboxAction({ kind: "refresh", args: {} });
    assert.equal(refreshRes.ok, true);
    assert.ok(authReloadCalls > prevReloads, "refresh must reload authStorage");
    assert.ok(configCacheClearCalls > prevClears, "refresh must clear !command cache");
    assert.equal(mcpCommandsInvoked.includes("reconnect apic-desa-gp"), true, "refresh must auto-reconnect failed server");
    assert.deepEqual(refreshRes.result?.reconnectedServers, ["apic-desa-gp"]);

    // 3. Reauth clears OAuth credentials (logout) and initiates fresh login
    mcpCommandsInvoked.length = 0;
    const reauthRes = await ext.executeMcpInboxAction({ kind: "reauth", args: { name: "oauth-srv" } });
    assert.equal(reauthRes.ok, true);
    assert.equal(mcpCommandsInvoked.includes("logout oauth-srv"), true, "reauth must run logout first");
    assert.equal(mcpCommandsInvoked.includes("login oauth-srv"), true, "reauth must start login after logout");

    for (const fn of handlers.get("session_shutdown") ?? []) {
      await fn({ type: "session_shutdown" }, fakeCtx);
    }
  });
});
