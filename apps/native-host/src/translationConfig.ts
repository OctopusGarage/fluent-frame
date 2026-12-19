import { createHash } from "node:crypto";
import { join } from "node:path";
import { parseTranslation, type Translation } from "@fluent-frame/shared";
import type { HostConfig } from "./config.js";

export type ModelProfile = { baseUrl: string; model: string; keyEnv?: string; revision?: string; stream?: boolean };
export type TranslationScope = {
  settings: Translation;
  key: string;
  captions: string;
  model?: ModelProfile;
  learningModel?: ModelProfile;
};

export function scopeTranslation(config: HostConfig, selection: unknown): HostConfig {
  if (selection === undefined) return config;
  const settings = parseTranslation(selection);
  if (settings.engine === "chrome")
    throw Error("Chrome translation runs in a YouTube tab. Select a native provider to queue videos.");
  const raw = settings.engine === "api" ? config.models?.[settings.profile] : undefined;
  const model = raw && {
    baseUrl: raw.baseUrl,
    model: raw.model,
    ...(raw.stream === true ? { stream: true } : {}),
    ...(raw.keyEnv ? { keyEnv: raw.keyEnv } : {}),
    ...(raw.revision ? { revision: raw.revision } : {}),
  };
  if (settings.engine === "api") {
    if (!model || typeof model.model !== "string" || !model.model.trim() || typeof model.baseUrl !== "string")
      throw Error("Configure this model profile in ~/.fluent-frame/config.json");
    if (model.keyEnv && (typeof model.keyEnv !== "string" || !/^[A-Z_][A-Z0-9_]*$/.test(model.keyEnv)))
      throw Error("Invalid model credential name");
    let url: URL;
    try {
      url = new URL(model.baseUrl);
    } catch {
      throw Error("Invalid model endpoint");
    }
    model.baseUrl = url.href.replace(/\/+$/, "");
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(
        url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      )
    )
      throw Error("Model endpoint must use HTTPS or loopback HTTP");
  }
  const agent = settings.engine === "codex" || settings.engine === "claude" ? settings.engine : config.agent;
  const learningModel = settings.learningProfile
    ? scopeTranslation(config, {
        engine: "api",
        mode: "learn",
        enhance: false,
        target: "zh-Hans",
        profile: settings.learningProfile,
      }).translation?.model
    : undefined;
  const key = createHash("sha256")
    .update(JSON.stringify([settings, model, learningModel ?? (settings.enhance ? agent : null)]))
    .digest("hex")
    .slice(0, 32);
  const remote = config.remoteCache;
  if (remote.enabled && remote.basePath.length > 258) throw Error("Remote cache path is too long for variant storage");
  return {
    ...config,
    agent,
    translation: {
      settings,
      key,
      captions: config.cacheDir,
      ...(learningModel ? { learningModel } : {}),
      ...(model ? { model } : {}),
    },
    cacheDir: join(config.cacheDir, "variants", key),
    queueFile: config.queueFile + "." + key,
    remoteCache: remote.enabled ? { ...remote, basePath: remote.basePath + "/variants/" + key } : remote,
  };
}
