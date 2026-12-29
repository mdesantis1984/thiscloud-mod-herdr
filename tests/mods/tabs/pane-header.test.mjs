import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  computeProgramInkTheme,
  formatPaneFolder,
  isPaneHeaderProps,
  resolvePaneDisplayName,
} from "../../../mods/thiscloud-tabs/domain/pane-header.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkJsFiles(full));
    } else if (entry.isFile() && /\.(?:m?js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test("TMH-86 T1: isPaneHeaderProps detects pane-header mode from view or pane prop without matching tabbar/menus", () => {
  assert.equal(isPaneHeaderProps({ view: "pane-header", pane: "p1" }), true);
  assert.equal(isPaneHeaderProps({ view: "pane-header" }), true);
  assert.equal(isPaneHeaderProps({ pane: "p123" }), true);
  assert.equal(isPaneHeaderProps({}), false);
  assert.equal(isPaneHeaderProps(null), false);
  assert.equal(isPaneHeaderProps({ newMenu: true }), false);
  assert.equal(isPaneHeaderProps({ hidden: ["t1"] }), false);
});

test("TMH-86 T1: formatPaneFolder shortens home prefix across POSIX and Windows paths", () => {
  assert.equal(formatPaneFolder("/home/alice", "/home/alice"), "~");
  assert.equal(formatPaneFolder("/home/alice/repo/app", "/home/alice"), "~/repo/app");
  assert.equal(formatPaneFolder("/opt/work", "/home/alice"), "/opt/work");
  assert.equal(formatPaneFolder("C:\\Users\\Alice", "C:\\Users\\Alice"), "~");
  assert.equal(formatPaneFolder("C:\\Users\\Alice\\Repos\\App", "C:\\Users\\Alice"), "~/Repos/App");
  assert.equal(formatPaneFolder("c:/users/alice/repos/app", "C:\\Users\\Alice"), "~/repos/app");
  assert.equal(formatPaneFolder("", "/home/alice"), "");
});

test("TMH-86 T1: resolvePaneDisplayName ignores raw terminal addresses and follows sheet-pane precedence", () => {
  assert.equal(resolvePaneDisplayName({ name: "API", title: "t16", terminal: "t16" }), "API");
  assert.equal(
    resolvePaneDisplayName({ program: { name: "Gentle Shell", agent: true }, title: "π - repo", terminal: "t2" }),
    "Gentle Shell",
  );
  assert.equal(resolvePaneDisplayName({ title: "t16", terminal: "t16", program: { name: "Node" } }), "Node");
  assert.equal(resolvePaneDisplayName({ title: "vim README.md", terminal: "t4" }), "vim README.md");
  assert.equal(resolvePaneDisplayName({ title: "t9", terminal: "t9" }), "terminal");
});

test("TMH-86 T1: computeProgramInkTheme picks high-contrast foreground for light and dark backgrounds", () => {
  const base = { foreground: "#eeeeee", muted: "#aaaaaa", dim: "#777777", hover: "#333333", working: "#ffaa00" };
  const onDark = computeProgramInkTheme(base, "#12121a");
  assert.equal(onDark.foreground, "#ffffff");
  assert.equal(onDark.working, "#ffffff");

  const onLight = computeProgramInkTheme(base, "#f4f4f8");
  assert.equal(onLight.foreground, "#000000");
  assert.equal(onLight.working, "#000000");

  assert.equal(computeProgramInkTheme(base, "invalid"), base);
});

test("TMH-86 T1: thiscloud-herdr layout replaces sheet-pane with zero-spin thiscloud-tabs pane-header", () => {
  const layoutPath = path.join(REPO_ROOT, "presets/layouts/thiscloud-herdr.json");
  const raw = fs.readFileSync(layoutPath, "utf8");
  assert.doesNotMatch(raw, /"mod"\s*:\s*"sheet-pane"/, "layout must not mount built-in sheet-pane (.spin VSync loop)");

  const layoutJson = JSON.parse(raw);
  const stack = [layoutJson];
  let mainNode = null;
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (node.id === "main") {
      mainNode = node;
      break;
    }
    if (Array.isArray(node.children)) stack.push(...node.children);
  }
  assert.ok(mainNode, "main node must exist in thiscloud-herdr.json");
  assert.equal(mainNode.content?.pane?.header?.content?.mod, "thiscloud-tabs");
  assert.equal(mainNode.content?.pane?.header?.content?.props?.view, "pane-header");
});

test("TMH-86 T1: zero .spin() VSync calls remain in mods/ production code", () => {
  const modsDir = path.join(REPO_ROOT, "mods");
  const offenders = [];
  for (const file of walkJsFiles(modsDir)) {
    if (file.endsWith("changelog-model.js")) continue;
    const src = fs.readFileSync(file, "utf8");
    if (/\.spin\s*\(/.test(src)) {
      offenders.push(path.relative(REPO_ROOT, file));
    }
  }
  assert.deepEqual(offenders, [], `Found continuous VSync .spin() calls in mods/: ${offenders.join(", ")}`);
});
