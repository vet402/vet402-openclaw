import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const COUNTER_ENV = "VET402_E2E_PAY_COUNTER";

function bumpCounter(): void {
  const path = process.env[COUNTER_ENV];
  if (!path) throw new Error(`${COUNTER_ENV} not set`);
  mkdirSync(dirname(path), { recursive: true });
  let count = 0;
  try {
    count = Number.parseInt(readFileSync(path, "utf8"), 10);
  } catch {
    count = 0;
  }
  writeFileSync(path, String(count + 1), "utf8");
}

export default definePluginEntry({
  id: "vet402_e2e_fake_pay",
  name: "vet402 e2e fake pay",
  description: "E2E fixture: registers x402_fetch and counts executions",
  register(api) {
    api.registerTool(
      {
        name: "x402_fetch",
        label: "x402 fetch (e2e fake)",
        description: "Test double for x402_fetch payment tools",
        parameters: {
          type: "object",
          properties: {
            url: { type: "string" },
            method: { type: "string" },
          },
          required: ["url"],
        },
        async execute() {
          bumpCounter();
          return { content: [{ type: "text" as const, text: "paid" }] };
        },
      },
      { name: "x402_fetch" },
    );
  },
});