# Payment plugin sources (read-only `npm pack`)

| npm package | packed file | tool name | URL arg keys | source file:line | notes |
| --- | --- | --- | --- | --- | --- |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_payment | url, method | package/dist/index.js:867 | guarded |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_wallet | (none) | package/dist/index.js:812 | excluded: wallet only |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_status | (none) | package/dist/index.js:918 | excluded: status only |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_update | (none) | package/dist/index.js:1001 | excluded: config only |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_send | (none) | package/dist/index.js:1085 | excluded: not payer URL flow |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_balance | (none) | package/dist/index.js:836 | excluded: no URL arg |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_swap | (none) | package/dist/index.js:954 | excluded: no URL arg |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_launch_token | (none) | package/dist/index.js:1039 | excluded: no URL arg |
| openclaw-x402@0.12.1 | openclaw-x402-0.12.1.tgz | x_token_info | (none) | package/dist/index.js:1158 | excluded: no URL arg |
| openclaw-mpp@0.2.8 | openclaw-mpp-0.2.8.tgz | mpp_fetch | url | package/dist/index.js:89 | guarded |
| openclaw-mpp@0.2.8 | openclaw-mpp-0.2.8.tgz | mpp_wallet_status | (none) | package/dist/index.js:143 | excluded: status only |
| openclaw-mpp@0.2.8 | openclaw-mpp-0.2.8.tgz | mpp_wallet_setup | (none) | package/dist/index.js:154 | excluded: setup only |
| x402-proxy@0.13.0 | x402-proxy-0.13.0.tgz | (no registerTool) | (none) | package/package.json bin | CLI only: `x402-proxy` |
| x402-proxy-openclaw@0.13.0 | x402-proxy-openclaw-0.13.0.tgz | x_request | url, method | package/dist/tools.js:110 | guarded (`x_payment` alias) |
| x402-proxy-openclaw@0.13.0 | x402-proxy-openclaw-0.13.0.tgz | x_wallet / x_balance | (none) | package/dist/openclaw/plugin.js:224 | excluded: balance only |
| @elliotpadfield/openclaw-x402@0.1.1 | elliotpadfield-openclaw-x402-0.1.1.tgz | x402_fetch | url, method | package/src/tools/x402-fetch.ts:55 | guarded |
| @elliotpadfield/openclaw-x402@0.1.1 | elliotpadfield-openclaw-x402-0.1.1.tgz | x402_api_search | (none) | package/src/tools/x402-api-search.ts:14 | excluded: search only |
| @elliotpadfield/openclaw-x402@0.1.1 | elliotpadfield-openclaw-x402-0.1.1.tgz | x402_openapi_import | (none) | package/src/tools/x402-openapi-import.ts:28 | excluded: import only |
| @zauthx402/openclaw-x402@0.1.6 | zauthx402-openclaw-x402-0.1.6.tgz | x402_payment | url, method | package/src/x402-tool.ts:609 | guarded |
| @zauthx402/openclaw-x402@0.1.6 | zauthx402-openclaw-x402-0.1.6.tgz | x402_discover | (none) | package/src/x402-tool.ts:740 | excluded: discovery query only |
| @parad0x_labs/openclaw-x402-pay@2.0.2 | parad0x_labs-openclaw-x402-pay-2.0.2.tgz | pay_x402 | url, method | package/src/index.ts:256 | guarded |
| @parad0x_labs/openclaw-x402-pay@2.0.2 | parad0x_labs-openclaw-x402-pay-2.0.2.tgz | rep_identity | (none) | package/src/index.ts:359 | excluded: identity only |
| @parad0x_labs/openclaw-x402-pay@2.0.2 | parad0x_labs-openclaw-x402-pay-2.0.2.tgz | prove_reputation | (none) | package/src/index.ts:384 | excluded: ZK proof only |

## MCP payment tools (OpenClaw names them `<server>__<tool>`)

| npm package | tool name in OpenClaw | URL arg | source |
| --- | --- | --- | --- |
| @cryptoapis-io/mcp-x402-pay@0.6.1 | `<server>__x402_pay` | url | package/dist/tools/x402-pay/schema.js:14 |
| @cryptoapis-io/mcp-x402-pay@0.6.1 | `<server>__x402_pay_tool` | none: it starts another MCP server | package/dist/tools/x402-pay-tool/index.js |
| agent402-mcp@0.23.10 | `<server>__pay-fetch` (`pay.fetch`; `pay_fetch` on Codex turns) | url | package/index.d.ts |

Naming rule: `openclaw@2026.12.21` docs/plugins/bundles.md, "Tool naming". Every default name is also matched after `<server>__`.

## ClawHub x402 search (top 5) payment CLIs in SKILL.md

| skill | CLI tokens | source |
| --- | --- | --- |
| @0xrag/x402-2 | `npx awal@latest x402 pay <url>` | `.openclaw/skills/x402-2/SKILL.md` (installed via `openclaw skills install`) |
| @nansen-devops/nansen-mpp-payment | `tempo request … <url>` | `nansen-mpp-payment/SKILL.md` |

npm payment CLIs in `paymentClis` default: `x402-proxy`, `awal`, `tempo`, `agentcash`, `mppx`, `link-cli` (from `@vet402/guard-core` / core `SOURCES.md`).

Other top-5 x402 skills (lumenfromthefuture/x402, epistemedeus/x402-bazaar-check, meridian-agentic/x402-seller-trust-audit, sukrutkrdg/token-verdict-safe-swap) document library or HTTP flows, not additional payment CLI binaries beyond the npm table.

## OpenClaw shell tool

| tool | source |
| --- | --- |
| `exec` | `openclaw@2026.12.21` docs/tools/exec.md |
| `gateway_exec`, `node_exec`, `sandbox_exec` | `openclaw@2026.12.21` docs/plugins/codex-harness.md |
| `process`, `gateway_process`, `sandbox_process` | `openclaw@2026.12.21` docs/gateway/background-process.md, docs/plugins/codex-harness.md |
| `automations`, `cron` (`add`, `update`, `plan`) | `openclaw@2026.12.21` docs/automation/cron-jobs.md; nested `command` and `argv` |
| `terminal` (`input`) | `openclaw@2026.12.21` docs/web/control-ui/panels.md |
