// Where the assistant can run, and the models offered for each. Providers
// change their models often, so the models offered are the ones a key can
// actually use (from its free model list), picked from these.

import type { ProviderId } from "../api";

export interface ModelChoice {
  id: string;
  name: string;
  note: string;
}

export interface ProviderInfo {
  id: ProviderId;
  /** The name on its card. */
  name: string;
  /** Who runs it, as people know them. */
  maker: string;
  runs: "here" | "cloud";
  /** Where to get a key, and how that page names it. */
  keyUrl: string | null;
  keySite: string | null;
  /**
   * Its price list. MATHOM doesn't say what a scan costs: prices change, and
   * a scan's cost depends on the model, the photo and how much it finds.
   */
  pricesUrl: string | null;
  models: ModelChoice[];
  /** The model picked unless someone picks another. */
  recommended: string;
  /** How its model names start, to offer models newer than these. */
  family: string;
}

/** Models Ollama can download that see pictures well, smallest last. */
export const OLLAMA_DOWNLOADS = [
  { id: "qwen3-vl:8b", bytes: 6.2e9, note: "Good at reading labels and receipts." },
  { id: "qwen3-vl:4b", bytes: 3.3e9, note: "Smaller, for computers with less memory." },
];

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "ollama",
    name: "On this computer",
    maker: "Ollama",
    runs: "here",
    keyUrl: null,
    keySite: null,
    pricesUrl: null,
    models: [],
    recommended: OLLAMA_DOWNLOADS[0].id,
    family: "",
  },
  {
    id: "anthropic",
    name: "Claude",
    maker: "Anthropic",
    runs: "cloud",
    keyUrl: "https://platform.claude.com/settings/keys",
    keySite: "platform.claude.com",
    pricesUrl: "https://claude.com/pricing#api",
    models: [
      { id: "claude-haiku-5-5", name: "Haiku 5.5", note: "Cheapest. Fine for clear photos." },
      { id: "claude-sonnet-5-5", name: "Sonnet 5.5", note: "Reads small print well." },
      { id: "claude-opus-5-5", name: "Opus 5.5", note: "Most careful, for crowded photos." },
    ],
    recommended: "claude-sonnet-5-5",
    family: "claude-",
  },
  {
    id: "openai",
    name: "OpenAI",
    maker: "OpenAI",
    runs: "cloud",
    keyUrl: "https://platform.openai.com/api-keys",
    keySite: "platform.openai.com",
    pricesUrl: "https://openai.com/api/pricing/",
    models: [
      { id: "gpt-6-luna", name: "GPT-6 Luna", note: "Cheapest. Fine for clear photos." },
      { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", note: "Reads small print well." },
      { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", note: "Most careful, for crowded photos." },
    ],
    recommended: "gpt-6.1-terra",
    family: "gpt-",
  },
  {
    id: "gemini",
    name: "Gemini",
    maker: "Google",
    runs: "cloud",
    keyUrl: "https://aistudio.google.com/apikey",
    keySite: "aistudio.google.com",
    pricesUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    models: [
      { id: "gemini-3.5-flash-lite", name: "3.5 Flash-Lite", note: "Cheapest. Fine for clear photos." },
      { id: "gemini-4-hydrogen", name: "4 Hydrogen", note: "Reads small print well." },
      { id: "gemini-4-neon", name: "4 Neon", note: "Most careful, for crowded photos." },
    ],
    recommended: "gemini-4-hydrogen",
    family: "gemini-",
  },
];

export function provider(id: ProviderId): ProviderInfo {
  return PROVIDERS.find((p) => p.id === id)!;
}

/**
 * The models a key can use, in the order offered. When it can use none of
 * these (the provider has moved on), the first few of its own of the same
 * family.
 */
export function usable(info: ProviderInfo, available: string[]): ModelChoice[] {
  const offered = info.models.filter((m) => available.includes(m.id));
  if (offered.length > 0 || available.length === 0) return offered.length > 0 ? offered : info.models;
  return available
    .filter((id) => id.startsWith(info.family))
    .slice(0, 3)
    .map((id) => ({ id, name: id, note: "" }));
}

/** The model to start with: the recommended one if it's usable, else the first. */
export function startingModel(info: ProviderInfo, available: string[]): string | null {
  const models = usable(info, available);
  return (models.find((m) => m.id === info.recommended) ?? models[0])?.id ?? null;
}

/** A model's name as people know it: "Sonnet 5.5", or Ollama's own name. */
export function modelName(providerId: ProviderId | null, model: string | null): string {
  if (!providerId || !model) return "";
  return provider(providerId).models.find((m) => m.id === model)?.name ?? model;
}

/** Any model's name as people know it, whichever provider it's from. */
export function anyModelName(model: string | null): string {
  if (!model) return "";
  return PROVIDERS.flatMap((p) => p.models).find((m) => m.id === model)?.name ?? model;
}

/** "6.2 GB" */
export function gigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}
