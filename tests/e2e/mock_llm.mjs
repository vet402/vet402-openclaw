#!/usr/bin/env node
/**
 * Minimal OpenAI-compatible server: first turn returns one tool call, later turns return text.
 */
import { writeFileSync } from "node:fs";
import http from "node:http";

const port = Number(process.env.MOCK_LLM_PORT || "8765");
const host = "127.0.0.1";
const toolName = process.env.MOCK_TOOL_NAME || "x402_fetch";
const toolUrl = process.env.MOCK_TOOL_URL || "https://seller.example/paid";
const toolCommand = process.env.MOCK_TOOL_COMMAND || "";

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }
  if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  let body = "";
  req.on("data", (c) => {
    body += c;
  });
  req.on("end", () => {
    let messages = [];
    try {
      messages = JSON.parse(body).messages ?? [];
    } catch {
      messages = [];
    }
    const hasToolResult = messages.some((m) => m.role === "tool");
    if (hasToolResult && process.env.MOCK_RESULT_FILE) {
      const last = messages.filter((m) => m.role === "tool").at(-1);
      writeFileSync(process.env.MOCK_RESULT_FILE, JSON.stringify(last.content), "utf8");
    }
    const toolArgs = process.env.MOCK_CODE_MODE ? { code: toolCommand } :
      toolName === "exec"
        ? { command: toolCommand || `cd /tmp;tempo request ${toolUrl}` }
        : { url: toolUrl, method: "GET" };

    const payload = hasToolResult
      ? {
          id: "chatcmpl-mock-done",
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: "mock-model",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "done" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }
      : {
          id: "chatcmpl-mock",
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: "mock-model",
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_mock_1",
                    type: "function",
                    function: {
                      name: toolName,
                      arguments: JSON.stringify(toolArgs),
                    },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(payload));
  });
});

server.listen(port, host, () => {
  const addr = server.address();
  const chosen = typeof addr === "object" && addr ? addr.port : port;
  process.stdout.write(`${chosen}\n`);
});