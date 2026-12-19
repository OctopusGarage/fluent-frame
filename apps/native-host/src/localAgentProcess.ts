import { spawn } from "node:child_process";

const AGENT_TIMEOUT_MS = 300_000;

function runAgentProcess(
  executablePath: string,
  args: string[],
  prompt: string,
  options: {
    signal?: AbortSignal | undefined;
    cwd: string;
    displayName: string;
    stdioMode: "output-file" | "stdout-json";
  },
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    options.signal?.throwIfAborted();
    const child = spawn(executablePath, args, {
      signal: options.signal,
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let stdinError: Error | undefined;
    const timeout = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill("SIGTERM");
      reject(new Error(`${options.displayName} timed out after ${Math.round(AGENT_TIMEOUT_MS / 1000)} seconds`));
    }, AGENT_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.stdin.on("error", (error: Error) => {
      // Keep consuming late errors, but wait for close to retain CLI diagnostics.
      // The existing timeout still bounds a child that does not exit.
      stdinError ??= error;
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      reject(error.code === "ENOENT" ? new Error(`${options.displayName} CLI not found at ${executablePath}`) : error);
    });
    child.on("close", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      if (code === 0) {
        if (stdinError) {
          reject(stdinError);
        } else {
          resolve(options.stdioMode === "stdout-json" ? stdout : "");
        }
      } else {
        reject(new Error(stderr.trim() || `${options.displayName.toLowerCase()} exited with ${code}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function runCodex(
  codexPath: string,
  prompt: string,
  cwd: string,
  outputPath: string,
  signal?: AbortSignal,
): Promise<void> {
  return runAgentProcess(
    codexPath,
    [
      "exec",
      "--json",
      "--output-last-message",
      outputPath,
      "--cd",
      cwd,
      "--skip-git-repo-check",
      "--sandbox",
      "read-only",
      "--ignore-rules",
    ],
    prompt,
    { cwd, signal, displayName: "Codex", stdioMode: "output-file" },
  ).then(() => undefined);
}

export async function runClaude(
  claudePath: string,
  prompt: string,
  cwd: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const stdout = await runAgentProcess(
    claudePath,
    ["--print", "--output-format", "json", "--permission-mode", "dontAsk", "--no-session-persistence"],
    prompt,
    { cwd, signal, displayName: "Claude", stdioMode: "stdout-json" },
  );
  const parsed = JSON.parse(stdout) as unknown;
  if (parsed && typeof parsed === "object" && typeof (parsed as { result?: unknown }).result === "string") {
    return JSON.parse((parsed as { result: string }).result) as unknown;
  }
  return parsed;
}
