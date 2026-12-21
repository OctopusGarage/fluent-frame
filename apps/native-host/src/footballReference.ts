import type { VideoReference } from "./videoContext.js";

type Person = { name?: string };
type Team = Person & { shortName?: string; lineup?: Person[]; bench?: Person[] };
type Match = {
  status: string;
  utcDate: string;
  homeTeam: Team;
  awayTeam: Team;
  score: { fullTime: { home: number; away: number } };
  goals?: { scorer?: Person; assist?: Person }[];
  referees?: Person[];
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const dayPattern = /\b20\d\d-\d\d-\d\d\b/g;
const scorePattern = /\b(\d{1,2})\s*[-–]\s*(\d{1,2})\b/g;
function fixture(title: string) {
  const dates = title.match(dayPattern);
  if (
    dates?.length !== 1 ||
    /\b(?:nba|basketball|nfl|gaming|simulation|predictions?|preview|eafc|fifa|efootball)\b/i.test(title)
  )
    return;
  const day = dates[0]!;
  const time = Date.parse(day);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day) return;
  const label = title.replace(day, " ");
  const scores = [...label.matchAll(scorePattern)];
  if (scores.length !== 1 || !/\b(?:vs?|highlights|goals?|football|soccer)\b/i.test(label)) return;
  const [_, home, away] = scores[0]!;
  return {
    day,
    end: new Date(time + 86400000).toISOString().slice(0, 10),
    home: Number(home),
    away: Number(away),
    label: " " + normalize(label) + " ",
  };
}

function position(label: string, team: Team) {
  const matches = [team.name, team.shortName]
    .filter((s): s is string => !!s)
    .map(normalize)
    .filter((n) => n.length >= 4 && label.includes(" " + n + " "))
    .sort((a, b) => b.length - a.length);
  if (!matches.length) return;
  const start = label.indexOf(" " + matches[0] + " ");
  return { start, end: start + matches[0]!.length };
}

// Opt in with a dedicated credential. Only the calendar day leaves the device.
export async function footballReference(
  title: string,
  token: string | undefined,
  signal?: AbortSignal,
): Promise<VideoReference | undefined> {
  if (!token || signal?.aborted) return;
  const f = fixture(title);
  if (!f) return;
  try {
    const timeout = AbortSignal.timeout(2500);
    const response = await fetch("https://api.football-data.org/v4/matches?dateFrom=" + f.day + "&dateTo=" + f.end, {
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { "X-Auth-Token": token, "X-Unfold-Lineups": "true", "X-Unfold-Goals": "true" },
    });
    if (!response.ok || !response.body) return;
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      bytes += chunk.length;
      if (bytes > 4 * 1024 * 1024) return;
      chunks.push(Buffer.from(chunk));
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString()) as { matches: Match[] };
    const matches = payload.matches.filter((m) => {
      if (
        m.status !== "FINISHED" ||
        m.utcDate.slice(0, 10) !== f.day ||
        m.score.fullTime.home !== f.home ||
        m.score.fullTime.away !== f.away
      )
        return false;
      const home = position(f.label, m.homeTeam),
        away = position(f.label, m.awayTeam);
      return home && away && home.end < away.start;
    });
    if (matches.length !== 1) return;
    const match = matches[0]!;
    const teams = [match.homeTeam, match.awayTeam];
    if (teams.some((t) => t.lineup?.length !== 11)) return;
    const people = [
      ...teams.flatMap((t) => t.lineup!),
      ...teams.flatMap((t) => t.bench ?? []),
      ...(match.referees ?? []),
    ];
    const valid = (s: unknown): s is string => typeof s === "string" && /^[\p{L}][\p{L}\p{M} .’'-]{1,59}$/u.test(s);
    const names = [...new Set(people.map((p) => p.name).filter(valid))].slice(0, 60).map((name) => ({ name }));
    const events = (match.goals ?? [])
      .flatMap((g) =>
        valid(g.scorer?.name)
          ? [g.scorer.name + " goal" + (valid(g.assist?.name) ? " assisted by " + g.assist.name : "")]
          : [],
      )
      .slice(0, 12);
    return { sport: "football", names, events };
  } catch {
    return;
  }
}
