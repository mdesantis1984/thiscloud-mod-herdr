/**
 * Official third-party brand icon registry (press kit / official repo marks)
 * for `Thiscloud Mod Herdr`.
 *
 * Pure JS module (no `gpui-kit` imports) so Node unit tests can verify every
 * registered icon exists on disk and maps deterministically to third-party apps,
 * CLIs, and AI providers.
 */

const BRAND_BASE = "mods/thiscloud-gentle-panel/icons/brands";

export const BRAND_ICONS = Object.freeze({
  "gentle-shell": Object.freeze({
    path: `${BRAND_BASE}/gentle-shell.png`,
    kind: "png",
    label: "Gentle Shell",
  }),
  "gentle-ai": Object.freeze({
    path: `${BRAND_BASE}/gentle-shell.png`,
    kind: "png",
    label: "Gentle AI",
  }),
  engram: Object.freeze({
    path: `${BRAND_BASE}/engram.png`,
    kind: "png",
    label: "Engram",
  }),
  pi: Object.freeze({
    path: `${BRAND_BASE}/pi.png`,
    kind: "png",
    label: "Pi",
  }),
  herdr: Object.freeze({
    path: `${BRAND_BASE}/herdr.png`,
    kind: "png",
    label: "Herdr",
  }),
  antigravity: Object.freeze({
    path: `${BRAND_BASE}/antigravity.png`,
    kind: "png",
    label: "Antigravity CLI",
  }),
  github: Object.freeze({
    path: `${BRAND_BASE}/github.svg`,
    kind: "svg",
    label: "GitHub",
  }),
  "github-copilot": Object.freeze({
    path: `${BRAND_BASE}/github-copilot.svg`,
    kind: "svg",
    label: "GitHub Copilot",
  }),
  anthropic: Object.freeze({
    path: `${BRAND_BASE}/anthropic.svg`,
    kind: "svg",
    label: "Anthropic",
  }),
  openai: Object.freeze({
    path: `${BRAND_BASE}/openai.svg`,
    kind: "svg",
    label: "OpenAI",
  }),
  google: Object.freeze({
    path: `${BRAND_BASE}/google.svg`,
    kind: "svg",
    label: "Google",
  }),
  "google-gemini": Object.freeze({
    path: `${BRAND_BASE}/google-gemini.svg`,
    kind: "svg",
    label: "Google Gemini",
  }),
  xai: Object.freeze({
    path: `${BRAND_BASE}/xai.svg`,
    kind: "svg",
    label: "xAI",
  }),
  mistral: Object.freeze({
    path: `${BRAND_BASE}/mistral.svg`,
    kind: "svg",
    label: "Mistral",
  }),
  deepseek: Object.freeze({
    path: `${BRAND_BASE}/deepseek.svg`,
    kind: "svg",
    label: "DeepSeek",
  }),
  groq: Object.freeze({
    path: `${BRAND_BASE}/groq.svg`,
    kind: "svg",
    label: "Groq",
  }),
  openrouter: Object.freeze({
    path: `${BRAND_BASE}/openrouter.svg`,
    kind: "svg",
    label: "OpenRouter",
  }),
  huggingface: Object.freeze({
    path: `${BRAND_BASE}/huggingface.svg`,
    kind: "svg",
    label: "Hugging Face",
  }),
  nvidia: Object.freeze({
    path: `${BRAND_BASE}/nvidia.svg`,
    kind: "svg",
    label: "NVIDIA",
  }),
  meta: Object.freeze({
    path: `${BRAND_BASE}/meta.svg`,
    kind: "svg",
    label: "Meta",
  }),
  vercel: Object.freeze({
    path: `${BRAND_BASE}/vercel.svg`,
    kind: "svg",
    label: "Vercel",
  }),
  cloudflare: Object.freeze({
    path: `${BRAND_BASE}/cloudflare.svg`,
    kind: "svg",
    label: "Cloudflare",
  }),
  bedrock: Object.freeze({
    path: `${BRAND_BASE}/bedrock.svg`,
    kind: "svg",
    label: "Amazon Bedrock",
  }),
  azure: Object.freeze({
    path: `${BRAND_BASE}/azure.svg`,
    kind: "svg",
    label: "Microsoft Azure",
  }),
  moonshot: Object.freeze({
    path: `${BRAND_BASE}/moonshot.svg`,
    kind: "svg",
    label: "Moonshot AI",
  }),
  kimi: Object.freeze({
    path: `${BRAND_BASE}/kimi.svg`,
    kind: "svg",
    label: "Kimi",
  }),
  qwen: Object.freeze({
    path: `${BRAND_BASE}/qwen.svg`,
    kind: "svg",
    label: "Qwen",
  }),
  xiaomi: Object.freeze({
    path: `${BRAND_BASE}/xiaomi.svg`,
    kind: "svg",
    label: "Xiaomi",
  }),
  minimax: Object.freeze({
    path: `${BRAND_BASE}/minimax.svg`,
    kind: "svg",
    label: "MiniMax",
  }),
  together: Object.freeze({
    path: `${BRAND_BASE}/together.svg`,
    kind: "svg",
    label: "Together",
  }),
  fireworks: Object.freeze({
    path: `${BRAND_BASE}/fireworks.svg`,
    kind: "svg",
    label: "Fireworks",
  }),
  cerebras: Object.freeze({
    path: `${BRAND_BASE}/cerebras.svg`,
    kind: "svg",
    label: "Cerebras",
  }),
  zai: Object.freeze({
    path: `${BRAND_BASE}/zai.svg`,
    kind: "svg",
    label: "Z.AI",
  }),
  opencode: Object.freeze({
    path: `${BRAND_BASE}/opencode.svg`,
    kind: "svg",
    label: "OpenCode",
  }),
});

/**
 * Returns true when an icon path points to a raster image (`.png`, `.webp`, `.jpg`)
 * that should be rendered with GPUI `image(path)` rather than monochrome `svg(path)`.
 */
export function isRasterIconPath(iconPath) {
  return typeof iconPath === "string" && /\.(png|jpe?g|webp)$/i.test(iconPath.trim());
}

/**
 * Resolves a third-party app, CLI, changelog product, integration item, or AI provider
 * identifier/display name to its official brand icon entry `{ path, kind, label }`.
 * Returns `null` for internal modules or unrecognized names.
 */
export function resolveBrandIcon(keyOrName) {
  if (typeof keyOrName !== "string") return null;
  const raw = keyOrName.trim().toLowerCase();
  if (!raw) return null;

  if (BRAND_ICONS[raw]) return BRAND_ICONS[raw];

  // Apps, CLIs & ecosystem tools
  if (raw === "gentle-stack" || raw === "gentle stack" || raw.startsWith("gentle-shell") || raw.startsWith("gentle shell")) {
    return BRAND_ICONS["gentle-shell"];
  }
  if (raw === "gentle-ai" || raw === "gentle ai") return BRAND_ICONS["gentle-ai"];
  if (raw === "engram" || raw.includes("engram")) return BRAND_ICONS.engram;
  if (raw === "pi" || raw === "pi-standalone" || raw === "pi standalone" || raw === "pi-coding-agent") {
    return BRAND_ICONS.pi;
  }
  if (raw === "herdr" || raw === "herdr-app" || raw.startsWith("herdr ")) return BRAND_ICONS.herdr;
  if (raw === "agy-cli" || raw === "agy-account" || raw.includes("antigravity")) {
    return BRAND_ICONS.antigravity;
  }
  if (raw === "opencode" || raw.includes("opencode")) {
    return BRAND_ICONS.opencode;
  }

  // GitHub & Copilot (check Copilot before generic GitHub)
  if (raw.includes("copilot")) return BRAND_ICONS["github-copilot"];
  if (raw === "gh" || raw.includes("github")) return BRAND_ICONS.github;

  // AI providers
  if (raw.includes("anthropic") || raw.includes("claude")) return BRAND_ICONS.anthropic;
  if (raw.includes("openai") || raw.includes("codex") || raw.includes("chatgpt")) return BRAND_ICONS.openai;
  if (raw.includes("gemini") || raw === "google-ai-ultra") return BRAND_ICONS["google-gemini"];
  if (raw === "google" || raw.startsWith("google-") || raw.startsWith("google ")) return BRAND_ICONS.google;
  if (raw === "xai" || raw === "x.ai" || raw.includes("grok")) return BRAND_ICONS.xai;
  if (raw.includes("mistral")) return BRAND_ICONS.mistral;
  if (raw.includes("deepseek")) return BRAND_ICONS.deepseek;
  if (raw.includes("groq")) return BRAND_ICONS.groq;
  if (raw.includes("openrouter")) return BRAND_ICONS.openrouter;
  if (raw.includes("huggingface") || raw.includes("hugging face")) return BRAND_ICONS.huggingface;
  if (raw.includes("nvidia")) return BRAND_ICONS.nvidia;
  if (raw === "meta" || raw.startsWith("meta ") || raw.startsWith("meta-")) return BRAND_ICONS.meta;
  if (raw.includes("vercel")) return BRAND_ICONS.vercel;
  if (raw.includes("cloudflare")) return BRAND_ICONS.cloudflare;
  if (raw.includes("bedrock") || raw.includes("amazon")) return BRAND_ICONS.bedrock;
  if (raw.includes("azure")) return BRAND_ICONS.azure;
  if (raw.includes("kimi")) return BRAND_ICONS.kimi;
  if (raw.includes("moonshot")) return BRAND_ICONS.moonshot;
  if (raw.includes("qwen") || raw.includes("alibaba")) return BRAND_ICONS.qwen;
  if (raw.includes("xiaomi")) return BRAND_ICONS.xiaomi;
  if (raw.includes("minimax")) return BRAND_ICONS.minimax;
  if (raw.includes("together")) return BRAND_ICONS.together;
  if (raw.includes("fireworks")) return BRAND_ICONS.fireworks;
  if (raw.includes("cerebras")) return BRAND_ICONS.cerebras;
  if (raw === "zai" || raw.startsWith("zai-") || raw === "z.ai" || raw.includes("zhipu")) return BRAND_ICONS.zai;

  return null;
}
