import { learningContext } from "./learningContext.js";
import { IncompleteLearning } from "./compactLearning.js";
import {
  assertAgentOutput,
  parseSrt,
  type PhraseExplanation,
  type RawSubtitleCue,
  type SubtitleCue,
} from "@fluent-frame/shared";
import type { AgentOutput, AgentRunner, AgentRunnerOptions } from "./agentTypes.js";
import type { LocalAgentAdapter } from "./localAgentAdapter.js";

const MAX_CUES_PER_AGENT_BATCH = 20;
const MAX_AGENT_BATCH_ATTEMPTS = 2;

function msToSrtTime(value: number): string {
  const hours = Math.floor(value / 3_600_000);
  const minutes = Math.floor((value % 3_600_000) / 60_000);
  const seconds = Math.floor((value % 60_000) / 1000);
  const milliseconds = value % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(milliseconds).padStart(3, "0")}`;
}

export function formatCue(cue: RawSubtitleCue): string {
  return `${cue.id}
${msToSrtTime(cue.startMs)} --> ${msToSrtTime(cue.endMs)}
${cue.text}`;
}

export function prepareCaptionBatches(captionText: string): string[] {
  const cues = parseSrt(captionText);
  if (cues.length <= MAX_CUES_PER_AGENT_BATCH) {
    return [captionText];
  }

  const batches: string[] = [];
  for (let index = 0; index < cues.length; index += MAX_CUES_PER_AGENT_BATCH) {
    const batch = cues.slice(index, index + MAX_CUES_PER_AGENT_BATCH);
    const batchNumber = Math.floor(index / MAX_CUES_PER_AGENT_BATCH) + 1;
    const batchCount = Math.ceil(cues.length / MAX_CUES_PER_AGENT_BATCH);
    const formattedBatch = batch.map(formatCue).join("\n\n");
    batches.push(
      `NOTE: The source caption file is long. Process this ${MAX_CUES_PER_AGENT_BATCH}-cue batch ${batchNumber} of ${batchCount} only. Preserve these cue IDs and timings exactly.\n\n${formattedBatch}\n`,
    );
  }
  return batches;
}

function uniquePhraseId(preferredId: string, cueId: number, usedIds: Set<string>): string {
  if (!usedIds.has(preferredId)) {
    usedIds.add(preferredId);
    return preferredId;
  }
  const base = `${preferredId}-${cueId}`;
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

export function mergeAgentOutputs(outputs: AgentOutput[]): AgentOutput {
  if (outputs.length === 1) {
    return outputs[0]!;
  }

  const usedPhraseIds = new Set<string>();
  const subtitles: SubtitleCue[] = [];
  const phrases: PhraseExplanation[] = [];

  for (const output of outputs) {
    const phraseIdMap = new Map<string, string>();
    for (const phrase of output.phrases) {
      const nextId = uniquePhraseId(phrase.id, phrase.cueId, usedPhraseIds);
      phraseIdMap.set(phrase.id, nextId);
      phrases.push({ ...phrase, id: nextId });
    }
    for (const subtitle of output.subtitles) {
      subtitles.push({
        ...subtitle,
        phraseIds: subtitle.phraseIds.map((phraseId) => phraseIdMap.get(phraseId) ?? phraseId),
      });
    }
  }

  return {
    subtitles: subtitles.sort((left, right) => left.id - right.id),
    phrases: phrases.sort((left, right) => left.cueId - right.cueId),
  };
}

async function runAgentOverCaptionBatches(
  captionText: string,
  runBatch: (preparedCaptionText: string) => Promise<AgentOutput>,
  options: AgentRunnerOptions = {},
): Promise<AgentOutput> {
  const batches = prepareCaptionBatches(captionText);
  if (batches.length === 1) {
    if (options.resumeFrom?.totalBatches === 1 && options.resumeFrom.completedBatches >= 1) {
      assertAgentOutput(options.resumeFrom.output);
      return options.resumeFrom.output;
    }
    const output = await runBatch(batches[0]!);
    await options.onBatch?.({ output, completedBatches: 1, totalBatches: 1 });
    return output;
  }

  const resumeFrom = options.resumeFrom;
  const canResume =
    resumeFrom &&
    resumeFrom.totalBatches === batches.length &&
    resumeFrom.completedBatches > 0 &&
    resumeFrom.completedBatches < batches.length;
  const outputs: AgentOutput[] = canResume ? [resumeFrom.output] : [];
  let startIndex = 0;
  if (canResume) {
    assertAgentOutput(resumeFrom.output);
    startIndex = resumeFrom.completedBatches;
  }

  for (let index = startIndex; index < batches.length; index += 1) {
    const batch = batches[index]!;
    outputs.push(await runBatch(batch));
    const merged = mergeAgentOutputs(outputs);
    assertAgentOutput(merged);
    await options.onBatch?.({ output: merged, completedBatches: index + 1, totalBatches: batches.length });
  }
  const merged = mergeAgentOutputs(outputs);
  assertAgentOutput(merged);
  return merged;
}

function buildPrompt(promptTemplate: string, preparedCaptionText: string, instruction = ""): string {
  if (instruction) {
    return `${promptTemplate}\n\n${instruction}\n\n<SRT_INPUT>\n${preparedCaptionText}\n</SRT_INPUT>\n`;
  }
  return `${promptTemplate}\n\n<SRT_INPUT>\n${preparedCaptionText}\n</SRT_INPUT>\n`;
}

function shouldRetryAgentError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return !/(aborted|cancelled|HTTP (?:400|401|403|404|422|429|503)|CLI not found|ENOENT|EACCES|permission denied)/i.test(
    message,
  );
}

async function runPreparedBatchWithRetry(runBatch: () => Promise<AgentOutput>): Promise<AgentOutput> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_AGENT_BATCH_ATTEMPTS; attempt += 1) {
    try {
      return await runBatch();
    } catch (error) {
      lastError = error;
      if (attempt >= MAX_AGENT_BATCH_ATTEMPTS || !shouldRetryAgentError(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

export function createBatchedAgentRunner(
  adapter: LocalAgentAdapter,
  promptTemplate: string,
  instruction = "",
): AgentRunner {
  return async (captionText: string, options?: AgentRunnerOptions) => {
    const contextFor = options?.contextFor ?? learningContext(parseSrt(captionText));
    return runAgentOverCaptionBatches(
      captionText,
      async (preparedCaptionText) => {
        let remaining = preparedCaptionText;
        const accepted: AgentOutput[] = [];
        try {
          return await runPreparedBatchWithRetry(async () => {
            try {
              const part = await adapter.runPreparedBatch({
                captionText: remaining,
                prompt: buildPrompt(
                  promptTemplate,
                  remaining,
                  [instruction, contextFor(parseSrt(remaining))].filter(Boolean).join("\n"),
                ),
                workingDirectoryPrefix: `ff-${adapter.name}-`,
              });
              return mergeAgentOutputs([...accepted, part]);
            } catch (error) {
              if (error instanceof IncompleteLearning) {
                if (error.valid.subtitles.length) accepted.push(error.valid);
                remaining = parseSrt(remaining)
                  .filter((c) => error.missing.includes(c.id))
                  .map(formatCue)
                  .join("\n\n");
              }
              throw error;
            }
          });
        } catch (error) {
          if (accepted.length) {
            const missing = parseSrt(remaining).map((c) => c.id);
            throw new IncompleteLearning(mergeAgentOutputs(accepted), missing, error);
          }
          throw error;
        }
      },
      options,
    );
  };
}
