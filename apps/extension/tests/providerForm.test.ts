import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bindProviders } from "../src/providerForm.js";

const selection = { engine: "chrome", mode: "quick", profile: "default", target: "ja", enhance: false };
const get = (id: string) => document.getElementById(id) as HTMLInputElement;
function change(id: string, value: string) {
  const element = get(id);
  element.value = value;
  element.dispatchEvent(new Event("change", { bubbles: true }));
}
function mockStorage(translation: unknown) {
  const set = vi.fn().mockRejectedValue(Error("Storage unavailable"));
  vi.stubGlobal("chrome", { storage: { local: { get: async () => ({ translation }), set } } });
  return set;
}

beforeEach(async () => {
  document.open();
  document.write(await readFile(resolve(import.meta.dirname, "../src/popup.html"), "utf8"));
  document.close();
});
afterEach(() => vi.unstubAllGlobals());

it("prepares the selected pack with a gesture, closes its session and hides native actions", async () => {
  mockStorage(selection);
  const destroy = vi.fn();
  const create = vi.fn().mockResolvedValue({ destroy });
  vi.stubGlobal("Translator", { availability: async () => "downloadable", create });
  expect(await bindProviders(vi.fn())).toBe(false);
  expect(get("enqueue-current").hidden).toBe(true);
  expect(get("queue-card").hidden).toBe(true);
  get("prepare").click();
  await vi.waitFor(() => expect(destroy).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledWith({ sourceLanguage: "en", targetLanguage: "ja" });
  expect(get("pack-status").textContent).toContain("ready");
});

it("requires explicit enhancement consent, resets consent on provider change and validates model aliases", async () => {
  const set = mockStorage({ ...selection, engine: "apple" });
  expect(await bindProviders(vi.fn())).toBe(true);
  expect(get("agent").hidden).toBe(true);
  get("enhance").click();
  expect(get("target").disabled).toBe(true);
  expect(get("target").value).toBe("zh-Hans");
  expect(get("notice").textContent).toContain("full video");
  get("enhance").click();
  expect(get("target").value).toBe("ja");
  get("enhance").click();
  change("engine", "google");
  expect(get("enhance").checked).toBe(false);
  expect(get("notice").textContent).toContain("unofficial");
  change("engine", "api");
  expect(get("profile").parentElement!.hidden).toBe(false);
  change("mode", "learn");
  expect(get("target").disabled).toBe(true);
  change("mode", "refine");
  expect(get("target").disabled).toBe(false);
  get("profile").value = "https://untrusted.example";
  get("apply-provider").click();
  expect(get("pack-status").textContent).toContain("Invalid");
  expect(set).not.toHaveBeenCalled();
  get("profile").value = "local";
  get("apply-provider").click();
  await vi.waitFor(() => expect(get("pack-status").textContent).toContain("Storage unavailable"));
  expect(set).toHaveBeenCalledWith({
    translation: { ...selection, engine: "api", mode: "refine", profile: "local", target: "ja" },
  });
});

it("allows recovery from broken settings without polling the host", async () => {
  mockStorage({ engine: "unknown" });
  const status = vi.fn();
  expect(await bindProviders(status)).toBe(false);
  expect(status).toHaveBeenCalledWith(expect.stringContaining("Invalid settings"));
  change("engine", "chrome");
  get("prepare").click();
  expect(get("pack-status").textContent).toContain("unavailable");
});

it("uses the package default before any install event and honors explicit CLI selection", async () => {
  vi.stubGlobal("__FF_DEFAULT_TRANSLATION__", selection);
  mockStorage(undefined);
  expect(await bindProviders(vi.fn())).toBe(false);
  expect(get("engine").value).toBe("chrome");
  mockStorage(null);
  expect(await bindProviders(vi.fn())).toBe(true);
  expect(get("engine").value).toBe("");
});

it("keeps saved actions separate from unapplied settings", async () => {
  mockStorage({ ...selection, engine: "apple" });
  await bindProviders(vi.fn());
  expect(get("apply-provider").hidden).toBe(true);
  expect(get("generate").hidden).toBe(false);
  expect(get("mode").parentElement!.hidden).toBe(true);
  change("target", "fr");
  expect(get("generate").hidden).toBe(true);
  expect(get("apply-provider").hidden).toBe(false);
  expect(get("views").hidden).toBe(false);
  change("target", "ja");
  expect(get("generate").hidden).toBe(false);
  expect(get("views").hidden).toBe(false);
});

it("makes cloud correction and learning opt-in alongside local Chrome captions", async () => {
  const set = mockStorage(selection);
  await bindProviders(vi.fn());
  expect(get("refinement-profile").parentElement!.hidden).toBe(true);
  get("enhance").click();
  expect(get("refinement-profile").parentElement!.hidden).toBe(false);
  get("learning-profile").value = "study";
  get("refinement-profile").value = "fast";
  get("refinement-profile").dispatchEvent(new Event("input", { bubbles: true }));
  expect(get("notice").textContent).toContain("correction API");
  get("apply-provider").click();
  expect(set).toHaveBeenCalledWith({
    translation: {
      ...selection,
      enhance: true,
      target: "zh-Hans",
      learningProfile: "study",
      refinementProfile: "fast",
    },
  });
});

it("uses the host's Magpie profile for ChatGPT learning without exposing credentials", async () => {
  const set = mockStorage(selection);
  await bindProviders(vi.fn());
  change("engine", "magpie");
  expect(get("notice").textContent).toContain("ChatGPT");
  expect(get("target").disabled).toBe(true);
  get("apply-provider").click();
  expect(set).toHaveBeenCalledWith({
    translation: { engine: "api", mode: "learn", profile: "magpie", target: "zh-Hans", enhance: false },
  });
});
