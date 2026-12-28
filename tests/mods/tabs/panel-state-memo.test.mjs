import test from "node:test";
import assert from "node:assert/strict";

import { computePanelSyncInputSignature } from "../../../mods/thiscloud-tabs/domain/panel-state.js";

test("P0 tabs memoization: computePanelSyncInputSignature is stable for identical inputs and changes on state transitions", () => {
  const base = {
    activeSpaceId: "sp-1",
    activePanel: "gentle-shell",
    composerActive: true,
    railVisible: true,
    cleanSessionScreen: true,
    savedPanelsMap: { "sp-1": "gentle-shell" },
    spacesList: [{ id: "sp-1", active: true, machine: null, tabs: [{ id: "t-1", active: true }] }],
    panesList: [{ id: "p-1", space: "sp-1", tab: "t-1", terminal: "term-1", active: true, focused: true, program: { key: "gentle-shell", name: "Gentle Shell" } }],
  };

  const sig1 = computePanelSyncInputSignature(base);
  const sig2 = computePanelSyncInputSignature({ ...base });
  assert.equal(sig1, sig2);

  const sigDiffPanel = computePanelSyncInputSignature({ ...base, activePanel: null });
  assert.notEqual(sig1, sigDiffPanel);

  const sigDiffComposer = computePanelSyncInputSignature({ ...base, composerActive: false });
  assert.notEqual(sig1, sigDiffComposer);

  const sigDiffPane = computePanelSyncInputSignature({
    ...base,
    panesList: [{ ...base.panesList[0], program: { key: "bash", name: "bash" } }],
  });
  assert.notEqual(sig1, sigDiffPane);
});
