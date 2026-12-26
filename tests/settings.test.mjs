import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { settingsFromConfig } from "../policy.ts";

describe("settingsFromConfig", () => {
  it("ignores process environment", () => {
    const prev = process.env.VET402_GUARD_TOOLS;
    process.env.VET402_GUARD_TOOLS = "web_search";
    const s = settingsFromConfig({});
    if (prev === undefined) delete process.env.VET402_GUARD_TOOLS;
    else process.env.VET402_GUARD_TOOLS = prev;
    assert.ok(s.guardTools.includes("mpp_fetch"));
    assert.ok(!s.guardTools.includes("web_search"));
  });

  it("adds names from the config and never takes a default away", () => {
    const defaults = settingsFromConfig({});
    const empty = settingsFromConfig({ guardTools: "", shellTools: "", paymentClis: "none" });
    for (const field of ["guardTools", "shellTools", "paymentClis"]) {
      for (const name of defaults[field]) assert.ok(empty[field].includes(name), `${field} ${name}`);
    }
    const s = settingsFromConfig({ guardTools: "shop__buy, x402_fetch", unknownPolicy: "allow" });
    assert.deepEqual(s.guardTools, [...defaults.guardTools, "shop__buy"]);
    assert.equal(s.unknownPolicy, "allow");
  });
});