import { expandLearning } from "./compactLearning.js";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AgentName } from "@fluent-frame/shared";
import { createBatchedAgentRunner } from "./agentBatcher.js";
import type { AgentOutput, AgentRunner, AgentRunnerOptions } from "./agentTypes.js";
import type { LocalAgentAdapter } from "./localAgentAdapter.js";
import { runClaude, runCodex } from "./localAgentProcess.js";
export type { AgentOutput, AgentBatchProgress, AgentRunnerOptions, AgentRunner } from "./agentTypes.js";

export async function existingPromptPath(
  moduleDir = dirname(fileURLToPath(import.meta.url)),
  cwd = process.cwd(),
): Promise<string> {
  const candidates = [
    join(moduleDir, "prompts", "youtube-learning-subtitles.md"),
    join(moduleDir, "..", "prompts", "youtube-learning-subtitles.md"),
    join(cwd, "apps", "native-host", "prompts", "youtube-learning-subtitles.md"),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next build layout.
    }
  }
  throw new Error("Prompt template not found");
}

function parseAgentError(error: unknown): never {
  if (error instanceof SyntaxError) {
    throw new Error("Invalid agent output");
  }
  throw error;
}

export async function createCodexRunner(codexPath: string, signal?: AbortSignal): Promise<AgentRunner> {
  const promptPath = await existingPromptPath();
  const promptTemplate = await readFile(promptPath, "utf8");
  const adapter: LocalAgentAdapter = {
    name: "codex",
    async runPreparedBatch(batch) {
      const dir = await mkdtemp(join(tmpdir(), "ff-codex-"));
      const outputPath = join(dir, "last-message.json");
      try {
        await runCodex(codexPath, batch.prompt, dir, outputPath, signal);
        return expandLearning(JSON.parse(await readFile(outputPath, "utf8")), batch.captionText);
      } catch (error) {
        parseAgentError(error);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
  return createBatchedAgentRunner(adapter, promptTemplate);
}

export async function createClaudeRunner(claudePath: string, signal?: AbortSignal): Promise<AgentRunner> {
  const promptPath = await existingPromptPath();
  const promptTemplate = await readFile(promptPath, "utf8");
  const adapter: LocalAgentAdapter = {
    name: "claude",
    async runPreparedBatch(batch) {
      const dir = await mkdtemp(join(tmpdir(), "ff-claude-"));
      try {
        const parsed = await runClaude(claudePath, batch.prompt, dir, signal);
        return expandLearning(parsed, batch.captionText);
      } catch (error) {
        parseAgentError(error);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
  return createBatchedAgentRunner(adapter, promptTemplate, "Return only the final JSON object in your result text.");
}

export async function createConfiguredRunner(
  agent: AgentName,
  paths: { codexPath: string; claudePath: string; playback?: { signal?: AbortSignal } },
): Promise<AgentRunner> {
  return agent === "claude"
    ? createClaudeRunner(paths.claudePath, paths.playback?.signal)
    : createCodexRunner(paths.codexPath, paths.playback?.signal);
}
