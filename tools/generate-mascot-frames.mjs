#!/usr/bin/env node
// Generates coherent, glossy 3D-shaded transparent RGBA PNG frame sequences for the
// borderless Thiscloud Shell AI mascot (idle breathing/blink + 12-frame fluid thinking
// animation with extended antennas, antenna-to-antenna electricity, and articulated arms,
// plus 6-frame transparent RGBA role animations for explorer, worker, verifier, tools).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/icons/mascots");

function deg(rad) {
  return (rad * 180) / Math.PI;
}

function fmt(n) {
  return Number(n).toFixed(2);
}

/**
 * Generates a deterministic organic jagged lightning polyline between two points.
 */
function buildLightningPoints(x1, y1, x2, y2, seed, amp = 11, segments = 8) {
  const pts = [[x1, y1]];
  for (let i = 1; i < segments; i += 1) {
    const t = i / segments;
    const env = Math.sin(t * Math.PI);
    const wave = Math.sin(seed * 2.13 + i * 2.71) * 0.65 + Math.cos(seed * 3.47 - i * 4.19) * 0.35;
    const x = x1 + (x2 - x1) * t + Math.sin(seed + i * 1.9) * 2.5 * env;
    const y = y1 + (y2 - y1) * t - 5 * env + wave * amp * env;
    pts.push([x, y]);
  }
  pts.push([x2, y2]);
  return pts.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(" ");
}

function renderArmSvg(side, shoulderX, shoulderY, upperDeg, lowerDeg, accent, accentLight) {
  const dir = side === "left" ? -1 : 1;
  // Upper arm length 30, forearm length 28
  return `
    <g transform="translate(${fmt(shoulderX)} ${fmt(shoulderY)}) rotate(${fmt(upperDeg)})">
      <!-- Shoulder ball socket -->
      <circle cx="0" cy="0" r="11" fill="url(#darkJointGrad)"/>
      <circle cx="${dir * -2}" cy="-3" r="4" fill="#ffffff" opacity="0.22"/>
      <!-- Upper arm capsule -->
      <rect x="-10" y="2" width="20" height="30" rx="10" fill="url(#whiteShellGrad)" stroke="#c7ccd8" stroke-width="1.2"/>
      <ellipse cx="${dir * -3}" cy="14" rx="3.2" ry="9" fill="#ffffff" opacity="0.65"/>
      <!-- Elbow pivot + forearm -->
      <g transform="translate(0 30) rotate(${fmt(lowerDeg)})">
        <circle cx="0" cy="0" r="8.2" fill="url(#darkJointGrad)"/>
        <circle cx="0" cy="0" r="3.4" fill="${accent}" opacity="0.85"/>
        <!-- Forearm -->
        <rect x="-8.5" y="1" width="17" height="25" rx="8.5" fill="url(#whiteShellGrad)" stroke="#c7ccd8" stroke-width="1.1"/>
        <ellipse cx="${dir * -2.6}" cy="11" rx="2.6" ry="7.5" fill="#ffffff" opacity="0.65"/>
        <!-- Cuff glow ring -->
        <rect x="-8.2" y="19" width="16.4" height="3.2" rx="1.6" fill="${accent}" opacity="0.9"/>
        <!-- Hand / mitt -->
        <ellipse cx="0" cy="28" rx="9" ry="7.5" fill="url(#darkJointGrad)"/>
        <ellipse cx="${dir * -2}" cy="26" rx="4.2" ry="2.6" fill="${accentLight}" opacity="0.55"/>
      </g>
    </g>
  `;
}

function renderRobotSvg({
  phase = 0,
  frameIdx = 0,
  active = false,
  blink = false,
  accent = "#ff9fb6",
  accentBright = "#ffd9e4",
  eyeGlow = "#ffd38a",
  eyeCore = "#fff6db",
  roleStyle = "orchestrator",
} = {}) {
  const twoPi = Math.PI * 2;
  const a = phase * twoPi;

  // Smooth organic motion curves
  const bodyBobY = active ? Math.sin(a) * 3.8 : Math.sin(a) * 1.8;
  const headTilt = active ? Math.sin(a - 0.5) * 3.2 : Math.sin(a) * 0.9;
  const headBobY = active ? Math.sin(a - 0.35) * 2.2 : Math.sin(a) * 0.8;

  // Telescopic antennas: extend clearly upward when thinking/active
  const antennaExtend = active ? 22 + Math.sin(a * 2) * 3.5 : 0;
  const antBaseY = 98;
  const antTipY = antBaseY - 40 - antennaExtend; // Idle: 58, Active: ~32-39
  const antLeftX = 56;
  const antRightX = 200;

  // Articulated arms: fluid expressive motion while thinking, gentle breath when idle
  let leftUpperDeg;
  let leftLowerDeg;
  let rightUpperDeg;
  let rightLowerDeg;

  if (!active) {
    leftUpperDeg = 18 + Math.sin(a) * 4;
    leftLowerDeg = -14 + Math.cos(a) * 3;
    rightUpperDeg = -18 - Math.sin(a) * 4;
    rightLowerDeg = 14 - Math.cos(a) * 3;
  } else if (roleStyle === "explorer") {
    leftUpperDeg = 42 + Math.sin(a) * 28;
    leftLowerDeg = -46 + Math.cos(a) * 20;
    rightUpperDeg = -32 + Math.cos(a) * 24;
    rightLowerDeg = 35 - Math.sin(a) * 22;
  } else if (roleStyle === "worker" || roleStyle === "tools") {
    leftUpperDeg = 38 + Math.sin(a) * 34;
    leftLowerDeg = -55 + Math.sin(a + 1.1) * 26;
    rightUpperDeg = -38 + Math.sin(a + Math.PI) * 34;
    rightLowerDeg = 55 + Math.sin(a + Math.PI + 1.1) * 26;
  } else {
    // Orchestrator / Verifier: expressive fluid alternating thinking/gesturing arms
    leftUpperDeg = 46 + Math.sin(a) * 32;
    leftLowerDeg = -52 + Math.cos(a - 0.4) * 28;
    rightUpperDeg = -46 + Math.sin(a + Math.PI * 0.85) * 32;
    rightLowerDeg = 52 - Math.cos(a + Math.PI * 0.85 - 0.4) * 28;
  }

  // Chest 3-LED chasing pulse
  const ledPulse = (idx) => {
    if (!active) return 0.85;
    const wave = 0.5 + 0.5 * Math.sin(a * 2 - idx * 1.4);
    return 0.35 + wave * 0.65;
  };

  // Visor eyes
  let eyesSvg;
  if (blink) {
    eyesSvg = `
      <line x1="87" y1="126" x2="112" y2="126" stroke="${eyeGlow}" stroke-width="5.5" stroke-linecap="round"/>
      <line x1="144" y1="126" x2="169" y2="126" stroke="${eyeGlow}" stroke-width="5.5" stroke-linecap="round"/>
    `;
  } else if (!active) {
    // Happy warm curved eyes (^ ^) matching original mascot
    eyesSvg = `
      <g filter="url(#eyeBloom)">
        <path d="M 85 130 Q 100 112 115 130" fill="none" stroke="${eyeGlow}" stroke-width="7.5" stroke-linecap="round"/>
        <path d="M 141 130 Q 156 112 171 130" fill="none" stroke="${eyeGlow}" stroke-width="7.5" stroke-linecap="round"/>
      </g>
      <path d="M 87 129 Q 100 114 113 129" fill="none" stroke="${eyeCore}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M 143 129 Q 156 114 169 129" fill="none" stroke="${eyeCore}" stroke-width="3.2" stroke-linecap="round"/>
    `;
  } else {
    // Active expressive glowing eyes shifting gently as it thinks
    const gazeX = Math.sin(a) * 4.5;
    const gazeY = Math.cos(a * 2) * 1.8;
    const pupilScale = 1 + 0.08 * Math.sin(a * 2);
    eyesSvg = `
      <g transform="translate(${fmt(gazeX)} ${fmt(gazeY)})">
        <g filter="url(#eyeBloom)">
          <ellipse cx="100" cy="124" rx="${fmt(12.5 * pupilScale)}" ry="${fmt(14 * pupilScale)}" fill="${eyeGlow}"/>
          <ellipse cx="156" cy="124" rx="${fmt(12.5 * pupilScale)}" ry="${fmt(14 * pupilScale)}" fill="${eyeGlow}"/>
        </g>
        <ellipse cx="100" cy="124" rx="${fmt(8.2 * pupilScale)}" ry="${fmt(9.8 * pupilScale)}" fill="${eyeCore}"/>
        <ellipse cx="156" cy="124" rx="${fmt(8.2 * pupilScale)}" ry="${fmt(9.8 * pupilScale)}" fill="${eyeCore}"/>
        <circle cx="96" cy="119" r="3.2" fill="#ffffff" opacity="0.95"/>
        <circle cx="152" cy="119" r="3.2" fill="#ffffff" opacity="0.95"/>
      </g>
    `;
  }

  // Electricity between left antenna tip and right antenna tip when thinking/active
  let electricSvg = "";
  if (active) {
    const mainBolt = buildLightningPoints(antLeftX, antTipY, antRightX, antTipY, frameIdx + 1.3, 15, 9);
    const subBolt = buildLightningPoints(antLeftX, antTipY, antRightX, antTipY, frameIdx * 1.9 + 5.7, 11, 7);
    const spark1X = antLeftX + 32 + Math.sin(a * 3) * 14;
    const spark1Y = antTipY - 11 + Math.cos(a * 2) * 6;
    const spark2X = antRightX - 34 + Math.cos(a * 3) * 14;
    const spark2Y = antTipY + 8 + Math.sin(a * 2) * 6;
    electricSvg = `
      <!-- Antenna-to-antenna outer electric aura -->
      <g filter="url(#electricGlow)">
        <polyline points="${mainBolt}" fill="none" stroke="${accent}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>
        <polyline points="${subBolt}" fill="none" stroke="${accentBright}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
      </g>
      <!-- Sharp electric bolts -->
      <polyline points="${mainBolt}" fill="none" stroke="${accentBright}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${mainBolt}" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${subBolt}" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>
      <!-- Crackling micro-sparks near tips -->
      <circle cx="${fmt(spark1X)}" cy="${fmt(spark1Y)}" r="2.2" fill="#ffffff" opacity="0.9"/>
      <circle cx="${fmt(spark2X)}" cy="${fmt(spark2Y)}" r="1.9" fill="${accentBright}" opacity="0.88"/>
      <circle cx="${fmt((antLeftX + antRightX) / 2 + Math.sin(a * 4) * 18)}" cy="${fmt(antTipY - 12 + Math.cos(a * 3) * 5)}" r="2.0" fill="#ffffff" opacity="0.82"/>
    `;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="whiteShellGrad" cx="38%" cy="24%" r="72%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="52%" stop-color="#eef1f6"/>
      <stop offset="86%" stop-color="#cfd5e2"/>
      <stop offset="100%" stop-color="#a7afc0"/>
    </radialGradient>
    <linearGradient id="headHighlightGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="visorGrad" cx="50%" cy="28%" r="75%">
      <stop offset="0%" stop-color="#262430"/>
      <stop offset="55%" stop-color="#111018"/>
      <stop offset="100%" stop-color="#07060a"/>
    </radialGradient>
    <linearGradient id="visorGloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.28"/>
      <stop offset="45%" stop-color="#ffffff" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="darkJointGrad" cx="35%" cy="30%" r="72%">
      <stop offset="0%" stop-color="#4e5263"/>
      <stop offset="55%" stop-color="#272936"/>
      <stop offset="100%" stop-color="#13141c"/>
    </radialGradient>
    <linearGradient id="antennaRodGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#9ca3b5"/>
      <stop offset="45%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#8b92a6"/>
    </linearGradient>
    <radialGradient id="bulbGrad" cx="38%" cy="34%" r="65%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="45%" stop-color="${active ? accentBright : "#ffebc0"}"/>
      <stop offset="100%" stop-color="${active ? accent : "#ffb36b"}"/>
    </radialGradient>
    <radialGradient id="bulbHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${active ? accentBright : "#ffd99c"}" stop-opacity="${active ? "0.95" : "0.6"}"/>
      <stop offset="50%" stop-color="${active ? accent : "#ffaa66"}" stop-opacity="${active ? "0.45" : "0.22"}"/>
      <stop offset="100%" stop-color="${active ? accent : "#ffaa66"}" stop-opacity="0"/>
    </radialGradient>
    <filter id="eyeBloom" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4.2" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
    <filter id="electricGlow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="4.8"/>
    </filter>
    <filter id="softShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#08040c" flood-opacity="0.38"/>
    </filter>
  </defs>

  <!-- Entire floating robot (NO box, NO background, pure transparent RGBA) -->
  <g transform="translate(0 ${fmt(bodyBobY)})" filter="url(#softShadow)">
    <!-- Soft subtle ground shadow under floating torso -->
    <ellipse cx="128" cy="244" rx="${fmt(42 - bodyBobY * 0.8)}" ry="5.5" fill="#09040d" opacity="0.34"/>

    <!-- Articulated Left & Right Arms (behind shoulder edges for clean 3D layering) -->
    ${renderArmSvg("left", 84, 184, leftUpperDeg, leftLowerDeg, accent, accentBright)}
    ${renderArmSvg("right", 172, 184, rightUpperDeg, rightLowerDeg, accent, accentBright)}

    <!-- Neck -->
    <rect x="114" y="164" width="28" height="17" rx="6" fill="url(#darkJointGrad)"/>
    <line x1="116" y1="171" x2="140" y2="171" stroke="#5b6074" stroke-width="1.6"/>
    <line x1="116" y1="176" x2="140" y2="176" stroke="#181923" stroke-width="1.6"/>

    <!-- Torso -->
    <path d="M 88 180 C 88 172, 102 170, 128 170 C 154 170, 168 172, 168 180 L 163 224 C 161 235, 148 240, 128 240 C 108 240, 95 235, 93 224 Z" fill="url(#whiteShellGrad)" stroke="#c7ccd8" stroke-width="1.3"/>
    <!-- Subtle torso accent trims -->
    <path d="M 91 188 Q 95 206 94 220" fill="none" stroke="${accent}" stroke-width="3.2" stroke-linecap="round" opacity="0.72"/>
    <path d="M 165 188 Q 161 206 162 220" fill="none" stroke="${accent}" stroke-width="3.2" stroke-linecap="round" opacity="0.72"/>
    <!-- Chest panel with 3 glowing status LEDs -->
    <rect x="104" y="191" width="48" height="26" rx="11" fill="url(#visorGrad)" stroke="#686d80" stroke-width="1.2"/>
    <circle cx="116" cy="204" r="3.6" fill="${eyeGlow}" opacity="${fmt(ledPulse(0))}"/>
    <circle cx="128" cy="204" r="3.6" fill="${eyeGlow}" opacity="${fmt(ledPulse(1))}"/>
    <circle cx="140" cy="204" r="3.6" fill="${eyeGlow}" opacity="${fmt(ledPulse(2))}"/>
    <circle cx="116" cy="204" r="1.7" fill="#ffffff" opacity="${fmt(ledPulse(0))}"/>
    <circle cx="128" cy="204" r="1.7" fill="#ffffff" opacity="${fmt(ledPulse(1))}"/>
    <circle cx="140" cy="204" r="1.7" fill="#ffffff" opacity="${fmt(ledPulse(2))}"/>

    <!-- Head + Ear-pods + Telescopic Antennas + Electricity -->
    <g transform="translate(0 ${fmt(headBobY)}) rotate(${fmt(headTilt)} 128 122)">
      <!-- Telescopic Antenna Rods (extend upward when active!) -->
      <rect x="${antLeftX - 2.6}" y="${fmt(antTipY + 4)}" width="5.2" height="${fmt(antBaseY - antTipY)}" rx="2.6" fill="url(#antennaRodGrad)"/>
      <rect x="${antRightX - 2.6}" y="${fmt(antTipY + 4)}" width="5.2" height="${fmt(antBaseY - antTipY)}" rx="2.6" fill="url(#antennaRodGrad)"/>
      ${active ? `
        <!-- Telescopic collar ring visible when antennas extend -->
        <rect x="${antLeftX - 4.5}" y="${fmt(antBaseY - 18)}" width="9" height="4.5" rx="2" fill="url(#darkJointGrad)"/>
        <rect x="${antRightX - 4.5}" y="${fmt(antBaseY - 18)}" width="9" height="4.5" rx="2" fill="url(#darkJointGrad)"/>
      ` : ""}

      <!-- Left & Right Ear Pods -->
      <g>
        <rect x="44" y="96" width="22" height="50" rx="11" fill="url(#whiteShellGrad)" stroke="#c2c8d6" stroke-width="1.3"/>
        <rect x="47" y="103" width="6" height="36" rx="3" fill="url(#darkJointGrad)"/>
        <line x1="62" y1="103" x2="62" y2="139" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" opacity="${active ? "0.95" : "0.65"}"/>

        <rect x="190" y="96" width="22" height="50" rx="11" fill="url(#whiteShellGrad)" stroke="#c2c8d6" stroke-width="1.3"/>
        <rect x="203" y="103" width="6" height="36" rx="3" fill="url(#darkJointGrad)"/>
        <line x1="194" y1="103" x2="194" y2="139" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" opacity="${active ? "0.95" : "0.65"}"/>
      </g>

      <!-- Main Rounded Chibi Helmet -->
      <rect x="59" y="66" width="138" height="104" rx="48" fill="url(#whiteShellGrad)" stroke="#c7cddb" stroke-width="1.5"/>
      <!-- Top cap detail -->
      <path d="M 103 68 Q 128 60 153 68" fill="none" stroke="#424658" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M 107 66 Q 128 60 149 66" fill="none" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>
      <!-- Subtle helmet seams -->
      <path d="M 78 86 Q 92 78 100 84" fill="none" stroke="#bcc3d3" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M 178 86 Q 164 78 156 84" fill="none" stroke="#bcc3d3" stroke-width="1.3" stroke-linecap="round"/>
      <!-- Glossy forehead highlight -->
      <ellipse cx="128" cy="83" rx="46" ry="13" fill="url(#headHighlightGrad)"/>

      <!-- Deep Curved Face Visor -->
      <rect x="74" y="88" width="108" height="70" rx="27" fill="url(#visorGrad)" stroke="#4c5163" stroke-width="2.2"/>
      <!-- Visor top glass reflection -->
      <path d="M 88 94 Q 128 89 168 94 Q 164 111 128 111 Q 92 111 88 94 Z" fill="url(#visorGloss)"/>

      <!-- Expressive Eyes -->
      ${eyesSvg}

      <!-- Electricity Arc Between Both Extended Antennas (active only) -->
      ${electricSvg}

      <!-- Glowing Antenna Bulbs + Halos -->
      <circle cx="${antLeftX}" cy="${fmt(antTipY)}" r="${active ? 22 : 13}" fill="url(#bulbHalo)"/>
      <circle cx="${antRightX}" cy="${fmt(antTipY)}" r="${active ? 22 : 13}" fill="url(#bulbHalo)"/>
      <circle cx="${antLeftX}" cy="${fmt(antTipY)}" r="${active ? 8.2 : 6.8}" fill="url(#bulbGrad)"/>
      <circle cx="${antRightX}" cy="${fmt(antTipY)}" r="${active ? 8.2 : 6.8}" fill="url(#bulbGrad)"/>
      <circle cx="${antLeftX - 2.2}" cy="${fmt(antTipY - 2.2)}" r="2.4" fill="#ffffff" opacity="0.95"/>
      <circle cx="${antRightX - 2.2}" cy="${fmt(antTipY - 2.2)}" r="2.4" fill="#ffffff" opacity="0.95"/>
    </g>
  </g>
</svg>`;
}

function renderBatchSvgsToPngs(jobs, tmpDir) {
  const cols = 6;
  const rows = Math.ceil(jobs.length / cols);
  const cell = 256;
  const sheetW = cols * cell;
  const sheetH = rows * cell;
  const cellsHtml = jobs
    .map((job, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      return `<div style="position:absolute;left:${col * cell}px;top:${row * cell}px;width:${cell}px;height:${cell}px;overflow:hidden">${job.svg}</div>`;
    })
    .join("\n");
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:${sheetW}px;height:${sheetH}px;background:transparent;overflow:hidden}</style></head>
<body>${cellsHtml}</body>
</html>`;
  const htmlPath = path.join(tmpDir, "sheet.html");
  const sheetPath = path.join(tmpDir, "sheet.png");
  const profileDir = path.join(tmpDir, "edge-profile");
  fs.writeFileSync(htmlPath, html, "utf8");

  execFileSync(
    "microsoft-edge",
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      `--user-data-dir=${profileDir}`,
      "--default-background-color=00000000",
      "--hide-scrollbars",
      "--force-device-scale-factor=2",
      `--window-size=${sheetW},${sheetH}`,
      `--screenshot=${sheetPath}`,
      `file://${htmlPath}`,
    ],
    { stdio: "ignore" },
  );

  for (let idx = 0; idx < jobs.length; idx += 1) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cropX = col * cell * 2;
    const cropY = row * cell * 2;
    execFileSync("magick", [
      sheetPath,
      "-crop", `${cell * 2}x${cell * 2}+${cropX}+${cropY}`,
      "+repage",
      "-resize", `${cell}x${cell}!`,
      "-strip",
      `PNG32:${jobs[idx].outPath}`,
    ]);
  }
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mascot-"));
  const jobs = [];
  try {
    // 1. Orchestrator Idle sequence (6 subtle breathing/blink frames; frame 0 is canonical idle.png)
    const idleCount = 6;
    for (let i = 0; i < idleCount; i += 1) {
      const svg = renderRobotSvg({
        phase: i / idleCount,
        frameIdx: i,
        active: false,
        blink: i === 4,
        accent: "#f29bb2",
        accentBright: "#ffd9e4",
        eyeGlow: "#ffd38a",
        eyeCore: "#fff7df",
        roleStyle: "orchestrator",
      });
      const outName = i === 0
        ? "mascot-orchestrator-idle.png"
        : `mascot-orchestrator-idle-${String(i + 1).padStart(2, "0")}.png`;
      jobs.push({ svg, outPath: path.join(OUT_DIR, outName) });
    }

    // 2. Orchestrator Thinking/Active sequence (12 fluid loopable frames with extended antennas, electricity, moving arms)
    const thinkCount = 12;
    for (let i = 0; i < thinkCount; i += 1) {
      const svg = renderRobotSvg({
        phase: i / thinkCount,
        frameIdx: i,
        active: true,
        accent: "#f29bb2",
        accentBright: "#ffe0eb",
        eyeGlow: "#ffd896",
        eyeCore: "#fff9e8",
        roleStyle: "orchestrator",
      });
      const outName = `mascot-orchestrator-think-${String(i + 1).padStart(2, "0")}.png`;
      jobs.push({ svg, outPath: path.join(OUT_DIR, outName) });
    }

    // 3. Role variants (6 fluid transparent RGBA frames each; frame 0 preserves canonical filename)
    const roles = [
      { key: "explorer", accent: "#60a5fa", accentBright: "#dbeafe", eyeGlow: "#7dd3fc", eyeCore: "#f0f9ff" },
      { key: "worker", accent: "#f59e0b", accentBright: "#fef3c7", eyeGlow: "#fcd34d", eyeCore: "#fffbeb" },
      { key: "verifier", accent: "#34d399", accentBright: "#d1fae5", eyeGlow: "#6ee7b7", eyeCore: "#ecfdf5" },
      { key: "tools", accent: "#c084fc", accentBright: "#f3e8ff", eyeGlow: "#d8b4fe", eyeCore: "#faf5ff" },
    ];
    const roleFrames = 6;
    for (const role of roles) {
      for (let i = 0; i < roleFrames; i += 1) {
        const svg = renderRobotSvg({
          phase: i / roleFrames,
          frameIdx: i + 3,
          active: true,
          accent: role.accent,
          accentBright: role.accentBright,
          eyeGlow: role.eyeGlow,
          eyeCore: role.eyeCore,
          roleStyle: role.key,
        });
        const outName = i === 0
          ? `mascot-${role.key}.png`
          : `mascot-${role.key}-${String(i + 1).padStart(2, "0")}.png`;
        jobs.push({ svg, outPath: path.join(OUT_DIR, outName) });
      }
    }

    renderBatchSvgsToPngs(jobs, tmpDir);
    console.log(`Generated ${jobs.length} fluid RGBA mascot frames in`, OUT_DIR);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
