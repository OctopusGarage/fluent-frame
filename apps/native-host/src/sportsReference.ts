import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RawSubtitleCue } from "@fluent-frame/shared";
import { writeJsonFileAtomically } from "./jsonFile.js";
import { readSportDictionary, type VideoContext, type VideoReference } from "./videoContext.js";

const basketball =
  `atlanta-hawks boston-celtics brooklyn-nets charlotte-hornets chicago-bulls cleveland-cavaliers dallas-mavericks denver-nuggets detroit-pistons golden-state-warriors houston-rockets indiana-pacers los-angeles-clippers los-angeles-lakers memphis-grizzlies miami-heat milwaukee-bucks minnesota-timberwolves new-orleans-pelicans new-york-knicks oklahoma-city-thunder orlando-magic philadelphia-76ers phoenix-suns portland-trail-blazers sacramento-kings san-antonio-spurs toronto-raptors utah-jazz washington-wizards`.split(
    " ",
  );
const football =
  `arsenal aston-villa bournemouth brentford brighton-hove-albion burnley chelsea crystal-palace everton fulham hull-city ipswich-town leeds-united leicester-city liverpool manchester-city manchester-united newcastle-united nottingham-forest southampton sunderland tottenham-hotspur west-ham-united wolverhampton-wanderers barcelona real-madrid atletico-madrid bayern-munich borussia-dortmund paris-saint-germain juventus inter-milan ac-milan`.split(
    " ",
  );
const aliases: Record<string, string[]> = {
  "manchester-united": ["man utd", "man united", "manchester utd"],
  "manchester-city": ["man city"],
  "tottenham-hotspur": ["tottenham"],
  "west-ham-united": ["west ham"],
  "brighton-hove-albion": ["brighton"],
  "wolverhampton-wanderers": ["wolves"],
  "paris-saint-germain": ["psg"],
  "leeds-united": ["leeds"],
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const month =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const datePattern = new RegExp(
  String.raw`\b(?:20\d\d-\d\d-\d\d|(?:(?:${month})\.?\s+\d{1,2}|\d{1,2}\s+(?:${month})),?\s+20\d\d)\b`,
  "gi",
);
function fixture(title: string) {
  if (
    !/\b(vs?|highlights|goals?)\b/i.test(title) ||
    /\b(gaming|simulation|predictions?|preview|eafc|ea sports|fifa|efootball|2k\d*|nba2k\d*|women|u\d\d|youth|friendly|summer league|preseason)\b/i.test(
      title,
    )
  )
    return;
  const dates = title.match(datePattern) ?? [];
  const years = title.match(/\b20\d\d\b/g) ?? [];
  if (dates.length > 1 || years.length > 1) return;
  if (!dates.length && /\b\d{1,2}[/.]\d{1,2}[/.]20\d\d\b/.test(title)) return;
  const time = dates[0] ? Date.parse(dates[0] + " 00:00 UTC") : undefined;
  if (time !== undefined && !Number.isFinite(time)) return;
  const day = time === undefined ? undefined : new Date(time).toISOString().slice(0, 10);
  if (dates[0] && day) {
    if (
      /^20\d\d-/.test(dates[0])
        ? dates[0] !== day
        : Number(dates[0].match(/\b\d{1,2}\b/)?.[0]) !== Number(day.slice(-2))
    )
      return;
  }
  const scores = [...title.replace(datePattern, " ").matchAll(/\b(\d{1,3})\s*[-–:]\s*(\d{1,3})\b/g)];
  if (scores.length > 1 || (!day && !scores.length)) return;
  if (
    !years.length &&
    (!/\bhighlights\b/i.test(title) ||
      /\b(?:classic|throwback|retro|archive|season|revisited)\b/i.test(title) ||
      /\b(?:19\d\d|\d{1,2}[/.]\d{1,2})\b/.test(title))
  )
    return;
  const label = " " + normalize(title) + " ";
  const teams = [...football, ...basketball]
    .flatMap((slug) => {
      const nba = basketball.includes(slug);
      const names = [normalize(slug), ...(nba ? [slug.split("-").at(-1)!] : (aliases[slug] ?? []))];
      const positions = names.map((n) => label.indexOf(" " + n + " ")).filter((i) => i >= 0);
      return positions.length ? [{ slug, nba, index: Math.min(...positions) }] : [];
    })
    .sort((a, b) => a.index - b.index);
  const [a, b] = teams;
  if (!a || !b || teams.length !== 2 || a.nba !== b.nba || (!a.nba && /\bnba\b/i.test(title))) return;
  const sport = a.nba ? "basketball" : "football";
  return {
    sport,
    first: a.slug,
    second: b.slug,
    day,
    year: years[0],
    score: scores[0]?.slice(1).map(Number),
  } as const;
}
type Fixture = NonNullable<ReturnType<typeof fixture>>;
type Player = { name: string; min?: string; number?: string | number };
type Match = {
  home_slug: string;
  away_slug: string;
  status: string;
  competition_slug: string;
  time: string;
  home_score: string;
  away_score: string;
  lineups?: { confirmed: boolean; home_xi: Player[]; away_xi: Player[]; home_subs?: Player[]; away_subs?: Player[] };
  incidents?: {
    type: string;
    player: string;
    time?: number;
    player_in?: string;
    player_out?: string;
    home_score?: number;
    away_score?: number;
  }[];
  box_score?: { home: Player[]; away: Player[] };
};
const valid = (n: unknown): n is string => typeof n === "string" && /^[\p{L}][\p{L}\p{M} .’'-]{1,59}$/u.test(n);
function extract(f: Fixture, data: { sport: string; match?: Match }) {
  const m = data?.match;
  if (!m || data.sport !== f.sport || m.status !== "finished") return;
  const reverse = m.home_slug === f.second && m.away_slug === f.first;
  if (!reverse && (m.home_slug !== f.first || m.away_slug !== f.second)) return;
  const nba = f.sport === "basketball";
  if (nba && m.competition_slug !== "national-basketball-association") return;
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: nba ? "America/New_York" : "UTC" }).format(new Date(m.time));
  if (f.day ? day !== f.day : f.year && !day.startsWith(f.year + "-")) return;
  if (!f.year && !recent(day)) return;
  const scores = [m.home_score, m.away_score];
  if (reverse) scores.reverse();
  if (f.score && scores.some((s, i) => !/^\d{1,3}$/.test(String(s)) || Number(s) !== f.score![i])) return;
  const l = m.lineups;
  const active = (players?: Player[]) => players?.filter((p) => Number(p.min) > 0);
  const home = nba ? active(m.box_score?.home) : l?.home_xi;
  const away = nba ? active(m.box_score?.away) : l?.away_xi;
  if (
    !home ||
    !away ||
    (nba ? home.length < 5 || away.length < 5 : l?.confirmed !== true || home.length !== 11 || away.length !== 11)
  )
    return;
  const names = [...home, ...away, ...(nba ? [] : [...(l?.home_subs ?? []), ...(l?.away_subs ?? [])])].map(
    (p) => p.name,
  );
  if (names.length > 64 || !names.every(valid) || new Set(names).size !== names.length) return;
  const events =
    !nba && Array.isArray(m.incidents)
      ? m.incidents
          .slice(0, 128)
          .filter(
            (i) =>
              i && ["Goal", "Penalty goal", "Yellow card", "Red card"].includes(i.type) && names.includes(i.player),
          )
          .map((i) => i.type + " by " + i.player)
          .slice(0, 16)
      : [];
  const changes =
    !nba && Array.isArray(m.incidents)
      ? m.incidents
          .slice(0, 128)
          .filter((i) => i?.type === "Substitution")
          .map((i) => ({ minute: i.time ?? 0, incoming: i.player_in ?? "", outgoing: i.player_out ?? "" }))
      : [];
  const goals =
    !nba && Array.isArray(m.incidents)
      ? m.incidents
          .slice(0, 128)
          .filter((i) => i && names.includes(i.player) && ["Goal", "Penalty goal"].includes(i.type))
          .map((i) => ({ player: i.player, home: i.home_score, away: i.away_score }))
      : [];
  const shirts = [...home, ...away, ...(nba ? [] : [...(l?.home_subs ?? []), ...(l?.away_subs ?? [])])].map((p) => ({
    player: p.name,
    number: /^\d{1,2}$/.test(String(p.number)) ? String(p.number) : "",
  }));
  return { names, events, changes, goals, shirts, homeCount: home.length, awayCount: away.length, day };
}
function recent(day: unknown) {
  if (typeof day !== "string" || !/^20\d\d-\d\d-\d\d$/.test(day)) return false;
  const age = Date.now() - Date.parse(day);
  return age >= 0 && age < 14 * 86400000;
}
function corroborate(
  f: Fixture,
  names: string[],
  cues: RawSubtitleCue[],
  homeCount: number,
  awayCount: number,
): VideoReference | undefined {
  if (!f.day) {
    const words = new Set(
      normalize(
        cues
          .slice(0, 1000)
          .map((c) => c.text.slice(0, 200))
          .join(" "),
      ).split(" "),
    );
    const hits = new Set(
      names
        .map((n) => normalize(n).split(" ").at(-1)!)
        .filter(
          (n) =>
            n.length >= 5 &&
            !/^(white|mount|young|green|brown|james|smith|stone|stones|walker|cross|black|martin|power|grant)$/.test(
              n,
            ) &&
            words.has(n),
        ),
    );
    if (hits.size < 3) return;
    if (!f.year) {
      if (
        hits.size < 4 ||
        !Number.isInteger(homeCount) ||
        !Number.isInteger(awayCount) ||
        homeCount < 5 ||
        awayCount < 5 ||
        homeCount + awayCount > names.length
      )
        return;
      const distinct = (team: string[], other: string[]) =>
        team.some((n) => {
          const k = normalize(n).split(" ").at(-1)!;
          return hits.has(k) && !other.some((o) => normalize(o).split(" ").at(-1) === k);
        });
      const home = names.slice(0, homeCount),
        away = names.slice(homeCount, homeCount + awayCount);
      if (!distinct(home, away) || !distinct(away, home)) return;
    }
  }
  return { sport: f.sport, names: names.map((name) => ({ name })), events: [] };
}
async function fetchNames(f: Fixture, signal: AbortSignal) {
  for (const slug of [f.first + "-vs-" + f.second, f.second + "-vs-" + f.first]) {
    const response = await fetch(
      "https://sportscore.com/api/widget/match/?sport=" + f.sport + "&slug=" + slug + "&src=fluent-frame",
      { signal, redirect: "error", credentials: "omit" },
    ).catch((error) => {
      if (!signal.aborted && error instanceof TypeError && slug.startsWith(f.first + "-vs-")) return undefined;
      throw error;
    });
    if (!response) continue;
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status === 404 || ([502, 503, 504].includes(response.status) && slug.startsWith(f.first + "-vs-")))
        continue;
      throw Error("Sports reference unavailable");
    }
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > 1024 * 1024) {
        await reader.cancel();
        throw Error("Sports reference too large");
      }
      chunks.push(Buffer.from(value));
    }
    const names = extract(f, JSON.parse(Buffer.concat(chunks).toString()));
    if (names) return names;
  }
}
export async function sportsReference(
  root: string,
  title: string,
  cues: RawSubtitleCue[],
  signal?: AbortSignal,
  refresh = false,
): Promise<VideoContext> {
  const f = fixture(title);
  if (!f || signal?.aborted) return {};
  const dictionary = readSportDictionary(root, f.sport);
  const pair = [f.first, f.second].sort().join("_");
  const path = join(root, "sports", pair + ".json");
  const key = [
    "v4",
    f.day ?? f.year ?? "recent",
    ...(f.first < f.second ? (f.score ?? []) : (f.score?.slice().reverse() ?? [])),
  ].join("/");
  const context = async (game: NonNullable<Awaited<ReturnType<typeof fetchNames>>>) => {
    const { names, events, changes, goals, shirts, homeCount, awayCount, day } = game;
    if (!f.year && !recent(day)) return {};
    const reference = corroborate(f, names, cues, homeCount, awayCount);
    if (reference) {
      const entries = await dictionary;
      reference.names = reference.names.map((n) => ({ ...entries.get(normalize(n.name)), name: n.name }));
    }
    if (reference && f.sport === "football" && Array.isArray(goals)) {
      const checked = goals.slice(0, 16).flatMap((g) => {
        if (
          !g ||
          !names.includes(g.player) ||
          !Number.isInteger(g.home) ||
          !Number.isInteger(g.away) ||
          g.home! < 0 ||
          g.away! < 0 ||
          g.home! > 12 ||
          g.away! > 12 ||
          g.home! + g.away! === 0
        )
          return [];
        const score = [g.home!, g.away!].sort((a, b) => b - a).join("-");

        return [{ score, player: g.player }];
      });
      const unique = checked.filter((g) => checked.filter((t) => t.score === g.score).length === 1);
      if (unique.length) reference.goals = unique;
    }
    if (reference && Array.isArray(shirts)) {
      const rows = shirts
        .slice(0, 64)
        .filter((s) => s && names.includes(s.player) && typeof s.number === "string" && /^\d{1,2}$/.test(s.number));
      const unique = rows
        .filter((s) => rows.filter((t) => t.number === s.number).length === 1)
        .map(({ player, number }) => ({ player, number }));
      if (unique.length) reference.shirts = unique;
    }
    if (reference && Array.isArray(events))
      reference.events = events
        .slice(0, 16)
        .filter(
          (e) =>
            typeof e === "string" &&
            /^(?:Goal|Penalty goal|Yellow card|Red card) by /.test(e) &&
            names.includes(e.split(" by ")[1]!) &&
            e.split(" by ").length === 2,
        );
    if (reference && Array.isArray(changes)) {
      const checked = changes
        .slice(0, 16)
        .filter(
          (c) =>
            Number.isInteger(c?.minute) &&
            c.minute > 0 &&
            c.minute <= 130 &&
            names.includes(c.incoming) &&
            names.includes(c.outgoing) &&
            c.incoming !== c.outgoing,
        )
        .map(({ minute, incoming, outgoing }) => ({ minute, incoming, outgoing }));
      if (checked.length) reference.changes = checked;
    }
    return reference ? { reference } : {};
  };
  if (!refresh)
    try {
      const cache = JSON.parse(await readFile(path, "utf8"));
      const age = Date.now() - cache.saved;
      if (cache.key === key && age >= 0 && Array.isArray(cache.names)) {
        if (!cache.names.length && age < 900000) return {};
        if (
          (f.year || recent(cache.day)) &&
          age < 7 * 86400000 &&
          cache.names.length >= 10 &&
          cache.names.length <= 64 &&
          cache.names.every(valid)
        )
          return context(cache);
      }
    } catch {
      /* optional cache */
    }
  const timeout = AbortSignal.timeout(5000);
  const request = signal ? AbortSignal.any([timeout, signal]) : timeout;
  return {
    lookup: fetchNames(f, request)
      .then(async (game) => {
        if (request.aborted) return;
        await writeJsonFileAtomically(path, {
          key,
          saved: Date.now(),
          ...(game ?? { names: [] }),
        }).catch(() => {});
        if (!game || request.aborted) return;
        const result = await context(game);
        return request.aborted ? undefined : result.reference;
      })
      .catch(() => undefined),
  };
}
