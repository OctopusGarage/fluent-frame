import { parsePronunciation } from "@fluent-frame/shared/dist/pronunciation.js";
// Broad General American IPA. Exact forms only, since spelling alone cannot
// disambiguate words such as "lead" or predict a suffix's pronunciation.
const pronunciations = new Map(Object.entries({
  accidental: "ˌæksəˈdɛntəl",
  accidentally: "ˌæksəˈdɛntəli",
  affair: "əˈfɛr",
  adulation: "ˌædʒəˈleɪʃən",
  anticipation: "ænˌtɪsəˈpeɪʃən",
  apologize: "əˈpɑlədʒaɪz",
  apologise: "əˈpɑlədʒaɪz",
  apostrophe: "əˈpɑstrəfi",
  appreciate: "əˈpriʃieɪt",
  athletic: "æθˈlɛtɪk",
  audacious: "ɔˈdeɪʃəs",
  audience: "ˈɔdiəns",
  authentication: "ɔˌθɛntəˈkeɪʃən",
  awkward: "ˈɔkwɚd",
  boundaries: "ˈbaʊndəriz",
  business: "ˈbɪznəs",
  chaos: "ˈkeɪɑs",
  choir: "ˈkwaɪɚ",
  clinical: "ˈklɪnɪkəl",
  colleague: "ˈkɑliɡ",
  coincidence: "koʊˈɪnsədəns",
  composure: "kəmˈpoʊʒɚ",
  consecutive: "kənˈsɛkjətɪv",
  correspondence: "ˌkɔrəˈspɑndəns",
  courtesy: "ˈkɝtəsi",
  disbelief: "ˌdɪsbɪˈlif",
  desperate: "ˈdɛspərət",
  despicable: "dɪˈspɪkəbəl",
  embarrassed: "ɪmˈbɛrəst",
  embarrassing: "ɪmˈbɛrəsɪŋ",
  equation: "ɪˈkweɪʒən",
  essential: "ɪˈsɛnʃəl",
  exquisite: "ɪkˈskwɪzɪt",
  extraordinary: "ɪkˈstrɔrdəˌnɛri",
  eyebrow: "ˈaɪbraʊ",
  frenetic: "frəˈnɛtɪk",
  genre: "ˈʒɑnrə",
  hesitation: "ˌhɛzəˈteɪʃən",
  honorary: "ˈɑnəˌrɛri",
  horrendous: "hɔˈrɛndəs",
  integrity: "ɪnˈtɛɡrəti",
  intimidating: "ɪnˈtɪməˌdeɪtɪŋ",
  lingerie: "ˌlɑnʒəˈreɪ",
  magnificent: "mæɡˈnɪfəsənt",
  opportunity: "ˌɑpɚˈtunəti",
  oratorical: "ˌɔrəˈtɔrɪkəl",
  phenomenal: "fəˈnɑmənəl",
  physically: "ˈfɪzɪkəli",
  poise: "pɔɪz",
  possession: "pəˈzɛʃən",
  precision: "prɪˈsɪʒən",
  presidential: "ˌprɛzəˈdɛnʃəl",
  pronunciation: "prəˌnʌnsiˈeɪʃən",
  queue: "kju",
  refrigerator: "rɪˈfrɪdʒəˌreɪtɚ",
  responsibility: "rɪˌspɑnsəˈbɪləti",
  rhythm: "ˈrɪðəm",
  scenario: "səˈnɛrioʊ",
  sensational: "sɛnˈseɪʃənəl",
  spectacular: "spɛkˈtækjəlɚ",
  subtle: "ˈsʌtəl",
  symphony: "ˈsɪmfəni",
  thorough: "ˈθɝoʊ",
  though: "ðoʊ",
  throughout: "θruˈaʊt",
  tough: "tʌf",
  wholesome: "ˈhoʊlsəm",
}));

export function pronunciationHint(phrase: string, proposed?: unknown): string | undefined {
  const words = phrase.match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? [];
  const hint = parsePronunciation(phrase, proposed);
  if (hint) {
    const ipa = pronunciations.get(hint.word.toLowerCase()) ?? hint.ipa;
    return (words.length > 1 ? hint.word + " " : "") + "/" + ipa + "/";
  }
  for (const word of words) {
    const ipa = pronunciations.get(word.toLowerCase());
    if (ipa) return (words.length > 1 ? word + " " : "") + "/" + ipa + "/";
  }
}
