import type { RawSubtitleCue } from "@fluent-frame/shared";
import type { VideoReference } from "./videoContext.js";

type Player = VideoReference["names"][number];
const key = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ø/g, "o")
    .replace(/[^a-z]/g, "");
const surname = (name: string) =>
  name
    .replace(/ (jr\.?|sr\.?|ii|iii|iv)$/i, "")
    .split(" ")
    .at(-1)!;

// Preserve local spellings, translations and aliases when an online roster arrives late.
export function supplement(local: VideoReference | undefined, remote: VideoReference) {
  if (!local) return remote;
  if (local.sport && local.sport !== remote.sport) return local;
  const expanded = local.names.map((player) => {
    if (player.name.includes(" ")) return player;
    const matches = remote.names.filter((p) => key(surname(p.name)) === key(player.name));
    return matches.length === 1 ? { ...player, name: matches[0]!.name } : player;
  });
  const known = new Set(expanded.map((p) => key(p.name)));
  const names = remote.names.filter((p) => !known.has(key(p.name)));
  return {
    ...remote,
    ...local,
    names: [...expanded, ...names].slice(0, 96),
    events: [...new Set([...local.events, ...remote.events])].slice(0, 24),
  };
}

// A rough pronunciation index for retrieval, never an instruction to replace text.
function spoken(s: string) {
  return key(s)
    .replace(/^gu([ie])/, "g$1")
    .replace(/^tz/, "s")
    .replace(/^g/, "k")
    .replace(/aes$/, "es")
    .replace(/ce$/, "s")
    .replace(/sh$/, "s")
    .replace(/(.)\1+/g, "$1")
    .replace(/[aeiou]+/g, (v) => v[0]!);
}
const consonants = (s: string) => s.replace(/[aeiou]/g, "");
function missingOne(short: string, long: string) {
  if (short.length !== long.length - 1) return false;
  for (let i = 1; i < long.length; i++) if (long.slice(0, i) + long.slice(i + 1) === short) return true;
  return false;
}
type Mention = { id: number; word: string; player: Player; strong: boolean; clipped: boolean };
export function rosterHints(cues: RawSubtitleCue[], reference?: VideoReference) {
  const byCue = new Map<number, Mention[]>();
  if (!reference?.sport) return byCue;
  const groups = new Map<string, { player: Player; form: string }[]>();
  const exact = new Set<string>();
  for (const player of reference.names) {
    const form = spoken(surname(player.name));
    for (const part of player.name.split(" ")) exact.add(key(part));
    if (form.length < 5) continue;
    const prefix = form.slice(0, 3);
    groups.set(prefix, [...(groups.get(prefix) ?? []), { player, form }]);
  }
  const pending: Mention[] = [];
  const clips = new Map<Player, Map<number, number>>();
  const variants = new Map<Player, Set<string>>();
  for (const cue of cues) {
    for (const match of cue.text.slice(0, 500).matchAll(/\b[A-Z][a-zA-Z]{4,24}\b/g)) {
      const word = match[0],
        raw = key(word);
      if (exact.has(raw)) continue;
      const form = spoken(word);
      const group = groups.get(form.slice(0, 3));
      if (!group) continue;
      const skeleton = consonants(form);
      const matches = group.filter(({ form: full }) => {
        const target = consonants(full);
        return (
          form === full ||
          (skeleton.length >= 3 && skeleton === target && form.length === full.length) ||
          (target.length >= 4 && skeleton.length >= 3 && missingOne(skeleton, target)) ||
          (target.length >= 4 && form.length >= 4 && full.startsWith(form.slice(0, -1)) && target.startsWith(skeleton))
        );
      });
      if (matches.length !== 1) continue;
      const { player, form: full } = matches[0]!;
      const clipped = skeleton.length < 3 && form !== full;
      if (clipped) {
        const tail = cue.text.slice(match.index + word.length).trim();
        if (!/\band\s*$/i.test(cue.text.slice(0, match.index)) || (tail && !/^with a\b/i.test(tail))) continue;
        if (!clips.has(player)) clips.set(player, new Map());
        clips.get(player)!.set(cue.id, cue.startMs);
      } else {
        if (!variants.has(player)) variants.set(player, new Set());
        variants.get(player)!.add(form);
      }
      pending.push({ id: cue.id, word, player, strong: form === full, clipped });
    }
  }
  for (const hit of pending) {
    const support = variants.get(hit.player)?.size ?? 0;
    if (!hit.strong && support < 2) continue;
    if (hit.clipped) {
      const times = clips.get(hit.player)!;
      const nearby = [-3, -2, -1, 1, 2, 3].some((offset) => {
        const other = times.get(hit.id + offset);
        return other !== undefined && Math.abs(other - times.get(hit.id)!) <= 8000;
      });
      if (!nearby) continue;
    }
    byCue.set(hit.id, [...(byCue.get(hit.id) ?? []), hit]);
  }
  return byCue;
}
