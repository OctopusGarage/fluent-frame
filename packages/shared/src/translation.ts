import type { HostRequest } from "./protocol.js";
export const engines = ["apple", "google", "cloud", "api", "codex", "claude", "chrome"] as const;
export type Engine = (typeof engines)[number];
export type Translation = {
  engine: Engine;
  target: string;
  mode: "quick" | "refine" | "learn";
  profile: string;
  enhance: boolean;
};

export function parseTranslation(value: unknown): Translation {
  if (!value || typeof value !== "object") throw Error("Invalid translation settings");
  const { engine, target, mode, profile, enhance } = value as Translation;
  if (
    !engines.includes(engine) ||
    typeof target !== "string" ||
    !/^[a-z]{2,3}(-[a-zA-Z]{2,8})?$/.test(target) ||
    typeof profile !== "string" ||
    !/^[a-zA-Z0-9_-]{1,48}$/.test(profile) ||
    typeof enhance !== "boolean" ||
    !["quick", "refine", "learn"].includes(mode)
  )
    throw Error("Invalid translation settings");
  const cli = engine === "claude" || engine === "codex";
  if (
    (cli && mode !== "learn") ||
    (!cli && engine !== "api" && mode !== "quick") ||
    (enhance && mode !== "quick") ||
    ((mode === "learn" || enhance) && target !== "zh-Hans")
  )
    throw Error("Unsupported translation mode or target");
  return { engine, target, mode, profile, enhance };
}

// A distinct wire type keeps older hosts from silently running the default CLI.
export type NativeRequest =
  | HostRequest
  | {
      id: string;
      type: "translateV1";
      request: HostRequest;
      translation: Translation;
    };
