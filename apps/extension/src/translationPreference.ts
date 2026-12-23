import { parseTranslation, type Translation } from "@fluent-frame/shared";

// A missing preference follows the build default. Explicit null selects the configured CLI.
export async function readTranslationPreference(): Promise<Translation | undefined> {
  const { translation } = await chrome.storage.local.get("translation");
  return translationPreference(translation);
}

export function translationPreference(translation: unknown): Translation | undefined {
  if (translation === undefined) {
    return typeof __FF_DEFAULT_TRANSLATION__ === "undefined" ? undefined : __FF_DEFAULT_TRANSLATION__;
  }
  return translation === null ? undefined : parseTranslation(translation);
}
