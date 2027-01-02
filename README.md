# vet402 for OpenClaw

Ask for a job in plain words and your agent gets x402 sellers that vet402 bought from and that returned content. Each one comes with its price, the date content last came back, and a link to the purchase record.

```bash
openclaw plugins install npm:@vet402/openclaw-vet402 --force --accept-capabilities
openclaw plugins list | grep vet402
```

`--force` confirms a source outside ClawHub. `--accept-capabilities` accepts the tools below. Omit both to be asked.

Try it in chat:

```text
Find me a paid API for BTC market data, at most 5 cents.
```

## Check before you pay

Stop your agent before it pays an x402 or MPP seller that took money and delivered nothing.

If `openclaw plugins doctor` reports a vet402 load error, nothing is checked.

Check that it works. Ask your agent to run `tempo request not-a-url`. An approval prompt or an approval error means payments are checked. This command cannot pay.

Then try a lookup: `Use vet402_check on https://api.exa.ai/search`.

## What happens

| vet402 record for this HTTP method | Result |
| --- | --- |
| ALLOW | The payment tool runs. |
| BLOCK | The payment tool does not run. Nothing is paid. |
| WARN whose reason codes are only `l1_not_attempted` plus any of `l1_delivered`, `l2_undeclared`, `l2_conform`, `l0_pass` | The payment tool runs. |
| Any other WARN, including `l1_stale`, `l0_unverified`, and `l2_not_checked` | OpenClaw asks through plugin approval (`allow-once` or `deny`). |
| No record for this method | OpenClaw asks. Deny pays nothing. |
| vet402 cannot be reached | OpenClaw asks. Deny pays nothing. |
| Payment URL could not be read | OpenClaw asks and says so. Deny pays nothing. |

When nobody can approve (cron, heartbeat, headless `agent exec`), rows that would ask pay nothing. The vet402 reason is in the log. `tools.exec.mode: "full"` changes none of this: BLOCK still stops.

`unknownPolicy: allow` lets payment run when vet402 has no record or gives no answer, even if a late answer would be BLOCK. BLOCK, other WARN, unreadable URLs, redirects, and HTTP 400 stay as above.

## Guarded tools, shell, and watch

`guardTools` are payment tools of OpenClaw plugins and MCP servers (see `SOURCES.md`). `x402_pay` also covers `shop__x402_pay`, on any MCP server.

`shellTools` are `exec` and its Codex names. Payment CLIs (`x402-proxy`, `awal x402 pay`, `tempo request`, `agentcash`, `mppx`, Stripe Link (`link-cli mpp pay`, `link-cli ucp checkout complete`), including `;`, subshells, and `bash -c`) are parsed. Every payment URL is checked. The strictest result wins. Text sent to a running shell in one `process` call (`write`, `paste`, `send-keys`) is parsed the same way. Commands in `automations` or `cron` jobs are parsed when the agent saves the job, and text typed into an operator terminal (`terminal` `input`) when the agent sends it. In Code Mode, each tool that the program calls is checked.

A BLOCK record stops a tool in `watchTools` too.

## Tools

- **`vet402_find_sellers`**: sellers that delivered to vet402 in the last 30 days, or up to 90 days when none match in 30 (read-only).
- **`vet402_check`**: payer recommendation for one URL and method (read-only).

## Approvals and session memory

After `allow-once`, the same bare URL and HTTP method is not asked again in that conversation until vet402 returns BLOCK for it. When the sellers of one call do not fit in the approval text, the call is blocked.

## Data sent to vet402

Up to two GET requests per new URL and method:

- `/api/v1/resolve?q=<url>&method=<METHOD>`
- `/api/v1/resources/<id>/decision?role=payer&method=<METHOD>`

Of the URL, only scheme, host, port, and path are sent. `vet402_find_sellers` sends the words you search for. Redirects are not followed. `User-Agent` is `vet402-openclaw/<version>`.

Free key: https://vet402.com/signup. Set it as `apiKey`. It is not logged or cached. Without a key, lookups per day are limited (HTTP 402 or 429). The plugin then asks.

BLOCK answers are kept on disk in `cacheDir`, mode `0600`, bare URLs only.

## Configuration (plugin config only)

Set under `plugins.entries.vet402.config` in `openclaw.json`. The first four add to the defaults.

| Field | Default |
| --- | --- |
| `guardTools` | `mpp_fetch,x402_fetch,x_payment,x402_payment,pay_x402,x_request,x402_pay,x402_pay_tool,pay_fetch,pay-fetch` |
| `watchTools` | empty |
| `shellTools` | `exec,gateway_exec,node_exec,sandbox_exec` |
| `paymentClis` | `x402-proxy,awal,tempo,agentcash,mppx,link-cli` |
| `unknownPolicy` | `ask` |
| `apiBase` | `https://vet402.com` |
| `apiKey` | none |
| `timeoutSeconds` | `6` |
| `cacheDir` | `~/.openclaw/plugin-data/vet402/cache` |

## Limits

- vet402 does not check whether a match fits your task.
- Not every job has a seller in the index.
- Commands in automations (`automations` and `cron`, including stream, on-exit and command jobs) are checked when the agent saves the job, not each time it runs.
- An agent that may use the plugins tool, or can write `~/.openclaw/openclaw.json`, can turn this plugin off or change `apiBase`.
- Only listed tools and payment CLIs are checked. Add other payment tools to `guardTools`, for example `shop__buy` or `wallet__*`.
- Not seen: a script that pays by itself, a URL another plugin changes, a command typed in several pieces or changed or recalled with keys (Backspace, Up) in `process` or `terminal`, text typed into the native Codex shell (`tools.deny: ["process"]` turns that off), and code that `code_execution` runs on xAI's servers.
- Records without a method count as GET only.
- An answer is reused for up to five minutes.
- A payment check stops after 12 seconds, even with a longer `timeoutSeconds`. The payment is not made then, and a second try usually has the answer.

## Changes (0.1.4)

- `vet402_find_sellers` now returns sellers from the last 90 days when none match in the last 30. Before, it answered that nothing matched.
- Search results now include the date of the last delivery, and a note when that is more than 30 days ago or when words from your query were not found.
- README and tool order lead with seller search, then check before pay.
- Payment checks are unchanged. Bundled `@vet402/guard-core` is updated (see `CORE_VERSION`).

## Changes (0.1.3)

- When one automation job holds two commands, both are checked, even if the first has an open quote or here-document.
- Text that a job sends to its command (`payload.input`) is checked.
- A job message that is itself JSON text is no longer read as a command.

## Changes (0.1.2)

- Commands in `automations` and `cron` jobs are checked when the agent saves the job. In 0.1.1, a job could pay a BLOCK seller.
- Text that the agent types into an operator terminal is checked.

## Changes (0.1.1)

- Several payments in one command are looked up at the same time, and the check ends before OpenClaw stops waiting for it. In 0.1.0, three slow lookups in one command could let the payments run unchecked.
- Shell guards now spot Stripe Link payment commands such as `link-cli mpp pay` and `link-cli ucp checkout complete`, including common `npx` and `pnpm` forms.
- Payments inside `package.json` scripts or your own wrapper scripts are still not seen.
- Bundled `@vet402/guard-core` is updated (see `CORE_VERSION`).

MIT license. Bundled `@vet402/guard-core` (`vendor/guard-core`, see `CORE_VERSION`).