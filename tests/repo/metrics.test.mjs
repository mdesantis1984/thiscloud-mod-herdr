import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  aggregateReleases,
  computeDeltas,
  findGalleryEntry,
  formatMarkdownReport,
  formatTextReport,
  recordSnapshot,
  summarizeSnapshot,
  validateRepoSlug,
} from "../../tools/metrics.mjs";

test("metrics: validateRepoSlug accepts strict owner/repo slugs and rejects traversal or URL injection", () => {
  assert.deepEqual(validateRepoSlug("mdesantis1984/thiscloud-mod-herdr"), {
    owner: "mdesantis1984",
    name: "thiscloud-mod-herdr",
  });
  for (const bad of [
    "",
    "https://evil.example/a/b",
    "owner/repo?x=1",
    "owner/repo#frag",
    "../secret/repo",
    "owner/..",
    "owner/repo/extra",
    "owner/repo@evil.com",
  ]) {
    assert.throws(() => validateRepoSlug(bad), /Invalid GitHub repository slug/, `expected rejection for ${bad}`);
  }
});

test("metrics: aggregateReleases separates installer binaries by OS from checksums and totals per tag", () => {
  const releases = [
    {
      tag_name: "v0.12.2",
      published_at: "2026-12-28T20:00:00Z",
      assets: [
        { name: "thiscloud-mod-herdr-installer-windows-amd64.exe", download_count: 14 },
        { name: "thiscloud-mod-herdr-installer-linux-amd64", download_count: 6 },
        { name: "thiscloud-mod-herdr-installer-linux-arm64", download_count: 2 },
        { name: "thiscloud-mod-herdr-installer-darwin-arm64", download_count: 5 },
        { name: "SHA256SUMS.txt", download_count: 10 },
      ],
    },
    {
      tag_name: "v0.12.1",
      published_at: "2026-12-28T19:55:00Z",
      assets: [
        { name: "thiscloud-mod-herdr-installer-windows-amd64.exe", download_count: 4 },
        { name: "thiscloud-mod-herdr-installer-linux-amd64", download_count: 1 },
        { name: "SHA256SUMS.txt", download_count: 2 },
      ],
    },
    {
      tag_name: "v0.9.0",
      published_at: "2026-12-22T16:51:34Z",
      assets: [],
    },
  ];

  const agg = aggregateReleases(releases);
  assert.equal(agg.totalInstallerDownloads, 32);
  assert.equal(agg.totalAssetDownloads, 44);
  assert.equal(agg.releaseCount, 3);
  assert.deepEqual(agg.byPlatform, {
    "windows-amd64": 18,
    "linux-amd64": 7,
    "linux-arm64": 2,
    "darwin-arm64": 5,
  });
  assert.equal(agg.latestTag, "v0.12.2");
  assert.equal(agg.byRelease[0].installerDownloads, 27);
  assert.equal(agg.byRelease[1].installerDownloads, 5);
});

test("metrics: findGalleryEntry supports both layouts and mods index schemas and formatTextReport prints both hubs", () => {
  const layoutsIndex = {
    generatedAt: "2026-12-27T18:00:15Z",
    layoutCount: 3,
    layouts: [
      { fullName: "runkids/skillshare", stars: 3872, path: "herdr/skillshare", previewUrl: "https://assets.herdr.dev/previews/a.png" },
      { fullName: "mdesantis1984/thiscloud-mod-herdr", name: "Thiscloud Mod Herdr", stars: 19, path: "herdr", previewUrl: "https://assets.herdr.dev/previews/b.png", hasPreview: true },
      { fullName: "other/repo", stars: 1, path: "" },
    ],
  };
  const modsIndex = {
    generatedAt: "2026-12-29T13:00:15Z",
    modCount: 2,
    mods: [
      { fullName: "mdesantis1984/thiscloud-mod-herdr", name: "Thiscloud Mod Herdr", stars: 19, path: "", modNames: ["thiscloud-gentle-panel", "thiscloud-sidebar", "thiscloud-tabs"], previewUrl: "https://assets.herdr.dev/previews/c.png", hasPreview: true },
      { fullName: "other/mod", stars: 1, path: "" },
    ],
  };

  const foundLayout = findGalleryEntry(layoutsIndex, "mdesantis1984/thiscloud-mod-herdr", "layouts");
  assert.equal(foundLayout.listed, true);
  assert.equal(foundLayout.rank, 2);
  assert.equal(foundLayout.totalEntries, 3);
  assert.equal(foundLayout.name, "Thiscloud Mod Herdr");
  assert.equal(foundLayout.path, "herdr");
  assert.equal(foundLayout.previewApproved, true);
  assert.equal(foundLayout.indexedStars, 19);

  const foundMod = findGalleryEntry(modsIndex, "mdesantis1984/thiscloud-mod-herdr", "mods");
  assert.equal(foundMod.listed, true);
  assert.equal(foundMod.rank, 1);
  assert.equal(foundMod.totalEntries, 2);
  assert.equal(foundMod.path, "");
  assert.equal(foundMod.previewApproved, true);

  const missing = findGalleryEntry(layoutsIndex, "mdesantis1984/non-existent", "layouts");
  assert.equal(missing.listed, false);
  assert.equal(missing.rank, null);

  const snap = summarizeSnapshot({
    capturedAt: "2026-12-29T14:05:00Z",
    repo: { full_name: "mdesantis1984/thiscloud-mod-herdr", stargazers_count: 19 },
    releases: [],
    galleryLayoutsIndex: layoutsIndex,
    galleryModsIndex: modsIndex,
  });
  const text = formatTextReport(snap, null);
  assert.match(text, /Herdr Mods Hub:\s+LISTED \(#1\/2/);
  assert.match(text, /Herdr Layouts Hub:\s+LISTED \(#2\/3/);
});

test("metrics: computeDeltas calculates positive and zero diffs against previous snapshot", () => {
  const previous = {
    date: "2026-12-28",
    repo: { stars: 2, forks: 0, watchers: 1 },
    downloads: { totalInstallerDownloads: 56, totalAssetDownloads: 78 },
    traffic: { viewsCount: 28, viewsUniques: 12, clonesCount: 1257, clonesUniques: 284 },
  };
  const current = {
    date: "2026-12-29",
    repo: { stars: 15, forks: 3, watchers: 2 },
    downloads: { totalInstallerDownloads: 102, totalAssetDownloads: 140 },
    traffic: { viewsCount: 210, viewsUniques: 95, clonesCount: 1400, clonesUniques: 320 },
  };

  const delta = computeDeltas(current, previous);
  assert.equal(delta.sinceDate, "2026-12-28");
  assert.equal(delta.stars, 13);
  assert.equal(delta.forks, 3);
  assert.equal(delta.installerDownloads, 46);
  assert.equal(delta.assetDownloads, 62);
  assert.equal(delta.viewsUniques, 83);
  assert.equal(computeDeltas(current, null), null);
});

test("metrics: recordSnapshot upserts same-day entry and preserves prior days in JSONL history", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh-metrics-test-"));
  const historyPath = path.join(tmpDir, "metrics-history.jsonl");
  try {
    const day1 = summarizeSnapshot({
      capturedAt: "2026-12-28T18:00:00Z",
      repo: { full_name: "mdesantis1984/thiscloud-mod-herdr", stargazers_count: 1, forks_count: 0, subscribers_count: 1, open_issues_count: 0, topics: ["herdr-layout"] },
      releases: [],
      views: { count: 10, uniques: 4 },
      clones: { count: 20, uniques: 5 },
      referrers: [{ referrer: "herdr.dev", count: 8, uniques: 3 }],
      galleryIndex: { layouts: [] },
    });
    const firstWrite = recordSnapshot(historyPath, day1);
    assert.equal(firstWrite.previous, null);
    assert.equal(firstWrite.historyCount, 1);

    const day1Updated = { ...day1, capturedAt: "2026-12-28T22:00:00Z", repo: { ...day1.repo, stars: 3 } };
    const secondWrite = recordSnapshot(historyPath, day1Updated);
    assert.equal(secondWrite.historyCount, 1, "same UTC day should upsert instead of duplicating");

    const day2 = { ...day1, date: "2026-12-29", capturedAt: "2026-12-29T10:00:00Z", repo: { ...day1.repo, stars: 8 } };
    const thirdWrite = recordSnapshot(historyPath, day2);
    assert.equal(thirdWrite.historyCount, 2);
    assert.equal(thirdWrite.previous.date, "2026-12-28");
    assert.equal(thirdWrite.previous.repo.stars, 3);

    const text = formatTextReport(day2, computeDeltas(day2, thirdWrite.previous));
    assert.match(text, /Stars:\s+8\s+\(\+5/);
    assert.match(text, /herdr\.dev/);

    const md = formatMarkdownReport(day2, computeDeltas(day2, thirdWrite.previous));
    assert.match(md, /\| Stars \| 8 \| \+5 \|/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
