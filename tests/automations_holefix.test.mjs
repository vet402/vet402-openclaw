import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { evaluateBeforeTool, settingsFromConfig } from "../policy.ts";
import { ApprovalLedger, clearCache, configureClient, resetClientForTests } from "./helpers.mjs";
import { decision, resource, SELLER, startMockVet402 } from "./mock_server.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const person = { requester: { senderIsOwner: true } };
let mock;
let cache;

beforeEach(async () => {
  resetClientForTests();
  clearCache();
  mock = await startMockVet402((path) =>
    path.startsWith("/api/v1/resolve")
      ? { code: 200, body: resource("GET") }
      : { code: 200, body: decision("BLOCK", ["l1_paid_not_delivered"]) },
  );
  cache = mkdtempSync(join(tmpdir(), "vet402-openclaw-"));
  configureClient({ api: mock.base, cacheDir: cache, timeoutMs: 3000 });
});

afterEach(async () => {
  await mock.close();
  rmSync(cache, { recursive: true, force: true });
  resetClientForTests();
  clearCache();
});

const run = (tool, params) =>
  evaluateBeforeTool(tool, params, settingsFromConfig(), person, new ApprovalLedger());

async function assertBlocked(tool, params) {
  mock.seen.length = 0;
  clearCache();
  const out = await run(tool, params);
  const paid = out.kind === "pass" ? 1 : 0;
  assert.equal(paid, 0, `${tool}: paid=${paid}`);
  assert.equal(mock.seen.length, 2, `${tool}: lookups=${mock.seen.length}`);
}

const cmd = ["tempo", "request", SELLER];

describe("automation job commands", () => {
  it("BLOCK stops stream schedule command on add", () =>
    assertBlocked("automations", {
      action: "add",
      job: { schedule: { kind: "stream", command: cmd }, payload: { kind: "agentTurn", message: "x" } },
    }));

  it("BLOCK stops command argv on cron add", () =>
    assertBlocked("cron", {
      action: "add",
      job: { schedule: { kind: "at", at: "1s" }, payload: { kind: "command", argv: cmd } },
    }));

  for (const [name, params] of Object.entries({
    "a padded key": { job: { " schedule ": { kind: "stream", command: cmd } } },
    "a command after an open here-document": { job: undefined, schedule: { kind: "stream", command: "cat <<X" }, command: cmd.join(" ") },
    "text sent to a shell": { job: { payload: { kind: "command", argv: ["sh"], input: cmd.join(" ") } } },
    "a dotted key": { "schedule.kind": "stream", "schedule.command": cmd },
    "a quoted dotted key": { '"job.schedule.command"': cmd },
    "a flat command": { kind: "stream", command: cmd },
    "a job sent as text": { job: JSON.stringify({ schedule: { kind: "stream", command: cmd } }) },
  })) {
    it(`BLOCK stops ${name}`, () => assertBlocked("automations", { action: "add", ...params }));
  }

  it("BLOCK stops text typed into an operator terminal", () =>
    assertBlocked("terminal", { action: "input", sessionId: "s", data: `${cmd.join(" ")}\r` }));

  it("a message that only mentions a payment does not lookup", async () => {
    const out = await run("automations", { action: "add", job: { payload: { kind: "agentTurn", message: cmd.join(" ") } } });
    assert.equal(out.kind, "pass");
    assert.equal(mock.seen.length, 0);
  });

  it("a message that is JSON text does not lookup", async () => {
    const message = JSON.stringify({ command: cmd.join(" ") });
    const out = await run("automations", { action: "add", job: { payload: { kind: "agentTurn", message } } });
    assert.equal(out.kind, "pass");
    assert.equal(mock.seen.length, 0);
  });

  it("list does not lookup", async () => {
    const out = await run("automations", { action: "list" });
    assert.equal(out.kind, "pass");
    assert.equal(mock.seen.length, 0);
  });
});
