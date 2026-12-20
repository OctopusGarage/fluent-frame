import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { promisify } from "node:util";
import { WORKFLOW_VERSION, type HostHealth } from "@fluent-frame/shared";
import type { HostConfig } from "./config.js";

const execFileAsync = promisify(execFile);

async function executableExists(path: string): Promise<boolean> {
  if (process.platform === "win32" && !/[\\/]/.test(path)) {
    try {
      await execFileAsync("where.exe", [path]);
      return true;
    } catch {
      return false;
    }
  }
  if (!/[\\/]/.test(path)) {
    try {
      await execFileAsync("/usr/bin/env", ["sh", "-c", "command -v -- \"$1\"", "sh", path]);
      return true;
    } catch {
      return false;
    }
  }
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function buildHealth(config: HostConfig): Promise<HostHealth> {
  const [ytDlp, codex, claude] = await Promise.all([
    executableExists(config.ytDlpPath),
    executableExists(config.codexPath),
    executableExists(config.claudePath),
  ]);
  return {
    version: "0.1.1",
    ...(config.models ? { modelProfiles: Object.keys(config.models).filter(key=>/^[a-zA-Z0-9_.-]{1,48}$/.test(key)) } : {}),
    workflowVersion: WORKFLOW_VERSION,
    agent: config.agent,
    cacheDir: config.cacheDir,
    notesFile: config.notesFile,
    remoteCache: config.remoteCache.enabled
      ? {
          enabled: true,
          provider: config.remoteCache.provider,
          owner: config.remoteCache.owner,
          repo: config.remoteCache.repo,
          branch: config.remoteCache.branch,
          basePath: config.remoteCache.basePath,
          writeEnabled: config.remoteCache.writeEnabled,
          tokenConfigured: Boolean(config.remoteCache.token),
        }
      : { enabled: false },
    ytDlpPath: config.ytDlpPath,
    codexPath: config.codexPath,
    claudePath: config.claudePath,
    checks: { ytDlp, codex, claude },
  };
}
