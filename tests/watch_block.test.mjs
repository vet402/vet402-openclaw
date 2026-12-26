import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { evaluateBeforeTool } from "../policy.ts";
import {
  ApprovalLedger,
  clearCache,
  configureClient,
  resetClientForTests,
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

describe("watch BLOCK", () => {
  it("stops when nobody can approve", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("BLOCK", ["l1_paid_not_delivered"]) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await evaluateBeforeTool(
      "watched_pay",
      { url: SELLER },
      {
        guardTools: [],
        watchTools: ["watched_pay"],
        shellTools: [],
        paymentClis: [],
        unknownPolicy: "ask",
      },
      { trigger: "cron" },
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
    await mock.close();
  });

  it("still stops when a person could approve", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/resolve")) return { code: 200, body: resource("GET") };
      return { code: 200, body: decision("BLOCK", ["l1_paid_not_delivered"]) };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await evaluateBeforeTool(
      "watched_pay",
      { url: SELLER },
      {
        guardTools: [],
        watchTools: ["watched_pay"],
        shellTools: [],
        paymentClis: [],
        unknownPolicy: "ask",
      },
      { trigger: "user", requester: { senderId: "u1" } },
      new ApprovalLedger(),
    );
    assert.equal(out.kind, "block");
    await mock.close();
  });
});