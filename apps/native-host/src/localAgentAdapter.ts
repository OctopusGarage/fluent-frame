import type { AgentName } from "@fluent-frame/shared";
import type { AgentOutput } from "./agentTypes.js";

export type PreparedAgentBatch = {
  prompt: string;
  captionText: string;
  workingDirectoryPrefix: string;
};

export type LocalAgentAdapter = {
  name: AgentName | "api";
  runPreparedBatch(batch: PreparedAgentBatch): Promise<AgentOutput>;
};
