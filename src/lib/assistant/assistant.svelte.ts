// The assistant as the screens see it: what it's set to, and a model download
// that keeps going while you move around the app.

import { api, errorMessage, type AssistantSettings } from "../api";
import { provider } from "./catalogue";

export interface Download {
  model: string;
  completed: number;
  total: number;
}

class Assistant {
  settings = $state<AssistantSettings | null>(null);
  /** Just turned on, so its page says what to do next. */
  fresh = $state(false);
  download = $state<Download | null>(null);
  /** Why the last download stopped, if it failed. */
  downloadError = $state<string | null>(null);

  async load() {
    this.settings = await api.assistant();
  }

  set(settings: AssistantSettings) {
    this.settings = settings;
  }

  /** "Off", "On · Claude", "On · Ollama". */
  get summary(): string {
    const s = this.settings;
    if (!s?.on || !s.provider) return "Off";
    return `On · ${s.provider === "ollama" ? "Ollama" : provider(s.provider).name}`;
  }

  /** Downloads a model into Ollama; resolves true once it's there. */
  async get(model: string, bytes: number): Promise<boolean> {
    if (this.download) return false;
    this.downloadError = null;
    this.download = { model, completed: 0, total: bytes };
    try {
      await api.ollamaDownload(model, (p) => {
        if (this.download && p.total > 0) this.download = { model, completed: p.completed, total: p.total };
      });
      return true;
    } catch (error) {
      const message = errorMessage(error);
      if (message !== "Stopped") this.downloadError = message;
      return false;
    } finally {
      this.download = null;
    }
  }

  stop() {
    void api.ollamaStopDownload();
  }
}

export const assistant = new Assistant();
