import type { AgentOutput, RawSubtitleCue } from "@fluent-frame/shared";
import type { VideoReference } from "./videoContext.js";

export type Play = { anchors: string[]; fact: string };
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ø/g, "o")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const valid = (s: unknown): s is string => typeof s === "string" && /^[\p{L}\d][\p{L}\p{M}\d .’'-]{2,109}$/u.test(s);
export function parsePlays(raw: unknown, names: VideoReference["names"]): Play[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set(names.map((p) => normalize(p.name).split(" ").at(-1)));
  return raw.slice(0, 40).flatMap((row) => {
    if (
      !valid(row?.fact) ||
      !Array.isArray(row.anchors) ||
      row.anchors.length < 2 ||
      row.anchors.length > 4 ||
      !row.anchors.every(valid)
    )
      return [];
    const tokens = normalize(row.fact).split(" ");
    if (!tokens.some((t) => known.has(t))) return [];
    const anchors: string[] = row.anchors.map(normalize);
    if (
      anchors.some((a) => a.length < 4 || anchors.some((b) => a !== b && (" " + b + " ").includes(" " + a + " "))) ||
      new Set(anchors).size !== anchors.length
    )
      return [];
    return [{ anchors, fact: row.fact }];
  });
}

// Resolve only a unique short sequence. The playback clock is unrelated to match minutes.
export function playEvidence(cues: RawSubtitleCue[], plays: Play[] = []) {
  const result = new Map<number, string[]>();
  if (!plays.length) return result;
  const lines = cues.map((c) => " " + normalize(c.text.slice(0, 500)) + " ");
  for (const { anchors, fact } of plays) {
    let found: number[] | undefined;
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i]!.includes(" " + anchors[0] + " ")) continue;
      const scope = cues.slice(i, i + 5).filter((c) => c.startMs - cues[i]!.startMs <= 14000);
      let at = 0;
      for (let k = 0; k < scope.length; k++) {
        const line = lines[i + k]!;
        let offset = 0;
        while (at < anchors.length) {
          const token = " " + anchors[at] + " ";
          const next = line.indexOf(token, offset);
          if (next < 0) break;
          at++;
          offset = next + token.length - 1;
        }
        if (at === anchors.length) {
          if (found) {
            found = [];
            break;
          }
          found = scope.slice(0, k + 1).map((c) => c.id);
          break;
        }
      }
      if (found?.length === 0) break;
    }
    for (const id of found ?? []) result.set(id, [...(result.get(id) ?? []), fact]);
  }
  return result;
}

// Keep evidence video-local. Only single-token changes at an unchanged position vote.
type Player = VideoReference["names"][number];
const tokens = (s: string) => normalize(s).split(" ");
const last = (s: string) => tokens(s).at(-1)!;
function oneSubstitution(a: string, b: string) {
  if (a.length !== b.length || a.length < 5 || a[0] !== b[0] || a.at(-1) !== b.at(-1)) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff === 1;
}
export function aliasIndex(cues: RawSubtitleCue[], output: AgentOutput, reference: VideoReference) {
  const roster = new Map<string, Player[]>();
  for (const p of reference.names) {
    const k = last(p.name);
    roster.set(k, [...(roster.get(k) ?? []), p]);
  }
  const byId = new Map(output.subtitles.map((s) => [s.id, s]));
  const votes = new Map<string, Map<Player, number>>();
  const examples = new Map<Player, string[]>();
  for (const c of cues) {
    const s = byId.get(c.id);
    if (!s || /存疑|听不清/.test(s.chinese)) continue;
    const before = tokens(c.text),
      after = tokens(s.english);
    if (before.length !== after.length) continue;
    for (const [i, k] of after.entries()) {
      const group = roster.get(k);
      const p = group?.[0];
      if (!p || group?.length !== 1) continue;
      const raw = before[i]!;
      if (raw === k || raw.length < 4 || roster.has(raw)) continue;
      if (!votes.has(raw)) votes.set(raw, new Map());
      const row = votes.get(raw)!;
      row.set(p, (row.get(p) ?? 0) + 1);
      const list = examples.get(p) ?? [];
      if (list.length < 6) list.push(raw);
      examples.set(p, list);
    }
  }
  return (value: string, line: string, facts: string[]) => {
    const raw = normalize(value).replace(/^a /, "");
    const direct = votes.get(raw);
    const found = new Map<Player, string[]>();
    if (direct && direct.size > 1) return found;
    for (const [p, list] of examples) {
      const supported = facts.some((f) => tokens(f).includes(last(p.name)));
      const short =
        raw.length >= 2 &&
        raw.length <= 3 &&
        /^[A-Z]/.test(value) &&
        /(?:here['’]s|looking to|picks out|breaks past|on the ball|crosses|shoots|drives)/i.test(line) &&
        [last(p.name), ...list].some((n) => n.startsWith(raw) || n.slice(1).startsWith(raw)) &&
        (supported || new Set(list).size >= 2);
      const repeated = (direct?.get(p) ?? 0) >= 2;
      const near =
        list.some((n) => oneSubstitution(n, raw)) && (supported || (list.length >= 2 && /\bagain\b/i.test(line)));
      if (short || repeated || near) found.set(p, list);
    }
    return found;
  };
}

// Never infer the match clock from YouTube time, which can jump during a replay.
export function substitutionHints(cues: RawSubtitleCue[], reference?: VideoReference) {
  const changes = reference?.changes;
  if (!changes?.length) return [];
  return cues
    .flatMap((c) => {
      const m =
        /\b(?:in (?:the )?(\d{1,3})(?:st|nd|rd|th) minute|(?:we are |we're )?(\d{1,3}) minutes? (?:gone|played))\b/i.exec(
          c.text,
        );
      if (!m || /\b(?:replay|earlier|ago|remember|back in|last week)\b/i.test(c.text)) return [];
      const minute = Number(m[1] ?? m[2]);
      if (minute < 1 || minute > 130) return [];
      const unavailable = changes.flatMap((change) =>
        minute === change.minute ? [] : [minute < change.minute ? change.incoming : change.outgoing],
      );
      return unavailable.length ? [[c.id, minute, unavailable.map(last)]] : [];
    })
    .slice(0, 2);
}

// Scores are matched without assuming the broadcaster uses home-first order.
export function matchActions(cues: RawSubtitleCue[], reference?: VideoReference) {
  const result = playEvidence(cues, reference?.plays);
  if (!reference?.goals?.length && !reference?.shirts?.length) return result;
  const numbers = [
    "nil",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
  ];
  const numeric = (v: string) => (/^\d+$/.test(v) ? Number(v) : numbers.indexOf(v));
  const score =
    /\b(nil|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})(?:\s*[-–]\s*|\s+)(nil|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\b/g;
  for (const [idx, c] of cues.entries()) {
    const line = c.text.slice(0, 500).toLowerCase();
    if (
      /\b(?:earlier|replay|last (?:week|season)|could|should|would|if|imagine|nearly|almost|still|stays?|remains?)\b/.test(
        line,
      )
    )
      continue;
    const add = (id: number, fact: string) => result.set(id, [...new Set([...(result.get(id) ?? []), fact])]);
    for (const m of line.matchAll(/\b(?:shirt number|wearing number|number)\s+(\d{1,2})\b/g)) {
      const row = reference.shirts?.find((s) => s.number === m[1]);
      if (row) add(c.id, "Shirt number " + row.number + " belongs to " + row.player);
    }
    if (!reference.goals?.length) continue;
    const hits = [...line.matchAll(score)];
    if (hits.length !== 1) continue;
    const m = hits[0]!;
    const key = [numeric(m[1]!), numeric(m[2]!)].sort((a, b) => b - a).join("-");
    const goal = reference.goals.find((g) => g.score === key);
    if (!goal) continue;
    const nearby = cues.slice(Math.max(0, idx - 2), idx + 1).filter((t) => c.startMs - t.startMs <= 6000);
    const action = nearby
      .slice()
      .reverse()
      .find(
        (t) =>
          /\b(?:scores?|scored|goal|lead|equalis(?:es|er)|equaliz(?:es|er)|turns it in|makes it|puts (?:it|them) (?:in|ahead))\b/i.test(
            t.text,
          ) &&
          !/\b(?:kick|disallowed|could|should|would|if|almost|nearly|earlier|replay|no goal|offside)\b/i.test(t.text),
      );
    if (!action) continue;
    for (const t of nearby.slice(nearby.indexOf(action)))
      add(t.id, "Scorer at " + key + " (either team order) was " + goal.player);
  }
  return result;
}
