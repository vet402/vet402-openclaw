import {
  ApprovalLedger,
  check,
  decide,
  DEFAULT_PAYMENT_CLIS,
  extractFromTool,
  extractPayments,
  unreadableUrlRecord,
  type GuardDecision,
  type PaymentExtract,
  type ToolUrlMap,
  type Vet402Record,
} from "./vendor/guard-core/index.js";

export const PLUGIN_VERSION = "0.1.4";
export const USER_AGENT = `vet402-openclaw/${PLUGIN_VERSION}`;

/** Payment tools of OpenClaw plugins and MCP servers (see SOURCES.md). */
export const DEFAULT_GUARD_TOOLS = [
  "mpp_fetch",
  "x402_fetch",
  "x_payment",
  "x402_payment",
  "pay_x402",
  "x_request",
  "x402_pay",
  "x402_pay_tool",
  "pay_fetch",
  "pay-fetch",
] as const;

export const DEFAULT_WATCH_TOOLS = [] as const;
/** `exec`, and the names OpenClaw gives its shell on Codex turns. */
export const DEFAULT_SHELL_TOOLS = ["exec", "gateway_exec", "node_exec", "sandbox_exec"] as const;
/** OpenClaw starts the commands of these jobs itself, without another tool call. */
const AUTOMATION_TOOLS = new Set(["automations", "cron"]);
const PROCESS_TOOLS = new Set(["process", "gateway_process", "sandbox_process"]);

export const URL_TOOL_MAP: ToolUrlMap = {
  "*": ["url", "uri", "endpoint", "href", "target", "resource", "link"],
  pay_x402: ["url", "endpoint", "href", "link", "target"],
  mpp_fetch: ["url"],
  x402_fetch: ["url", "method"],
  x_payment: ["url", "method"],
  x402_payment: ["url", "method"],
  x_request: ["url", "method"],
};

export type PluginSettings = {
  guardTools: string[];
  watchTools: string[];
  shellTools: string[];
  paymentClis: string[];
  unknownPolicy: "ask" | "allow";
};

export type ToolCallContext = {
  trigger?: string;
  requester?: { senderId?: string; senderIsOwner?: boolean };
  sessionKey?: string;
  sessionId?: string;
  toolKind?: string;
  mcpTool?: boolean;
};

export type HookDecision =
  | { kind: "pass" }
  | { kind: "block"; message: string }
  | {
      kind: "approve";
      title: string;
      description: string;
      ruleKey?: string;
      remember: Array<{ url: string; method: string }>;
    };

/** The defaults plus the names in the config. A config can add names, never take a default away. */
function names(raw: unknown, defaults: readonly string[]): string[] {
  const added = typeof raw === "string" ? raw.split(",").map((t) => t.trim()) : [];
  return [...new Set([...defaults, ...added.filter(Boolean)])];
}

export function settingsFromConfig(pluginConfig: Record<string, unknown> = {}): PluginSettings {
  const guardTools = names(pluginConfig.guardTools, DEFAULT_GUARD_TOOLS);
  const watchTools = names(pluginConfig.watchTools, DEFAULT_WATCH_TOOLS);
  const shellTools = names(pluginConfig.shellTools, DEFAULT_SHELL_TOOLS);
  const paymentClis = names(pluginConfig.paymentClis, DEFAULT_PAYMENT_CLIS);
  const unknownPolicy = pluginConfig.unknownPolicy === "allow" ? "allow" : "ask";
  return { guardTools, watchTools, shellTools, paymentClis, unknownPolicy };
}

function matches(toolName: string, patterns: Iterable<string>): boolean {
  const list = [...patterns];
  if (list.includes(toolName)) return true;
  for (const pattern of list) {
    if (/[*?[\\]/.test(pattern) && fnmatchCase(toolName, pattern)) return true;
  }
  return false;
}

/** OpenClaw names an MCP tool `<server>__<tool>`, so a payment tool is matched on any server. */
function matchesPaymentTool(toolName: string, names: string[]): boolean {
  return matches(toolName, names) || names.some((name) => plain(toolName).endsWith(`__${plain(name)}`));
}

/** `X402-Pay` and `x402_pay-2` (OpenClaw numbers a second tool of the same name) are both `x402_pay`. */
const plain = (name: string): string => name.toLowerCase().replace(/-\d+$/, "").replaceAll("-", "_");

function fnmatchCase(value: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const re = `^${escaped.replace(/\*/g, ".*").replace(/\?/g, ".")}$`;
  return new RegExp(re).test(value);
}

export function personCanAnswer(ctx?: ToolCallContext): boolean {
  const trigger = ctx?.trigger;
  if (trigger === "cron" || trigger === "heartbeat") return false;
  // OpenClaw names neither for an MCP tool call. Ask: without an approver, OpenClaw stops the call itself.
  if (ctx?.mcpTool && trigger === undefined && ctx.requester === undefined) return true;
  return Boolean(ctx?.requester?.senderId || ctx?.requester?.senderIsOwner);
}

/** OpenClaw cuts an approval text at 512 characters. */
const MAX_APPROVAL_TEXT = 512;

/** Text that names every seller, or null when it does not fit: nobody can approve a seller they do not see. */
function approvalText(message: string, open: Vet402Record[]): string | null {
  if (message.length <= MAX_APPROVAL_TEXT) return message;
  const sellers = new Set(
    open.map((r) => {
      const why = [r.status, ...r.reasons].join(" ");
      return r.url ? `${r.method} ${r.url} (${why})` : "a seller whose URL could not be read";
    }),
  );
  const short = `vet402 cannot clear this payment to ${sellers.size} seller(s): ${[...sellers].join(", ")}. Refusing pays nothing.`;
  return short.length <= MAX_APPROVAL_TEXT ? short : null;
}

function toHook(
  gd: GuardDecision,
  remember: Array<{ url: string; method: string }>,
  open: Vet402Record[],
): HookDecision {
  if (gd.outcome === "allow") return { kind: "pass" };
  if (gd.outcome === "block") return { kind: "block", message: gd.message };
  const description = approvalText(gd.message, open);
  if (description === null) {
    return {
      kind: "block",
      message:
        "The sellers in this call do not fit in one approval. Pay them one at a time. The payment was not made.",
    };
  }
  return {
    kind: "approve",
    title: "Pay this seller?",
    description,
    ruleKey: gd.ruleKey,
    remember,
  };
}

async function recordForUrl(
  url: string | null,
  method: string,
  ledger: ApprovalLedger,
  signal?: AbortSignal,
): Promise<Vet402Record> {
  if (url === null) return unreadableUrlRecord(method);
  const record = await check(url, method, signal);
  ledger.syncRecord(record);
  return record;
}

async function decideExtractions(
  extractions: Array<{ url: string | null; method: string }>,
  settings: PluginSettings,
  ctx: ToolCallContext | undefined,
  ledger: ApprovalLedger,
  signal?: AbortSignal,
  forceBlock = false,
): Promise<HookDecision> {
  if (!extractions.length) return { kind: "pass" };

  const records: Vet402Record[] = [];
  const remember: Array<{ url: string; method: string }> = [];

  // All at once: OpenClaw lets the call run when the hook takes longer than its limit.
  const looked = await Promise.all(extractions.map((ex) => recordForUrl(ex.url, ex.method, ledger, signal)));
  for (const record of looked) {
    records.push(record);
    if (record.url && !ledger.isApproved(record.url, record.method)) {
      remember.push({ url: record.url, method: record.method });
    }
  }

  if (forceBlock) {
    const blockers = records.filter((r) => r.status === "BLOCK");
    if (blockers.length) {
      const gd = decide(
        blockers,
        { canAsk: false, unknownPolicy: settings.unknownPolicy },
        blockers.map((r) => r.method),
      );
      return toHook(gd, remember, blockers);
    }
  }

  const open = records.filter((r) => !ledger.isApproved(r.url, r.method));
  if (!open.length) return { kind: "pass" };

  const canAsk = personCanAnswer(ctx);
  // "allow" is for sellers without a record. A URL that cannot be read was never looked up.
  const unknownPolicy = open.some((r) => !r.url) ? "ask" : settings.unknownPolicy;
  const gd = decide(open, { canAsk, unknownPolicy }, open.map((r) => r.method));
  // Remember only the sellers the person was asked about.
  const asked = open.filter((r) => decide([r], { canAsk: true, unknownPolicy }, [r.method]).outcome === "ask");
  const openRemember = remember.filter((row) =>
    asked.some((r) => r.url === row.url && r.method === row.method),
  );
  return toHook(gd, openRemember, open);
}

async function shellCheck(
  command: string,
  settings: PluginSettings,
  ctx: ToolCallContext | undefined,
  ledger: ApprovalLedger,
  signal?: AbortSignal,
): Promise<HookDecision> {
  let payments;
  try {
    payments = extractPayments(command, settings.paymentClis);
  } catch {
    return {
      kind: "block",
      message:
        "vet402 could not read the shell command. The payment was not made.",
    };
  }
  if (!payments.length) return { kind: "pass" };
  const extractions = payments.map((p: PaymentExtract) => ({
    url: p.url,
    method: p.method,
  }));
  return decideExtractions(extractions, settings, ctx, ledger, signal);
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** Key names of `process` send-keys. OpenClaw types any other name as it is, without its modifiers. */
const KEY_NAME =
  /^(?:enter|return|kp[\d/*+.-]|kpenter|esc|escape|bspace|backspace|up|down|left|right|home|end|pageup|pgup|ppage|pagedown|pgdn|npage|insert|ic|delete|del|dc|btab|f(?:[1-9]|1[0-2]))$/i;
const CTRL_CHAR = /^[@-_a-z?3-7]$/i;

/** What one send-keys token types. A key that is not text ends a line. */
function typedKey(raw: string): string {
  const token = raw.trim();
  if (token.length === 2 && token[0] === "^" && CTRL_CHAR.test(token[1])) return "\n";
  const key = token.replace(/^(?:[cms]-)+(?=.)/is, "");
  const mods = token.slice(0, token.length - key.length).toLowerCase();
  if (/^space$/i.test(key)) return " ";
  if (/^tab$/i.test(key)) return mods.includes("s") ? "\n" : "\t";
  if (KEY_NAME.test(key)) return "\n";
  if (key.length !== 1) return key;
  if (mods.includes("c") && CTRL_CHAR.test(key)) return "\n";
  return (mods.includes("m") ? "\n" : "") + (mods.includes("s") ? key.toUpperCase() : key);
}

/** Everything one `process` call types, in the order OpenClaw sends it. Enter and other keys end a line. */
function typedText(params: Record<string, unknown>): string {
  const bytes = list(params.hex)
    .map((h) => h.trim().replace(/^0x/i, ""))
    .filter((h) => /^[0-9a-f]{1,2}$/i.test(h))
    .map((h) => Number.parseInt(h, 16));
  const keys = list(params.keys).map(typedKey);
  return [
    text(params.data),
    text(params.text),
    text(params.literal) + Buffer.from(bytes).toString("utf8") + keys.join(""),
  ]
    .join("\n")
    .replace(/\x1b\[20[01]~/g, "")
    .replace(/[\x00-\x08\x0a-\x1f\x7f]+/g, "\n")
    .trim();
}

const shellWord = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

/** Every command in an automation call, wherever the job puts it: OpenClaw also repairs misplaced fields. */
function jobCommands(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(jobCommands);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([raw, v]) => {
    // OpenClaw also accepts " command " and "schedule.command", and stores both as the job's command.
    const key = raw.split(".").pop()!.replace(/^[\s"']+|[\s"']+$/g, "");
    if (key !== "command" && key !== "argv" && key !== "input") return jobCommands(v);
    if (typeof v === "string") return [v];
    return Array.isArray(v) ? [v.map((word) => shellWord(String(word))).join(" ")] : jobCommands(v);
  });
}

async function guardCheck(
  toolName: string,
  args: Record<string, unknown>,
  settings: PluginSettings,
  ctx: ToolCallContext | undefined,
  ledger: ApprovalLedger,
  signal?: AbortSignal,
): Promise<HookDecision> {
  const extracted = extractFromTool(toolName, args, URL_TOOL_MAP);
  const method =
    extracted?.method ??
    (typeof args.method === "string" ? args.method : "GET");
  const extractions = [
    extracted
      ? { url: extracted.url, method: extracted.method }
      : { url: null, method },
  ];
  return decideExtractions(extractions, settings, ctx, ledger, signal);
}

async function watchCheck(
  toolName: string,
  args: Record<string, unknown>,
  settings: PluginSettings,
  ctx: ToolCallContext | undefined,
  ledger: ApprovalLedger,
  signal?: AbortSignal,
): Promise<HookDecision> {
  const extracted = extractFromTool(toolName, args, URL_TOOL_MAP);
  if (!extracted) return { kind: "pass" };
  return decideExtractions(
    [{ url: extracted.url, method: extracted.method }],
    settings,
    ctx,
    ledger,
    signal,
    true,
  );
}

export async function evaluateBeforeTool(
  toolName: string,
  params: Record<string, unknown>,
  settings: PluginSettings,
  ctx: ToolCallContext | undefined,
  ledger: ApprovalLedger,
  signal?: AbortSignal,
): Promise<HookDecision> {
  const shellSet = new Set(settings.shellTools);

  // The outer Code Mode call holds JavaScript. Each tool it calls runs this hook again with its own name.
  if (ctx?.toolKind === "code_mode_exec") return { kind: "pass" };

  // Text typed into a shell that is still running.
  if (PROCESS_TOOLS.has(toolName) && shellSet.has("exec")) {
    const typed = typedText(params);
    return typed ? shellCheck(typed, settings, ctx, ledger, signal) : { kind: "pass" };
  }

  if (toolName === "terminal") {
    const typed = text(params.action) === "input" ? typedText({ data: params.data }) : "";
    return typed ? shellCheck(typed, settings, ctx, ledger, signal) : { kind: "pass" };
  }

  if (AUTOMATION_TOOLS.has(toolName)) {
    let job: unknown = params.job;
    if (typeof job === "string") {
      try {
        job = JSON.parse(job); // OpenClaw reads a job sent as JSON text too.
      } catch {
        job = undefined;
      }
    }
    // One `sh -c` each, so an open quote or here-document in one command cannot hide the next.
    const commands = jobCommands({ ...params, job }).map((c) => `sh -c ${shellWord(c)}`);
    return commands.length
      ? shellCheck(commands.join("\n"), settings, ctx, ledger, signal)
      : { kind: "pass" };
  }

  if (matches(toolName, shellSet)) {
    const command = params.command;
    if (typeof command !== "string") {
      return {
        kind: "block",
        message:
          "vet402 could not read the shell command. The payment was not made.",
      };
    }
    return shellCheck(command, settings, ctx, ledger, signal);
  }
  const payer = { ...ctx, mcpTool: toolName.includes("__") };
  if (matchesPaymentTool(toolName, settings.guardTools)) {
    return guardCheck(toolName, params, settings, payer, ledger, signal);
  }
  if (matchesPaymentTool(toolName, settings.watchTools)) {
    return watchCheck(toolName, params, settings, payer, ledger, signal);
  }
  return { kind: "pass" };
}

export function hookDecisionToOpenClaw(
  decision: HookDecision,
  onApproved?: (rows: Array<{ url: string; method: string }>) => void,
  onUnanswered?: (message: string) => void,
):
  | {
      block?: boolean;
      blockReason?: string;
      requireApproval?: {
        title: string;
        description: string;
        allowedDecisions?: Array<"allow-once" | "deny">;
        onResolution?: (
          result: "allow-once" | "allow-always" | "deny" | "timeout" | "cancelled",
        ) => void | Promise<void>;
      };
    }
  | undefined {
  if (decision.kind === "pass") return undefined;
  if (decision.kind === "block") {
    return { block: true, blockReason: decision.message };
  }
  const remember = decision.remember;
  return {
    requireApproval: {
      title: decision.title,
      description: decision.description,
      allowedDecisions: ["allow-once", "deny"],
      onResolution: (result) => {
        if (result === "allow-once" && onApproved && remember.length) {
          onApproved(remember);
        }
        if (result === "timeout" || result === "cancelled") onUnanswered?.(decision.description);
      },
    },
  };
}

/** Undefined when the host names no conversation: such a call shares its approvals with nobody. */
export function ledgerKey(ctx?: ToolCallContext): string | undefined {
  if (ctx?.sessionId) return `id:${ctx.sessionId}`;
  if (ctx?.sessionKey) return `key:${ctx.sessionKey}`;
  return undefined;
}