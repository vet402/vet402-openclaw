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
});