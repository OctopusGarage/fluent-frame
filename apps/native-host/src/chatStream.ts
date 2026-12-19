// Emit complete item prefixes only. Full-response validation still owns cache writes.
export async function readChatStream(body: ReadableStream<Uint8Array>, preview: (items: unknown[]) => Promise<void>) {
  let pending = "",
    content = "",
    depth = 0,
    quoted = false,
    escaped = false,
    start = -1;
  const items: unknown[] = [];
  const decoder = new TextDecoder();
  async function line(raw: string) {
    if (!raw.startsWith("data:")) return;
    const data = raw.slice(5).trim();
    if (!data || data === "[DONE]") return;
    const delta = JSON.parse(data).choices?.[0]?.delta?.content;
    if (typeof delta !== "string") return;
    if (content.length + delta.length > 2000000) throw Error("Learning stream too large");
    for (const char of delta) {
      content += char;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (quoted && char === "\\") {
        escaped = true;
        continue;
      }
      if (char === '"') {
        quoted = !quoted;
        continue;
      }
      if (quoted) continue;
      if (char === "{" || char === "[") {
        if (char === "{" && depth === 2) start = content.length - 1;
        depth++;
      } else if (char === "}" || char === "]") {
        depth--;
        if (char === "}" && depth === 2 && start >= 0) {
          items.push(JSON.parse(content.slice(start)));
          start = -1;
          await preview(items);
        }
      }
    }
  }
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      if (pending.length > 4000000) throw Error("Learning event too large");
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const raw of lines) await line(raw);
      if (done) {
        await line(pending);
        break;
      }
    }
    return { choices: [{ message: { content } }] };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
