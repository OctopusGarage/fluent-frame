export type Pronunciation = { word: string; ipa: string };

// A malformed optional hint must never invalidate a translation or trigger a retry.
// This checks form and grounding, not the accuracy of a pronunciation.
export function parsePronunciation(phrase: string, value: unknown): Pronunciation | undefined {
  if (!value || typeof value !== "object") return;
  const { word, ipa } = value as Record<string, unknown>;
  if (typeof word !== "string" || typeof ipa !== "string" || word.length > 48 || ipa.length > 80) return;
  const token = phrase.match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}]+)*/gu)
    ?.find(w => w.toLowerCase() === word.trim().toLowerCase());
  if (!token || !/^[a-z]{2,}$/i.test(token)) return;
  const sound = ipa.trim().replace(/^\/(.+)\/$/, "$1");
  if (!/^[ɑæɒɔəɚɛɜɝɪʊʌaeiouɐɡgpbtdkfθvðszʃʒhmnŋlɹrwjɾʔˈˌː.͡]+$/u.test(sound) ||
      !/[ɑæɒɔəɚɛɜɝɪʊʌaeiouɐ]/u.test(sound) || /[ˈˌ.]$|[ˈˌ.]{2}/u.test(sound) ||
      sound === token.toLowerCase()) return;
  return { word: token, ipa: sound };
}
