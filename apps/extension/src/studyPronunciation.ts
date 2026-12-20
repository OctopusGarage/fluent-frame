import type { PhraseExplanation } from "@fluent-frame/shared";
import { parsePronunciation } from "@fluent-frame/shared/dist/pronunciation.js";
import { pronunciationHint } from "./pronunciation.js";

// Don't infer readings for heteronyms even when a dictionary lists just one sense.
const ambiguous = new Set("read lead live wound wind record use used bass bow close tear minute object permit present produce refuse desert content address contract".split(" "));
const simple = new Set("morning afternoon evening hello tomorrow today yesterday everyone everybody something anything everything beautiful really always together people basketball birthday know knows known knowing wrote write writing".split(" "));
const tricky = /^(kn|wr|ps|gn)|ough|eigh|mb$|mn$|^(yacht|island|colonel|salmon|castle|sword|plumber|league|campaign|debt|squirrel|science)$/;

function candidates(card: PhraseExplanation) {
  return (card.phrase.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? [])
    .filter(w => /^[a-z]{4,32}$/.test(w) && !simple.has(w) && !ambiguous.has(w))
    .filter(w => tricky.test(w) || (card.difficulty !== "basic" && w.length >= 8))
    .sort((a,b) => b.length - a.length);
}

export function requestedWords(cards: PhraseExplanation[], supplement: boolean) {
  const words = new Set<string>();
  for (const card of cards) {
    const hint = parsePronunciation(card.phrase, card.pronunciation);
    if (hint) {
      const word = hint.word.toLowerCase();
      if (!ambiguous.has(word) && /^[a-z]{3,32}$/.test(word)) words.add(word);
    } else if (supplement && !pronunciationHint(card.phrase)) {
      for (const word of candidates(card)) words.add(word);
    }
  }
  return words;
}

export function enrich(card: PhraseExplanation, dict: Map<string,string>, supplement: boolean) {
  const hint = parsePronunciation(card.phrase, card.pronunciation);
  if (hint) {
    const word = hint.word.toLowerCase();
    const ipa = dict.get(word);
    // Preserve regional variants. Replace only grossly truncated or inflated readings.
    const size = (s: string) => s.replace(/[ˈˌː.]/gu, "").length;
    if (ipa && !ambiguous.has(word) && Math.abs(size(ipa) - size(hint.ipa)) >= 4) {
      return { ...card, pronunciation: { word: hint.word, ipa } };
    }
  } else if (supplement && !pronunciationHint(card.phrase)) {
    for (const word of candidates(card)) {
      const ipa = dict.get(word);
      if (!ipa) continue;
      const syllables = ipa.match(/aɪ|aʊ|eɪ|oʊ|ɔɪ|[ɑæɔəɚɛɝɪʊʌaeiou]/gu)?.length ?? 0;
      if (tricky.test(word) || syllables >= 4 || (syllables >= 3 && !ipa.startsWith("ˈ"))) {
        return { ...card, pronunciation: { word, ipa } };
      }
    }
  }
  return card;
}
