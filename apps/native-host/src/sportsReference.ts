import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RawSubtitleCue } from "@fluent-frame/shared";
import { writeJsonFileAtomically } from "./jsonFile.js";
import type { VideoContext, VideoReference } from "./videoContext.js";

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
  if (dates.length > 1 || years.length !== 1) return;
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
    year: years[0]!,
    score: scores[0]?.slice(1).map(Number),
  } as const;
}
type Fixture = NonNullable<ReturnType<typeof fixture>>;
type Player = { name: string; min?: string };
type Match = {
  home_slug: string;
  away_slug: string;
  status: string;
  competition_slug: string;
  time: string;
  home_score: string;
  away_score: string;
  lineups?: { confirmed: boolean; home_xi: Player[]; away_xi: Player[]; home_subs?: Player[]; away_subs?: Player[] };
  box_score?: { home: Player[]; away: Player[] };
};
const valid = (n: unknown): n is string => typeof n === "string" && /^[\p{L}][\p{L}\p{M} .’'-]{1,59}$/u.test(n);
function extract(f: Fixture, data: { sport: string; match?: Match }): string[] | undefined {
  const m = data?.match;
  if (!m || data.sport !== f.sport || m.status !== "finished") return;
  const reverse = m.home_slug === f.second && m.away_slug === f.first;
  if (!reverse && (m.home_slug !== f.first || m.away_slug !== f.second)) return;
  const nba = f.sport === "basketball";
  if (nba && m.competition_slug !== "national-basketball-association") return;
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: nba ? "America/New_York" : "UTC" }).format(new Date(m.time));
  if (f.day ? day !== f.day : !day.startsWith(f.year + "-")) return;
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
  return names;
}
function corroborate(f: Fixture, names: string[], cues: RawSubtitleCue[]): VideoReference | undefined {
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
  }
  return { sport: f.sport, names: names.map((name) => ({ name })), events: [] };
}
async function fetchNames(f: Fixture, signal: AbortSignal) {
  for (const slug of [f.first + "-vs-" + f.second, f.second + "-vs-" + f.first]) {
    const response = await fetch(
      "https://sportscore.com/api/widget/match/?sport=" + f.sport + "&slug=" + slug + "&src=fluent-frame",
      { signal, redirect: "error", credentials: "omit" },
    );
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status === 404) continue;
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
  const pair = [f.first, f.second].sort().join("_");
  const path = join(root, "sports", pair + ".json");
  const key = [f.day ?? f.year, ...(f.first < f.second ? (f.score ?? []) : (f.score?.slice().reverse() ?? []))].join(
    "/",
  );
  const context = (names: string[]) => {
    const reference = corroborate(f, names, cues);
    return reference ? { reference } : {};
  };
  if (!refresh)
    try {
      const cache = JSON.parse(await readFile(path, "utf8"));
      const age = Date.now() - cache.saved;
      if (cache.key === key && age >= 0 && Array.isArray(cache.names)) {
        if (!cache.names.length && age < 900000) return {};
        if (age < 7 * 86400000 && cache.names.length >= 10 && cache.names.length <= 64 && cache.names.every(valid))
          return context(cache.names);
      }
    } catch {
      /* optional cache */
    }
  const timeout = AbortSignal.timeout(5000);
  const request = signal ? AbortSignal.any([timeout, signal]) : timeout;
  return {
    lookup: fetchNames(f, request)
      .then(async (names) => {
        if (request.aborted) return;
        await writeJsonFileAtomically(path, { key, saved: Date.now(), names: names ?? [] }).catch(() => {});
        return names && !request.aborted ? context(names).reference : undefined;
      })
      .catch(() => undefined),
  };
}
