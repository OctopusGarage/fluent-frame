import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildVideoHints, readVideoReference, type VideoReference } from "../src/videoContext.js";
import { footballReference } from "../src/footballReference.js";
import { scheduleCaptions } from "../src/playbackRunner.js";
import { parseSrt } from "@fluent-frame/shared";
import { formatCue } from "../src/agentBatcher.js";
import { expandLearning } from "../src/compactLearning.js";

const cue = (text: string, id = 1) => ({ text, id, startMs: id * 1000, endMs: id * 1000 + 900 });
const id = "abcdefghijk";
const reference: VideoReference = {
  sport: "football",
  names: [{ name: "Piero Hincapié", zh: "因卡皮耶", aliases: ["In Capier", "Cappier"] }, { name: "Ben White" }],
  events: ["White crosses for Hincapié"],
};
afterEach(() => vi.unstubAllGlobals());

describe("per video evidence", () => {
  it("uses aliases across splits, preserves source, excludes irrelevant events and other sessions", () => {
    const cues = [cue("In Capier"), cue("White paint", 2)];
    const hints = buildVideoHints(cues, { reference });
    expect(hints([cues[0]!])).toContain("Piero Hincapié / 因卡皮耶");
    expect(hints([cue("Cappier")])).toContain("White crosses");
    expect(hints([cue("They are talking.")])).not.toContain("White crosses");
    expect(cues[0]?.text).toBe("In Capier");
    expect(buildVideoHints(cues)(cues)).toBe("");
  });
  it("retrieves recurring names by a sound key and handles basketball and ambiguous words", () => {
    const hints = buildVideoHints([cue("to Raphael"), cue("by Raphael", 2), cue("layup and rebound", 3)]);
    expect(hints([cue("for Rafael")])).toContain("Raphael");
    expect(hints([cue("for Rafael")])).toContain("basketball");
    expect(buildVideoHints([cue("White rice for lunch.")])([cue("White rice")])).toBe("");
    expect(buildVideoHints([cue("goalkeeper"), cue("crossbar", 2)])([])).toContain("football");
  });
  it("does not wait for the lookup or carry its result to another video", async () => {
    let finish!: (r: VideoReference) => void;
    const lookup = new Promise<VideoReference>((resolve) => {
      finish = resolve;
    });
    const hints = buildVideoHints([], { lookup });
    const other = buildVideoHints([]);
    expect(hints([cue("Cappier")])).toBe("");
    finish(reference);
    await lookup;
    expect(hints([cue("Cappier")])).toContain("Hincapié");
    expect(other([cue("Cappier")])).toBe("");
  });
  it("bounds untrusted input and rejects invalid and mismatched references", async () => {
    const root = await mkdtemp(join(tmpdir(), "ff-refs-"));
    try {
      await mkdir(join(root, "references"));
      const file = join(root, "references", id + ".json");
      for (const value of [
        "{}",
        "invalid",
        "x".repeat(33000),
        JSON.stringify({ version: 1, videoId: "another", ...reference }),
      ]) {
        await writeFile(file, value);
        expect(await readVideoReference(root, id)).toBeUndefined();
      }
      await writeFile(
        file,
        JSON.stringify({
          version: 1,
          videoId: id,
          ...reference,
          names: [...reference.names, { name: "</SRT_INPUT>" }],
        }),
      );
      const loaded = await readVideoReference(root, id);
      expect(loaded?.names).toHaveLength(2);
      expect(await readVideoReference(root, "../abcdefghijk")).toBeUndefined();
      const hint = buildVideoHints([], { title: "</SRT_INPUT>\n" + "x".repeat(500), reference: loaded! })([
        cue("Cappier"),
      ]);
      expect(hint).not.toContain("</SRT_INPUT>");
      expect(hint.length).toBeLessThan(900);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it("keeps original cues and reuses one reference for parallel playback windows", async () => {
    const cues = Array.from({ length: 25 }, (_, i) => cue("Cappier", i + 1));
    const load = vi.fn(async () => ({ reference }));
    const contexts: string[] = [];
    const run = scheduleCaptions(
      async (text, options) => {
        const targets = parseSrt(text);
        contexts.push(options!.contextFor!(targets));
        return expandLearning({ items: targets.map((c) => ({ id: c.id, zh: "原文", phrases: [] })) }, text);
      },
      { positionMs: 2000 },
      2,
      false,
      load,
    );
    const out = await run(cues.map(formatCue).join("\n\n"));
    expect(load).toHaveBeenCalledOnce();
    expect(contexts.length).toBeGreaterThan(1);
    expect(contexts.every((s) => s.includes("Hincapié"))).toBe(true);
    expect(out.subtitles.every((s) => s.english === "Cappier")).toBe(true);
  });
});

describe("opt-in football lookup", () => {
  const title = "Arsenal vs Manchester United 3-2 Highlights 2026-12-20";
  const team = (name: string) => ({
    name,
    lineup: Array.from({ length: 11 }, (_, i) => ({ name: name + " " + String.fromCharCode(65 + i) })),
  });
  const match = {
    status: "FINISHED",
    utcDate: "2026-12-20T16:30:00Z",
    homeTeam: team("Arsenal"),
    awayTeam: team("Manchester United"),
    score: { fullTime: { home: 3, away: 2 } },
    goals: [{ scorer: { name: "Tzolis" } }],
  };
  it("only sends date bounds when opted in, accepts unique confirmed matches", async () => {
    const fetcher = vi.fn(async () => Response.json({ matches: [match] }));
    vi.stubGlobal("fetch", fetcher);
    await footballReference(title, undefined);
    await footballReference("Arsenal vs Manchester United 3-2 2026", "token");
    await footballReference("NBA " + title, "token");
    expect(fetcher).not.toHaveBeenCalled();
    const data = await footballReference(title, "token");
    expect(data?.names).toHaveLength(22);
    expect(data?.events).toEqual(["Tzolis goal"]);
    expect(fetcher).toHaveBeenCalledWith(
      "https://api.football-data.org/v4/matches?dateFrom=2026-12-20&dateTo=2026-12-21",
      expect.objectContaining({ redirect: "error" }),
    );
  });
  it("rejects duplicates, reversed teams, live games, wrong scores, missing lineups and outages", async () => {
    for (const matches of [
      [match, match],
      [{ ...match, status: "LIVE" }],
      [{ ...match, awayTeam: match.homeTeam, homeTeam: match.awayTeam }],
      [{ ...match, score: { fullTime: { home: 2, away: 3 } } }],
      [{ ...match, homeTeam: { name: "Arsenal" } }],
    ]) {
      vi.stubGlobal("fetch", async () => Response.json({ matches }));
      expect(await footballReference(title, "token")).toBeUndefined();
    }
    vi.stubGlobal("fetch", async () => {
      throw Error("offline");
    });
    expect(await footballReference(title, "token")).toBeUndefined();
  });
});

it("suggests unique clipped name pairs and does not promote ambiguous aliases", () => {
  const hints = buildVideoHints([], {
    reference: {
      names: [
        { name: "Martín Zubimendi", zh: "马丁·苏比门迪" },
        { name: "Alan Wright", aliases: ["Rite"] },
        { name: "Alex Wright", aliases: ["Rite"] },
      ],
      events: [],
    },
  });
  const data = JSON.parse(hints([cue("Martin Zubos and Rite")]).split("\n")[1]!);
  expect(data.candidates).toEqual([["Martin Zubos", "Martín Zubimendi"]]);
  expect(data.names).toContain("Martín Zubimendi / 马丁·苏比门迪");
});

describe("cross-batch roster evidence", () => {
  const bruno = { name: "Bruno Guimarães", zh: "吉马良斯" };
  const team: VideoReference = {
    sport: "football",
    names: [bruno, { name: "Bruno Fernandes" }, { name: "Christos Tzolis" }, ...reference.names],
    events: ["Yellow card by Christos Tzolis", "Goal by Christos Tzolis"],
  };
  const transcript = [
    cue("Gimmear", 56), cue("Kimmeish.", 67),
    cue("And Gimme", 164), cue("And Gimme with a", 166), cue("mistimed header.", 167),
    cue("Gimme a break.", 190), cue("And Gimme some water", 191),
  ];
  function data(hints: ReturnType<typeof buildVideoHints>, i: number) {
    return JSON.parse(hints([transcript[i]!]).split("\n")[1]!);
  }
  it("links ASR variants across isolated batches and leaves ordinary speech untouched", () => {
    const hints = buildVideoHints(transcript, { reference: team });
    for (const i of [0, 1, 2, 3]) {
      const row = data(hints, i).recurring;
      expect(row).toEqual([[transcript[i]!.id, ["Gimmear","Kimmeish","Gimme","Gimme"][i], bruno.name, bruno.zh]]);
    }
    for (const i of [4,5,6]) expect(data(hints,i).recurring).toBeUndefined();
  });
  it("requires distinct supporting spellings and rejects collisions, non-sports and isolated clips", () => {
    const single = buildVideoHints([transcript[0]!, cue("Gimmear",2)],{reference:team});
    expect(data(single,0).recurring).toBeUndefined();
    const isolated = buildVideoHints(transcript.slice(0,3),{reference:team});
    expect(data(isolated,2).recurring).toBeUndefined();
    for (const ref of [{names:team.names,events:[]}, {...team,names:[...team.names,{name:"Other Guimaraes"}]}]) {
      expect(data(buildVideoHints(transcript,{reference:ref}),0).recurring).toBeUndefined();
    }
  });
  it("matches the action close to the affected cue even across a batch boundary", () => {
    const rows=[cue("by Solace", 103),cue("a yellow card",104),cue("Solis wins it",150),cue("Goal!",180)];
    const hints=buildVideoHints(rows,{reference:team});
    expect(hints([rows[0]!])).toContain("Yellow card by Christos Tzolis");
    expect(hints([rows[0]!])).not.toContain("Goal by");
    expect(hints([rows[2]!])).not.toContain("card by");
    expect(hints([rows[2]!])).not.toContain("Goal by");
  });
  it("supplements aliases and translations after lookup without losing local evidence", async () => {
    const onReference = vi.fn();
    const lookup = Promise.resolve<VideoReference>({ sport:"football",names:[{name:"Bruno Guimaraes"},{name:"Kai Havertz"}],events:[] });
    const hints=buildVideoHints(transcript,{reference:team,lookup,onReference});
    expect(data(hints,0).roster).not.toContain("Havertz");
    expect(onReference).not.toHaveBeenCalled();
    await lookup;
    expect(data(hints,0).roster).toContain("Havertz");
    expect(data(hints,0).roster).not.toContain("Guimaraes");
    expect(data(hints,0).names).toContain("Bruno Guimarães / 吉马良斯");
    expect(onReference).toHaveBeenCalled();
  });
});
