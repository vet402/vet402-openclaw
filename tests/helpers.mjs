import {
  ApprovalLedger,
  bareUrl,
  check,
  clearCache,
  configureClient,
  resetClientForTests,
} from "../vendor/guard-core/index.js";
import { USER_AGENT } from "../policy.ts";

export {
  ApprovalLedger,
  bareUrl,
  check,
  clearCache,
  configureClient,
  resetClientForTests,
  USER_AGENT,
};

export function settings(overrides = {}) {
  return {
    guardTools: ["mpp_fetch"],
    watchTools: [],
    shellTools: ["exec"],
    paymentClis: ["x402-proxy", "awal", "tempo", "agentcash", "mppx", "link-cli"],
    unknownPolicy: "ask",
    ...overrides,
  };
}

export function freshLedger() {
  return new ApprovalLedger();
}