import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bindStudyLibrary, exportRows } from "../src/studyLibrary.js";

const entry = {
  videoId: "abcdefghijk",
  phrase: "all-action",
  meaningZh: "精彩",
  sentenceEnglish: "An all-action affair.",
  startMs: 23000,
  savedAt: "2026-01-09",
};
const data: Record<string, unknown> = {};
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
beforeEach(() => {
  document.body.innerHTML = readFileSync("src/popup.html", "utf8");
  for (const key of Object.keys(data)) delete data[key];
  vi.stubGlobal("chrome", {
    runtime: { sendMessage: async () => ({ type: "personalNotes", notes: [entry] }) },
    storage: {
      local: {
        get: async () => ({ ...data }),
        set: async (d: object) => Object.assign(data, d),
        remove: async (key: string) => delete data[key],
      },
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
it("stores reflections, filters by mastery, and schedules a phrase for tomorrow", async () => {
  const open = bindStudyLibrary();
  await open();
  expect(document.querySelector("article a")?.getAttribute("href")).toContain("t=23s");
  const input = document.querySelector(".study-entry textarea") as HTMLTextAreaElement;
  input.value = "My reflection";
  (document.querySelector(".study-entry button") as HTMLButtonElement).click();
  await vi.waitFor(() => expect(field("study-message").textContent).toContain("saved"));
  await open();
  expect((document.querySelector(".study-entry textarea") as HTMLTextAreaElement).value).toBe("My reflection");
  const press = (text: string) =>
    Array.from(document.querySelectorAll(".study-entry button"))
      .find((b) => b.textContent === text)!
      .dispatchEvent(new Event("click"));
  press("Mark known");
  await vi.waitFor(() => expect(field("study-list").textContent).toContain("Remove mastery"));
  press("Remove mastery");
  await vi.waitFor(() => expect(field("study-list").textContent).toContain("Mark known"));
  field("study-filter").value = "review";
  field("study-filter").dispatchEvent(new Event("change"));
  press("Show answer");
  press("Revisit tomorrow");
  await vi.waitFor(() => expect(field("study-list").children.length).toBe(0));
});
it("keeps locally mastered records readable without the helper", async () => {
  data['mastered:abcdefghijk:["all-action","精彩"]'] = entry;
  chrome.runtime.sendMessage = vi.fn().mockRejectedValue(new Error("offline"));
  await bindStudyLibrary()();
  expect(field("study-list").textContent).toContain("all-action");
  expect(field("study-message").textContent).toContain("unavailable");
});
it("escapes spreadsheet formulas, quotes and line breaks", () => {
  const rows = [["=test", 'he said "yes"', "a\nb"]];
  expect(exportRows(rows, "csv")).toBe(`"'=test","he said ""yes""","a b"`);
  expect(exportRows(rows, "tsv")).toContain("\t");
  expect(exportRows(rows, "md")).toContain("a b");
});
it("keeps reflections after removing mastery offline and groups repeated phrases across videos", async () => {
  const suffix = 'abcdefghijk:["all-action","精彩"]';
  data["mastered:" + suffix] = entry;
  data["reflection:" + suffix] = "Keep me";
  data['study:01234567890:["all-action","精彩"]'] = { ...entry, videoId: "01234567890" };
  chrome.runtime.sendMessage = vi.fn().mockRejectedValue(Error("offline"));
  const open = bindStudyLibrary();
  await open();
  const remove = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Remove mastery")!;
  remove.click();
  await vi.waitFor(() => expect(data["mastered:" + suffix]).toBeUndefined());
  await open();
  field("study-filter").value = "repeated";
  field("study-filter").dispatchEvent(new Event("change"));
  expect(document.querySelectorAll(".study-entry")).toHaveLength(2);
  expect(
    Array.from(document.querySelectorAll(".study-entry textarea"), (e) => (e as HTMLTextAreaElement).value),
  ).toContain("Keep me");
  expect(Array.from(document.querySelectorAll("#study-stats strong"), (s) => s.textContent)).toEqual([
    "1",
    "0",
    "2",
    "1",
  ]);
});
