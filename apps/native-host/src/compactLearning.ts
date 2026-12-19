import { assertAgentOutput, parseSrt, type AgentOutput, type PhraseExplanation } from "@fluent-frame/shared";

export function expandLearning(value: unknown, text: string): AgentOutput {
  const items = (value as { items?: unknown })?.items;
  if (!Array.isArray(items)) {
    assertAgentOutput(value);
    return value;
  }
  const source = parseSrt(text);
  if (items.length !== source.length) throw Error("Incomplete learning response");
  const phrases: PhraseExplanation[] = [];
  const subtitles = source.map(({ text: original, ...cue }, i) => {
    const item = items[i];
    if (
      item?.id !== cue.id ||
      !Array.isArray(item.phrases) ||
      !item.phrases.length ||
      typeof item.zh !== "string" ||
      !item.zh.trim() ||
      (item.en !== undefined && (typeof item.en !== "string" || !item.en.trim()))
    )
      throw Error("Invalid learning item");
    const phraseIds = item.phrases.map((phrase: PhraseExplanation, j: number) => {
      const id = "p-" + cue.id + "-" + j;
      phrases.push({ ...phrase, id, cueId: cue.id });
      return id;
    });
    return { ...cue, english: item.en ?? original, chinese: item.zh, phraseIds };
  });
  const result = { subtitles, phrases };
  assertAgentOutput(result);
  return result;
}
