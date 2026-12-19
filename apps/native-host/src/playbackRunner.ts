import { assertBatchOutput, parseSrt, type AgentOutput } from "@fluent-frame/shared";
import { formatCue, mergeAgentOutputs } from "./agentBatcher.js";
import type { AgentRunner } from "./agentTypes.js";

export type Playback = { positionMs: number; cancelled?: boolean; signal?: AbortSignal };
export function scheduleCaptions(
  run: AgentRunner,
  playback: Playback | undefined,
  concurrency: number,
  plain: boolean,
): AgentRunner {
  return async (text, options = {}) => {
    const cues = parseSrt(text);
    if (!cues.length) throw Error("No captions");
    const previous = options.resumeFrom?.output;
    const outputs: AgentOutput[] = previous && !!previous.translationOnly === plain ? [previous] : [];
    const done = new Set(outputs.flatMap((o) => o.subtitles.map((s) => s.id)));

    const pending = cues.filter((c) => !done.has(c.id));
    if (pending.length + done.size !== cues.length) throw Error("Invalid checkpoint");
    const totalBatches = cues.length;
    let failure: unknown;
    let commit = Promise.resolve();
    let first = true;
    let lastPosition = playback?.positionMs;
    // A long, healthy stream is not evidence of throttling. Keep both workers
    // and adapt window size to leave headroom below the 90 second request timeout.
    let windowSize = 20;
    const parallelLearning = !plain && concurrency > 1;
    function merged() {
      const result = mergeAgentOutputs([...outputs].sort((a, b) => a.subtitles[0]!.id - b.subtitles[0]!.id));
      if (plain) result.translationOnly = true;
      assertBatchOutput(result);
      return result;
    }
    async function worker() {
      while (pending.length && !failure && !playback?.cancelled) {
        const position = playback?.positionMs ?? 0;
        const index = pending.findIndex((c) => c.endMs > position);
        // Build three minutes ahead before backfilling the last 30 seconds for replay.
        const buffered = index === -1 || pending[index]!.startMs > position + 180000;
        const replay = buffered ? pending.findIndex((c) => c.endMs > position - 30000 && c.endMs <= position) : -1;
        const start = replay >= 0 ? replay : Math.max(0, index);
        const urgent =
          playback && (first || (lastPosition !== position && !buffered && pending[start]!.startMs <= position + 5000));
        first = false;
        lastPosition = position;
        // Reserve a small first response. Bound later work by text size and timeline gaps.
        const max = urgent ? (plain ? 1 : 4) : windowSize;
        let count = 1;
        let chars = pending[start]!.text.length;
        while (count < max && pending[start + count]) {
          const next = pending[start + count]!;
          if (next.startMs - pending[start + count - 1]!.endMs > 30000 || (chars += next.text.length) > 1800) break;
          count++;
        }
        const batch = pending.splice(start, count);
        const started = Date.now();
        try {
          const part = await run(
            batch.map(formatCue).join("\n\n"),
            playback && options.onPreview
              ? {
                  async onPreview({ output }) {
                    if (playback.cancelled) return;
                    await options.onPreview?.({
                      output,
                      completedBatches: output.subtitles.length,
                      totalBatches,
                    });
                  },
                }
              : {},
          );
          assertBatchOutput(part);
          if (
            !!part.translationOnly !== plain ||
            part.subtitles.length !== batch.length ||
            part.subtitles.some((s, i) => s.id !== batch[i]?.id || !s.chinese.trim())
          )
            throw Error("Incomplete caption window");
          if (parallelLearning && count >= 8) {
            const perCueMs = (Date.now() - started) / count;
            windowSize = Math.max(8, Math.min(20, Math.floor(45000 / Math.max(1, perCueMs))));
          }
          commit = commit.then(async () => {
            if (playback?.cancelled) return;
            outputs.push(part);
            const output = merged();
            // Each cue is an independent checkpoint unit, including out-of-order results.
            const completedBatches = output.subtitles.length;
            await options.onBatch?.({ output, completedBatches, totalBatches });
          });
          await commit;
        } catch (error) {
          failure = error || Error("Caption generation failed");
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (failure) throw failure;
    if (playback?.cancelled) throw Error("Playback disconnected");
    return merged();
  };
}
