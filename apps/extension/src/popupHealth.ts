import { compactHomePath } from "./displayPath.js";

type PopupHealthResponse =
  | {
      ok: true;
      type: "health";
      health: {
        agent: "codex" | "claude";
        workflowVersion: string;
        modelProfiles?: string[];
        ytDlpPath: string;
        codexPath?: string;
        claudePath?: string;
        checks: {
          ytDlp: boolean;
          codex: boolean;
          claude: boolean;
        };
      };
    }
  | {
      ok: false;
      type: "error";
      code: string;
      message: string;
    };

export type PopupHealthRuntime = {
  sendMessage(message: unknown): Promise<unknown>;
};

export type PopupHealthDeps = {
  doc: Document;
  runtime: PopupHealthRuntime;
  setStatus(message: string): void;
};

export function createPopupHealth(deps: PopupHealthDeps) {
  const primary = deps.doc.getElementById("generate");

  function readiness(ready: boolean) {
    if (!primary || deps.doc.body?.hasAttribute("data-layered")) return;
    if (!ready && !primary.dataset.repair) {
      primary.dataset.repair = primary.textContent || "Generate learning subtitles";
      primary.textContent = "Check setup";
    } else if (ready && primary.dataset.repair) {
      primary.textContent = primary.dataset.repair;
      delete primary.dataset.repair;
    }
  }
  function setHealthLine(id: string, label: string, healthy: boolean, detail: string): void {
    const target = deps.doc.getElementById(id);
    if (!target) {
      return;
    }
    const displayDetail = compactHomePath(detail);
    target.textContent = `${healthy ? "OK" : "Needs setup"} - ${label}${displayDetail ? `: ${displayDetail}` : ""}`;
    target.dataset.state = healthy ? "ok" : "missing";
  }

  let revision = 0;
  async function refresh(automatic = false): Promise<void> {
    const current = ++revision;
    try {
      const response = (await deps.runtime.sendMessage(
        automatic ? { type: "healthCheck", allowCached: true } : { type: "healthCheck" },
      )) as PopupHealthResponse;
      if (current !== revision) return;
      if (!response?.ok || response.type !== "health") {
        readiness(false);
        if (response?.code === "BAD_REQUEST") {
          setHealthLine("native-host", "Native host", true, "");
          setHealthLine("yt-dlp", "Translation settings", false, response.message);
          return deps.setStatus(response.message);
        }
        setHealthLine("native-host", "Native host", false, response?.message ?? "not connected");
        setHealthLine("yt-dlp", "yt-dlp", false, "");
        setHealthLine("agent", "Agent", false, "check helper installation");
        deps.setStatus("Local helper unavailable. Open Setup & diagnostics.");
        return;
      }

      const health = response.health;
      if (Array.isArray(health.modelProfiles)) {
        const menu = deps.doc.getElementById("model-profiles");
        menu?.replaceChildren(
          ...health.modelProfiles
            .filter((name) => typeof name === "string")
            .map((name) => {
              const entry = deps.doc.createElement("option");
              entry.value = name;
              return entry;
            }),
        );
      }
      const agentAvailable = health.agent === "claude" ? health.checks.claude : health.checks.codex;
      setHealthLine("native-host", "Native host", true, health.workflowVersion);
      setHealthLine("yt-dlp", "yt-dlp", health.checks.ytDlp, health.ytDlpPath);
      setHealthLine(
        "agent",
        `${health.agent === "claude" ? "Claude" : "Codex"} agent`,
        agentAvailable,
        health.agent === "claude" ? (health.claudePath ?? "") : (health.codexPath ?? ""),
      );
      readiness(Boolean((agentAvailable || deps.doc.getElementById("agent")?.hidden) && health.checks.ytDlp));
      deps.setStatus(
        (agentAvailable || deps.doc.getElementById("agent")?.hidden) && health.checks.ytDlp
          ? ["api", "magpie", "cloud", "google"].includes(
              deps.doc.querySelector<HTMLSelectElement>("#engine")?.value ?? "",
            ) || deps.doc.body?.hasAttribute("data-layered")
            ? "Local setup ready. Online service not tested."
            : "FluentFrame is ready."
          : "Check the helper and selected provider.",
      );
    } catch {
      if (current !== revision) return;
      readiness(false);
      setHealthLine("native-host", "Native host", false, "not connected");
      setHealthLine("yt-dlp", "yt-dlp", false, "");
      setHealthLine("agent", "Agent", false, "");
      deps.setStatus("Local helper unavailable. Open Setup & diagnostics.");
    }
  }

  return {
    refresh,
    checkOnOpen() {
      if (!revision) void refresh(true);
    },
  };
}
