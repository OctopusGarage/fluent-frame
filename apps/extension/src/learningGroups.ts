import type { PhraseExplanation } from "@fluent-frame/shared";

// Match the existing mastery identity. Different glosses can be different senses.
export function senseKey(p: PhraseExplanation) {
  return JSON.stringify([p.phrase.trim().toLowerCase(), p.meaningZh.trim()]);
}

export function groupCards(cards: PhraseExplanation[]) {
  const groups = new Map<string, PhraseExplanation[]>();
  for (const card of cards) {
    const key = senseKey(card);
    const group = groups.get(key);
    if (group) group.push(card);
    else groups.set(key, [card]);
  }
  return [...groups.values()];
}

export function consistentLevels(cards: PhraseExplanation[]) {
  const overrides = new Map<string, NonNullable<PhraseExplanation["difficulty"]>>();
  for (const group of groupCards(cards)) {
    if (group.length < 2) continue;
    // Resolve disagreement conservatively. Require a majority for either extreme.
    const level = (["advanced", "basic"] as const).find(
      value => group.filter(p => p.difficulty === value).length > group.length / 2,
    ) ?? "useful";
    for (const p of group) if (p.difficulty !== level) overrides.set(p.id, level);
  }
  return cards.map(p => {
    const difficulty = overrides.get(p.id);
    return difficulty ? { ...p, difficulty } : p;
  });
}
