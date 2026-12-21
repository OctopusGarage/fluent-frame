import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sportsReference } from "../src/sportsReference.js";
import { buildVideoHints } from "../src/videoContext.js";
import { parseHostRequest } from "@fluent-frame/shared";

let root: string;
const request = vi.fn();
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ff-sport-"));
  vi.stubGlobal("fetch", request.mockReset());
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});
const cue = { text: "Havertz Fernandes Maguire", id: 1, startMs: 0, endMs: 800 };
const title = "Arsenal vs Man Utd 3-2 Extended Highlights 2026";
const players = (team: string) =>
  Array.from("abcdefghijk", (letter) => ({ name: team + " Player" + letter, min: "12" }));
function game() {
  const home_xi = players("Home"),
    away_xi = players("Away");
  home_xi[0]!.name = "Kai Havertz";
  away_xi[0]!.name = "Bruno Fernandes";
  away_xi[1]!.name = "Harry Maguire";
  return {
    sport: "football",
    match: {
      status: "finished",
      time: "2026-12-20T16:30:00Z",
      home_slug: "arsenal",
      away_slug: "manchester-united",
      home_score: "3",
      away_score: "2",
      lineups: { confirmed: true, home_xi, away_xi },
    },
  };
}
it("only accepts explicit opt-in", () => {
  const raw = { id: "q", type: "processVideo", videoId: "abcdefghijk", captionLanguage: "en" };
  expect(parseHostRequest({ ...raw, sportsLookup: "true" })).toEqual(raw);
  expect(parseHostRequest({ ...raw, sportsLookup: true })).toMatchObject({ sportsLookup: true });
});
it("keeps hints local until the response, then reuses the match and checks each transcript", async () => {
  let finish!: (r: Response) => void;
  request.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  const ctx = await sportsReference(root, title + " private", [cue]);
  const onReference = vi.fn();
  const hints = buildVideoHints([cue], { ...ctx, onReference });
  expect(hints([cue])).not.toContain("Kai Havertz");
  expect(request).toHaveBeenCalledWith(
    "https://sportscore.com/api/widget/match/?sport=football&slug=arsenal-vs-manchester-united&src=fluent-frame",
    expect.objectContaining({ credentials: "omit", redirect: "error" }),
  );
  finish(Response.json(game()));
  await ctx.lookup;
  expect(hints([cue])).toContain("Kai Havertz");
  expect(onReference).toHaveBeenCalledOnce();
  expect(
    (await sportsReference(root, "Man United vs Arsenal 2-3 Highlights 2026", [cue])).reference?.names,
  ).toHaveLength(22);
  expect(await sportsReference(root, title, [])).toEqual({});
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce(Response.json(game()));
  const fresh = await sportsReference(root, title, [cue], undefined, true);
  expect((await fresh.lookup)?.names).toHaveLength(22);
  expect(request).toHaveBeenCalledTimes(2);
});
it("matches NBA away first on the US game date and ignores nonparticipants", async () => {
  const home = players("Home"),
    away = players("Away");
  away[0]!.min = "0";
  request.mockResolvedValueOnce(new Response("", { status: 404 })).mockResolvedValueOnce(
    Response.json({
      sport: "basketball",
      match: {
        status: "finished",
        competition_slug: "national-basketball-association",
        time: "2026-12-20T02:00:00Z",
        home_slug: "denver-nuggets",
        away_slug: "los-angeles-lakers",
        box_score: { home, away },
      },
    }),
  );
  const ctx = await sportsReference(
    root,
    "Los Angeles Lakers vs Denver Nuggets Full Game Highlights - December 19, 2026 | NBA Season",
    [],
  );
  expect((await ctx.lookup)?.names).toHaveLength(21);
  expect(request).toHaveBeenCalledTimes(2);
});
it("accepts day-first dates without requiring a score and rejects rollover dates", async () => {
  request.mockResolvedValueOnce(Response.json(game()));
  expect((await (await sportsReference(root, "Arsenal v Man United 20 December 2026", [])).lookup)?.names).toHaveLength(
    22,
  );
  expect(await sportsReference(root, "Arsenal v Man United February 30, 2026", [])).toEqual({});
  expect(request).toHaveBeenCalledOnce();
});
it("avoids speculative lookups", async () => {
  for (const t of [
    "Arsenal vs United 2026",
    title + " prediction",
    title + " Chelsea",
    title + " 2025",
    title + " 1-1",
    "EA Sports " + title,
    "Lakers vs Nuggets 2026",
    "Lakers vs Nuggets 2026-02-30",
    "Arsenal vs Lakers 2026-02-12",
  ]) {
    expect(await sportsReference(root, t, [cue])).toEqual({});
  }
  expect(await sportsReference(root, title, [cue], AbortSignal.abort())).toEqual({});
  expect(request).not.toHaveBeenCalled();
});
it.each(["score", "date", "lineup", "team", "malformed", "unfinished"])(
  "rejects %s and limits retries",
  async (problem) => {
    const data = game(),
      m = data.match;
    if (problem === "score") m.away_score = "4";
    if (problem === "date") m.time = "2026-12-19T17:00:00Z";
    if (problem === "lineup") m.lineups.confirmed = false;
    if (problem === "team") m.home_slug = "chelsea";
    if (problem === "malformed") m.lineups.home_xi[0]!.name = "<script>";
    if (problem === "unfinished") m.status = "live";
    request.mockImplementation(async () => Response.json(data));
    const exact = title.replace("2026", "2026-12-20");
    expect(await (await sportsReference(root, exact, [cue])).lookup).toBeUndefined();
    expect(await sportsReference(root, exact, [cue])).toEqual({});
    expect(request).toHaveBeenCalledTimes(2);
  },
);
it("falls back on malformed, oversized, offline and cancelled responses", async () => {
  const control = new AbortController();
  request
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce(new Response("bad"))
    .mockResolvedValueOnce(new Response("x".repeat(1048577)))
    .mockImplementationOnce(() => {
      control.abort();
      return Response.json(game());
    });
  for (let i = 0; i < 4; i++)
    expect(await (await sportsReference(root, title, [cue], control.signal)).lookup).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(4);
});
