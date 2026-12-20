export type RawSubtitleCue = {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
};

function timeToMs(value: string): number | undefined {
  const normalized = value.trim().replace(",", ".");
  const match = /^(\d+):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(normalized);
  if (!match) {
    return undefined;
  }
  const [, hoursValue, minutesValue, secondsValue, millisecondsValue = "0"] = match;
  const hours = Number(hoursValue);
  const minutes = Number(minutesValue);
  const seconds = Number(secondsValue);
  const milliseconds = Number(millisecondsValue.padEnd(3, "0"));
  if (
    !Number.isSafeInteger(hours) ||
    !Number.isInteger(minutes) ||
    !Number.isInteger(seconds) ||
    !Number.isInteger(milliseconds)
  ) {
    return undefined;
  }
  return hours * 3_600_000 + minutes * 60_000 + seconds * 1000 + milliseconds;
}

export function parseSrt(content: string): RawSubtitleCue[] {
  const blocks = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim().split(/\n\n+/);
  const cues: RawSubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 3) {
      continue;
    }
    const id = Number(lines[0]);
    const [start, end] = lines[1]?.split(/\s+-->\s+/) ?? [];
    if (!Number.isInteger(id) || !start || !end) {
      continue;
    }
    const startMs = timeToMs(start);
    const endMs = timeToMs(end);
    if (startMs === undefined || endMs === undefined || endMs <= startMs) {
      continue;
    }
    const text = lines.slice(2).join(" ");
    // Auto captions sometimes put a sentence delimiter on screen for several seconds.
    // Preserve pauses (...), music symbols, numbers and the original IDs of speech.
    if (/^[.,，。]$/u.test(text)) continue;
    cues.push({ id, startMs, endMs, text });
  }
  return cues;
}

function vttTime(value: string): number | undefined {
  return timeToMs(/^\d{2}:\d{2}\./.test(value) ? "00:" + value : value);
}

function vttText(line: string): string {
  return line
    .replace(/<(?:\/?(?:c|i|b|u|v|lang|ruby|rt)(?:[.\s][^>]*)?|(?:\d+:)?\d{2}:\d{2}\.\d{3})>/gi, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

export function parseVtt(content: string): RawSubtitleCue[] {
  const blocks = content
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^WEBVTT.*\n/, "")
    .trim()
    .split(/\n\n+/);
  const cues: RawSubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (/^NOTE(?:\s|$)/.test(lines[0] ?? "")) continue;
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) {
      continue;
    }
    const [start, end] = lines[timingIndex]?.split(/\s+-->\s+/) ?? [];
    const textLines = lines.slice(timingIndex + 1);
    if (!start || !end || textLines.length === 0) {
      continue;
    }
    const startMs = vttTime(start);
    const endMs = vttTime(end.split(/\s+/)[0] ?? end);
    if (startMs === undefined || endMs === undefined || endMs <= startMs) {
      continue;
    }
    const clean = textLines.map(vttText).filter(Boolean);
    const previous = cues.at(-1);
    // YouTube repeats the last line in brief bridge cues and the next rolling cue.
    if (previous && startMs >= previous.startMs && startMs <= previous.endMs &&
        clean[0] === previous.text && /align:start/.test(end)) {
      if (clean.length === 1 && endMs - startMs <= 20) {
        previous.endMs = Math.max(previous.endMs, endMs);
        continue;
      }
      if (clean.length > 1) clean.shift();
    }
    if (!clean.length) continue;
    cues.push({
      id: cues.length + 1,
      startMs,
      endMs,
      text: clean.join(" "),
    });
  }
  return cues;
}

export function findCueAtMs<T extends { startMs: number; endMs: number }>(cues: T[], currentMs: number): T | undefined {
  return cues.find((cue) => cue.startMs <= currentMs && currentMs < cue.endMs);
}
