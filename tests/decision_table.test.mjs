import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { evaluateBeforeTool } from "../policy.ts";
import {
  ApprovalLedger,
  bareUrl,
  check,
  clearCache,
  configureClient,
  resetClientForTests,
  USER_AGENT,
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

async function hook(url, action, method, tool = "mpp_fetch") {
  const mock = await startMockVet402(action);
  configureClient({ api: mock.base, timeoutMs: 400, userAgent: USER_AGENT });
  const params = { url, ...(method ? { method } : {}) };
  const decisionOut = await evaluateBeforeTool(
    tool,
    params,
    settings(),
    {},
    new ApprovalLedger(),
  );
  await mock.close();
  return { decisionOut, mock };
}

describe("decision table", () => {
  it("ALLOW lets the payment tool run", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("ALLOW", ["l0_pass"]) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "mpp_fetch",
      { url: SELLER },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "pass");
    await mock.close();
  });

  it("BLOCK stops payment", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("BLOCK", ["l1_paid_not_delivered"], 4, 1) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "mpp_fetch",
      { url: SELLER },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
    assert.match(out.message, /BLOCK/);
    await mock.close();
  });

  it("WARN with only l1_not_attempted passes", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("WARN", ["l1_not_attempted"], 0) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "mpp_fetch",
      { url: SELLER },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "pass");
    await mock.close();
  });

  it("WARN with l1_stale asks when a person is present", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("WARN", ["l1_stale"]) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "mpp_fetch",
      { url: SELLER },
      settings(),
      { trigger: "user", requester: { senderId: "u1" } },
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "approve");
    await mock.close();
  });

  it("no record blocks when unattended", async () => {
    const { decisionOut } = await hook(SELLER, () => ({
      code: 200,
      body: { resource: null, endpoints: [] },
    }));
    assert.equal(decisionOut.kind, "block");
  });

  it("timeout blocks when unattended", async () => {
    const mock = await startMockVet402(() => ({ kind: "sleep", ms: 2000, body: {} }));
    configureClient({ api: mock.base, timeoutMs: 100, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "mpp_fetch",
      { url: "https://seller.example/slow" },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
    assert.match(out.message, /timeout/i);
    await mock.close();
  });

  it("sends bare URL and method only on the wire", async () => {
    const messy =
      "https://user:secret@seller.example/api/path?token=abc&x=1#frag";
    const mock = await startMockVet402((path, query) => {
      if (path.startsWith("/api/v1/resolve")) {
        assert.equal(query.method, "POST");
        assert.equal(decodeURIComponent(query.q), bareUrl(messy));
        return { code: 200, body: resource("POST") };
      }
      return { code: 200, body: decision("ALLOW", ["l0_pass"]) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    await check(messy, "POST");
    assert.ok(mock.agents.some((a) => a === USER_AGENT));
    await mock.close();
  });

  it("non-guarded tools skip vet402", async () => {
    let called = false;
    const mock = await startMockVet402(() => {
      called = true;
      return { code: 200, body: {} };
    });
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "web_search",
      { url: SELLER },
      settings(),
      {},
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "pass");
    assert.equal(called, false);
    await mock.close();
  });

  it("pay_x402 bare domain asks when a person is present", async () => {
    const mock = await startMockVet402(() => ({ code: 200, body: {} }));
    configureClient({ api: mock.base, timeoutMs: 2000, userAgent: USER_AGENT });
    const out = await evaluateBeforeTool(
      "pay_x402",
      { url: "badseller.null" },
      settings({ guardTools: ["pay_x402"] }),
      { trigger: "user", requester: { senderId: "u1" } },
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "approve");
    assert.match(out.description, /could not be read|not verified|no record/i);
    assert.equal(mock.seen.length, 0);
    await mock.close();
  });
});