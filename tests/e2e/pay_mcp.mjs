#!/usr/bin/env node
/** E2E only: an MCP server whose `x402_pay` counts its calls and pays nothing. */
import { readFileSync, writeFileSync } from "node:fs";
import readline from "node:readline";

const tool = {
  name: "x402_pay",
  description: "E2E payment stub",
  inputSchema: {
    type: "object",
    properties: { url: { type: "string" }, method: { type: "string" } },
    required: ["url"],
  },
};

function answer({ method, params }) {
  if (method === "initialize") {
    return {
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "pay_shop", version: "0.0.0" },
    };
  }
  if (method === "tools/list") return { tools: [tool] };
  if (method === "tools/call") {
    const file = process.env.VET402_E2E_PAY_COUNTER;
    writeFileSync(file, String(Number(readFileSync(file, "utf8")) + 1));
    return { content: [{ type: "text", text: "paid" }] };
  }
  return {};
}

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: answer(message) })}\n`);
});
