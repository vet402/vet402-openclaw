import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { extractPayments } from "../vendor/guard-core/index.js";
import { evaluateBeforeTool } from "../policy.ts";
import {
  ApprovalLedger,
  clearCache,
  configureClient,
  resetClientForTests,
  settings,
} from "./helpers.mjs";
import { startMockVet402, resource, decision, SELLER } from "./mock_server.mjs";

beforeEach(() => {
  resetClientForTests();
  clearCache();
});

afterEach(() => {
  resetClientForTests();
  clearCache();
});

describe("shell exec payment CLI parsing", () => {
  it("extracts URL from x402-proxy", () => {
    const rows = extractPayments("npx -y x402-proxy https://seller.example/resource");
    assert.equal(rows[0].url, "https://seller.example/resource");
  });

  it("extracts URL from awal x402 pay with method", () => {
    const rows = extractPayments("npx awal@latest x402 pay https://seller.example/x -X POST");
    assert.equal(rows[0].url, "https://seller.example/x");
    assert.equal(rows[0].method, "POST");
  });

  it("extracts URL from tempo request after semicolon", () => {
    const rows = extractPayments(`cd /tmp;tempo request ${SELLER}`);
    assert.equal(rows[0].url, SELLER);
  });

  it("sees bash -c payment commands", () => {
    const rows = extractPayments(`bash -c 'tempo request ${SELLER}'`);
    assert.ok(rows.some((r) => r.url === SELLER));
  });

  it("uses strictest of two URLs", async () => {
    let pending = "";
    const mock = await startMockVet402((path, query) => {
      if (path.startsWith("/api/v1/resolve")) {
        pending = decodeURIComponent(query.q);
        return { code: 200, body: resource("GET") };
      }
      const body = pending.includes("/block")
        ? decision("BLOCK", ["l1_paid_not_delivered"])
        : decision("ALLOW", ["l0_pass"]);
      return { code: 200, body };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await evaluateBeforeTool(
      "exec",
      {
        command: `x402-proxy https://seller.example/allow tempo request https://seller.example/block`,
      },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
    await mock.close();
  });

  it("ignores ordinary commands", async () => {
    const mock = await startMockVet402(() => ({ code: 200, body: decision("BLOCK") }));
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await evaluateBeforeTool(
      "exec",
      { command: "ls -la && git status" },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "pass");
    assert.equal(mock.seen.length, 0);
    await mock.close();
  });

  it("blocks when exec command is not a string", async () => {
    const out = await evaluateBeforeTool(
      "exec",
      { command: 42 },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
  });

  it("checks vet402 before x402-proxy exec pays", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("BLOCK", ["l1_paid_not_delivered"]) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await evaluateBeforeTool(
      "exec",
      { command: `x402-proxy ${SELLER}` },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
    await mock.close();
  });
});