import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { find } from "../vendor/guard-core/index.js";
import { clearCache, configureClient, resetClientForTests } from "./helpers.mjs";
import { startMockVet402 } from "./mock_server.mjs";

beforeEach(() => {
  resetClientForTests();
  clearCache();
});

afterEach(() => {
  resetClientForTests();
  clearCache();
});

describe("vet402_find_sellers via find()", () => {
  it("returns sellers when find matches", async () => {
    const mock = await startMockVet402((path, query) => {
      if (path.startsWith("/api/v1/find")) {
        assert.equal(query.q, "weather");
        return {
          code: 200,
          body: { alternatives: [{ url: "https://seller.example/w", delivered_30d: 1, call_with: { method: "GET" } }] },
        };
      }
      return { code: 404, body: {} };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await find("weather");
    assert.equal(out.none, false);
    assert.equal(out.sellers.length, 1);
    await mock.close();
  });

  it("returns none when empty list", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/find")) {
        return { code: 200, body: { alternatives: [] } };
      }
      return { code: 404, body: {} };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await find("no-match-xyz");
    assert.equal(out.none, true);
    await mock.close();
  });

  it("keeps 90-day sellers when delivered_30d is zero", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/find")) {
        return {
          code: 200,
          body: {
            window_days: 90,
            words_not_used: ["liquidity"],
            alternatives: [
              {
                url: "https://seller.example/pools",
                delivered_30d: 0,
                delivered_90d: 2,
                last_delivered_at: "2026-12-26T16:31:57.845Z",
                call_with: { method: "GET" },
              },
            ],
          },
        };
      }
      return { code: 404, body: {} };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await find("trending liquidity pools");
    assert.equal(out.none, false);
    assert.equal(out.sellers.length, 1);
    assert.equal(out.window_days, 90);
    assert.equal(out.sellers[0].delivered_30d, 0);
    await mock.close();
  });

  it("30-day answers still require delivered_30d at least one", async () => {
    const row = {
      url: "https://seller.example/w",
      delivered_30d: 2,
      call_with: { method: "GET" },
    };
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/find")) {
        return {
          code: 200,
          body: { window_days: 30, alternatives: [row, { ...row, delivered_30d: 0, delivered_90d: 1 }] },
        };
      }
      return { code: 404, body: {} };
    });
    configureClient({ api: mock.base, timeoutMs: 2000 });
    const out = await find("weather");
    assert.equal(out.sellers.length, 1);
    assert.equal(out.sellers[0].delivered_30d, 2);
    await mock.close();
  });

  it("marks unavailable on timeout", async () => {
    const mock = await startMockVet402((path) => {
      if (path.startsWith("/api/v1/find")) {
        return { kind: "sleep", ms: 500, body: { alternatives: [] } };
      }
      return { code: 404, body: {} };
    });
    configureClient({ api: mock.base, timeoutMs: 50 });
    const out = await find("slow-query-xyz");
    assert.deepEqual([out.unavailable, out.none], [true, false]);
    await mock.close();
  });
});