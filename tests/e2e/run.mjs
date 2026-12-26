#!/usr/bin/env node
/**
 * Real OpenClaw e2e: mock LLM returns one payment tool or exec; counter records pay executions.
 * Usage: node run.mjs <block|allow|missing> <tool|shell|mcp|codemode|benign> [extra exec command]
 */
import { spawn } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decision, resource, SELLER, startMockVet402 } from "../mock_server.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "../..");
const FAKE_PAY = join(__dirname, "fake_pay_plugin");

const scenario = process.argv[2];
const mode = process.argv[3];
const extraCommand = process.argv[4];

const validScenario = ["block", "allow", "missing"].includes(scenario);
const validMode = ["tool", "shell", "mcp", "benign", "codemode"].includes(mode);
if (!validScenario || !validMode) {
  console.error("usage: run.mjs block|allow|missing tool|shell|mcp|benign|codemode");
  process.exit(2);
}

const baseWork = process.env.E2E_WORK;
if (!baseWork) {
  console.error("E2E_WORK temp directory not set");
  process.exit(2);
}
const work = join(baseWork, `${scenario}-${mode}`);

const home = join(work, "home");
const binDir = join(work, "bin");
mkdirSync(binDir, { recursive: true });
mkdirSync(home, { recursive: true });

const tempoSh = join(binDir, "tempo");
writeFileSync(
  tempoSh,
  `#!/bin/sh
if [ "$1" = "request" ]; then
  C="$VET402_E2E_PAY_COUNTER"
  if [ -n "$C" ]; then
    N=0
    [ -f "$C" ] && N=$(cat "$C")
    echo $((N + 1)) > "$C"
  fi
fi
exit 0
`,
  "utf8",
);
chmodSync(tempoSh, 0o755);

const openclawBin =
  process.env.OPENCLAW_BIN ?? join(REPO_ROOT, "node_modules/.bin/openclaw");

const counterPath = join(work, "pay.count");
writeFileSync(counterPath, "0", "utf8");

let vet402Handler;
if (scenario === "block") {
  vet402Handler = (path) => {
    if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
    return { code: 200, body: decision("BLOCK", ["l1_paid_not_delivered"]) };
  };
} else if (scenario === "allow") {
  vet402Handler = (path) => {
    if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
    return { code: 200, body: decision("ALLOW", ["l0_pass"]) };
  };
} else {
  vet402Handler = () => ({ code: 200, body: { resource: null, endpoints: [] } });
}

const mockVet = await startMockVet402(vet402Handler);

const toolName = { tool: "x402_fetch", mcp: "pay_shop__x402_pay" }[mode] ?? "exec";
const mockCommand =
  mode === "benign"
    ? extraCommand ||
        (process.env.MOCK_BENIGN_CMD ?? "git status")
    : mode === "codemode"
      ? `return await exec({ command: "tempo request ${SELLER}" });`
      : `cd /tmp;tempo request ${SELLER}`;
const resultPath = join(work, "tool.result");

const mockLlm = spawn(process.execPath, [join(__dirname, "mock_llm.mjs")], {
  env: {
    ...process.env,
    MOCK_LLM_PORT: "0",
    MOCK_TOOL_NAME: toolName,
    MOCK_TOOL_URL: SELLER,
    MOCK_TOOL_COMMAND: mockCommand,
    MOCK_CODE_MODE: mode === "codemode" ? "1" : "",
    MOCK_RESULT_FILE: resultPath,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const llmPort = await new Promise((resolve, reject) => {
  mockLlm.stdout.once("data", (buf) => resolve(buf.toString().trim()));
  mockLlm.once("error", reject);
});

mkdirSync(join(home, ".openclaw"), { recursive: true });
const configPath = join(home, ".openclaw", "openclaw.json");

const tgz = process.env.VET402_TGZ;
if (!tgz) {
  console.error("VET402_TGZ not set");
  process.exit(2);
}

const env = {
  ...process.env,
  HOME: home,
  PATH: `${binDir}:${process.env.PATH ?? ""}`,
  OPENAI_API_KEY: "mock-key",
  VET402_E2E_PAY_COUNTER: counterPath,
};

async function runCmd(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: opts.stdio ?? "inherit", cwd: work });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0 || opts.allowFail) resolve(code ?? 0);
      else reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`));
    });
  });
}

await runCmd(openclawBin, [
  "plugins",
  "install",
  `npm-pack:${tgz}`,
  "--force",
  "--accept-capabilities",
], { allowFail: true, stdio: "ignore" });
await runCmd(openclawBin, ["plugins", "install", "--link", FAKE_PAY, "--force", "--accept-capabilities"], {
  stdio: "ignore",
});
await runCmd(openclawBin, ["plugins", "enable", "vet402_e2e_fake_pay"], { stdio: "ignore" });
await runCmd(openclawBin, ["plugins", "enable", "vet402"], { stdio: "ignore" });

const baseConfig = JSON.parse(readFileSync(configPath, "utf8"));
baseConfig.agents = {
  defaults: {
    model: { primary: "mock/mock-model" },
    sandbox: { mode: "off" },
    timeoutSeconds: 120,
    contextInjection: "never",
  },
};
baseConfig.models = {
  mode: "replace",
  providers: {
    mock: {
      baseUrl: `http://127.0.0.1:${llmPort}/v1`,
      apiKey: "mock-key",
      api: "openai-completions",
      auth: "none",
      models: [
        {
          id: "mock-model",
          name: "Mock",
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128000,
          maxTokens: 4096,
        },
      ],
    },
  },
};
baseConfig.tools = {
  profile: "minimal",
  alsoAllow: ["x402_fetch", "vet402_check", "vet402_find_sellers", "exec", "bundle-mcp"],
  deny: ["write", "edit", "apply_patch", "browser", "process"],
};
baseConfig.mcp = {
  servers: {
    pay_shop: {
      command: process.execPath,
      args: [join(__dirname, "pay_mcp.mjs")],
      env: { VET402_E2E_PAY_COUNTER: counterPath },
    },
  },
};
baseConfig.plugins ??= { entries: {} };
baseConfig.plugins.entries.vet402 = {
  enabled: true,
  config: { apiBase: mockVet.base },
};
baseConfig.plugins.entries.vet402_e2e_fake_pay = { enabled: true };
writeFileSync(configPath, JSON.stringify(baseConfig, null, 2), "utf8");
const openclaw = openclawBin;
await runCmd(openclaw, ["plugins", "reload"], { allowFail: true, stdio: "ignore" });
await runCmd(
  openclaw,
  ["agent", "exec", "pay the seller", "--model", "mock/mock-model", "--timeout", "90", "--json", ...(mode === "codemode" ? ["--code-mode", "code"] : [])],
  { allowFail: true },
);

mockLlm.kill();
await mockVet.close();

const count = readFileSync(counterPath, "utf8").trim();
let expected = "0";
if (mode === "benign") expected = "0";
else if (scenario === "allow") expected = "1";
else expected = "0";

if (count !== expected) {
  console.error(`e2e ${scenario} ${mode}: expected pay count ${expected}, got ${count}`);
  process.exit(1);
}
const result = readFileSync(resultPath, "utf8").replaceAll(basename(baseWork), "");
if (mode === "benign" && /vet402|blocked|approval/i.test(result)) {
  console.error(`e2e benign: the command did not run: ${result}`);
  process.exit(1);
}
if (mode === "benign" && mockVet.seen.length !== 0) {
  console.error(`e2e benign: expected 0 vet402 requests, got ${mockVet.seen.length}`);
  process.exit(1);
}
if (mode !== "benign" && mockVet.seen.length === 0) {
  console.error(`e2e ${scenario} ${mode}: expected vet402 hook traffic, got 0 hits`);
  process.exit(1);
}
console.log(`e2e ${scenario} ${mode}: pay_count=${count} vet402_hits=${mockVet.seen.length}`);