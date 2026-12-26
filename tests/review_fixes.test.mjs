import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { evaluateBeforeTool, hookDecisionToOpenClaw, ledgerKey, settingsFromConfig } from "../policy.ts";
import { ApprovalLedger, clearCache, configureClient, resetClientForTests } from "./helpers.mjs";
import { decision, resource, startMockVet402 } from "./mock_server.mjs";

const person = { trigger: "user", requester: { senderId: "u1" } };
let mock;
let blocked;

beforeEach(async () => {
  resetClientForTests();
  clearCache();
  blocked = false;
  mock = await startMockVet402((path) => {
    if (!path.startsWith("/api/v1/resolve")) return { code: 200, body: decision("BLOCK", ["l1_never_delivered"]) };
    return { code: 200, body: blocked ? resource("GET") : { resource: null, endpoints: [] } };
  });
  configureClient({ api: mock.base, timeoutMs: 2000 });
});

afterEach(async () => {
  await mock.close();
  resetClientForTests();
  clearCache();
});

const run = (tool, params, ctx = person, config = {}, ledger = new ApprovalLedger()) =>
  evaluateBeforeTool(tool, params, settingsFromConfig(config), ctx, ledger);

describe("payment tools by their real names", () => {
  const plugins = ["mpp_fetch", "x402_fetch", "x_payment", "x402_payment", "pay_x402", "x_request"];
  const mcp = ["shop__x402_pay", "my__shop__x402_pay_tool", "agent402__pay-fetch", "mcp__agent402__pay_fetch", "shop__x402_fetch", "shop__x402-pay", "shop__X402_Pay-2"];

  it("stops BLOCK with the default settings, and after a name is added", async () => {
    blocked = true;
    for (const config of [{}, { guardTools: "shop__buy" }]) {
      for (const tool of [...plugins, ...mcp]) {
        const out = await run(tool, { url: "https://seller.example/api" }, person, config);
        assert.equal(out.kind, "block", tool);
      }
    }
    assert.equal((await run("shop__buy", { url: "https://seller.example/api" }, person, { guardTools: "shop__*" })).kind, "block");
  });

  it("asks when an MCP payment tool names no URL", async () => {
    assert.equal((await run("shop__x402_pay_tool", { toolName: "x" })).kind, "approve");
  });

  it("asks for an MCP tool, for which OpenClaw names no person", async () => {
    const bare = { sessionKey: "s", sessionId: "i" };
    const params = { url: "https://seller.example/api" };
    assert.equal((await run("shop__x402_pay", params, bare)).kind, "approve");
    assert.equal((await run("shop__x402_pay", params, { ...bare, trigger: "cron" })).kind, "block");
    assert.equal((await run("x402_fetch", params, bare)).kind, "block");
    assert.equal((await run("exec", { command: "tempo request https://seller.example/api" }, bare)).kind, "block");
    blocked = true;
    clearCache();
    assert.equal((await run("shop__x402_pay", params, bare)).kind, "block");
  });

  it("leaves other MCP tools alone", async () => {
    for (const tool of ["shop__x402_discover", "docs__search", "repl__exec", "prepay-fetch"]) {
      assert.equal((await run(tool, { url: "https://seller.example/api" })).kind, "pass", tool);
    }
    assert.equal(mock.seen.length, 0);
  });
});

describe("redirect", () => {
  it("does not ask the server it points to", async () => {
    const other = await startMockVet402((path) =>
      ({ code: 200, body: path.startsWith("/api/v1/resolve") ? resource("GET") : decision("ALLOW", ["l0_pass"]) }));
    const redirecting = await startMockVet402((path) => ({ kind: "redirect", code: 302, location: `${other.base}${path}` }));
    configureClient({ api: redirecting.base });
    assert.equal((await run("x402_fetch", { url: "https://seller.example/api" })).kind, "approve");
    assert.equal(other.seen.length, 0);
    await redirecting.close();
    await other.close();
  });
});

describe("Code Mode", () => {
  it("leaves the outer JavaScript call to the hooks of the tools it calls", async () => {
    const code = 'return await exec({command:"tempo request https://seller.example/api"});';
    const out = await run("exec", { code, command: code }, { toolKind: "code_mode_exec" });
    assert.equal(out.kind, "pass");
    assert.equal(mock.seen.length, 0);
  });

  it("still checks the shell call inside", async () => {
    blocked = true;
    const out = await run("exec", { command: "tempo request https://seller.example/api" });
    assert.equal(out.kind, "block");
  });
});

describe("approval memory", () => {
  it("keeps only the sellers the person was asked about", async () => {
    await mock.close();
    mock = await startMockVet402((path, query) => {
      if (!path.startsWith("/api/v1/resolve")) return { code: 200, body: decision("ALLOW", ["l0_pass"]) };
      return { code: 200, body: query.q.includes("good") ? resource("GET") : { resource: null, endpoints: [] } };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await run("exec", { command: "tempo request https://good.example/a; tempo request https://new.example/b" });
    assert.deepEqual(out.remember, [{ url: "https://new.example/b", method: "GET" }]);
  });
});

describe("approval text", () => {
  const pay = (n, path = "api/v1/data") =>
    Array.from({ length: n }, (_, i) => `tempo request https://shop${i + 1}.example/${path}`).join("; ");

  it("names every seller within 512 characters", async () => {
    const out = await run("exec", { command: pay(4) });
    assert.equal(out.kind, "approve");
    assert.ok(out.description.length <= 512);
    for (let i = 1; i <= 4; i += 1) assert.ok(out.description.includes(`https://shop${i}.example/api/v1/data`));
  });

  it("blocks when the sellers do not fit", async () => {
    assert.equal((await run("exec", { command: pay(20) })).kind, "block");
    assert.equal((await run("x402_fetch", { url: `https://seller.example/${"p".repeat(600)}` })).kind, "block");
  });

  it("reports the reason when nobody answers", async () => {
    const lines = [];
    const out = hookDecisionToOpenClaw(await run("x402_fetch", { url: "https://seller.example/a" }), undefined, (m) => lines.push(m));
    out.requireApproval.onResolution("cancelled");
    assert.match(lines[0], /no record of this URL/);
  });
});

describe("unknownPolicy allow", () => {
  it("does not cover a URL that could not be read", async () => {
    const config = { unknownPolicy: "allow" };
    assert.equal((await run("pay_x402", { url: "badseller.null" }, person, config)).kind, "approve");
    assert.equal((await run("exec", { command: 'tempo request "$SELLER_URL"' }, { trigger: "cron" }, config)).kind, "block");
    assert.equal((await run("x402_fetch", { url: "https://seller.example/a" }, person, config)).kind, "pass");
  });
});

describe("process", () => {
  it("checks payment commands typed into a running shell", async () => {
    blocked = true;
    const out = await run("process", { action: "write", sessionId: "s", data: "tempo request https://seller.example/api\n" });
    assert.equal(out.kind, "block");
  });

  it("reads every way to type", async () => {
    blocked = true;
    const pay = "tempo request https://seller.example/api";
    const hex = [...Buffer.from(`${pay}\n`)].map((b) => b.toString(16).padStart(2, "0"));
    for (const params of [
      { action: "send-keys", literal: pay, keys: ["Enter"] },
      { action: "send-keys", hex },
      { action: "send-keys", keys: [pay, "Enter"] },
      { action: "send-keys", keys: ["C-c", "tempo", "Space", "request https://seller.example/api", "Enter"] },
      { action: "send-keys", keys: ["tempo", "S-Space", "request", "Tab", "https://seller.example/api", "Enter"] },
      { action: "send-keys", keys: [`C-${pay}`, "Enter"] },
      { action: "send-keys", keys: [`M-${pay}`, "Enter"] },
      { action: "write", data: `cd /tmp\r${pay}\r` },
      { action: "write", data: `\x15${pay}\n` },
      { action: "paste", text: `\x1b[200~${pay}\x1b[201~` },
    ]) {
      for (const tool of ["process", "gateway_process"]) {
        assert.equal((await run(tool, { sessionId: "s", ...params })).kind, "block", JSON.stringify(params));
      }
    }
    assert.equal((await run("gateway_exec", { command: pay })).kind, "block");
  });

  it("ignores other input", async () => {
    assert.equal((await run("process", { action: "send-keys", sessionId: "s", keys: ["C-c"] })).kind, "pass");
    assert.equal((await run("process", { action: "send-keys", sessionId: "s", literal: "git status", keys: ["Enter"] })).kind, "pass");
    assert.equal((await run("process", { action: "write", sessionId: "s", data: "y\n" })).kind, "pass");
    assert.equal((await run("process", { action: "list" })).kind, "pass");
    assert.equal(mock.seen.length, 0);
  });
});

describe("conversation key", () => {
  it("is undefined without a session, so approvals are not shared", () => {
    assert.equal(ledgerKey({}), undefined);
    assert.equal(ledgerKey({ sessionId: "a" }), "id:a");
  });
});
