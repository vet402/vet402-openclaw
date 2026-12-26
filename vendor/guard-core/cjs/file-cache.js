"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CACHE_MS = void 0;
exports.readDiskCache = readDiskCache;
exports.writeDiskCache = writeDiskCache;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
exports.CACHE_MS = 300_000;
function cachePath(dir, key) {
    return (0, node_path_1.join)(dir, `${(0, node_crypto_1.createHash)("sha256").update(key).digest("hex")}.json`);
}
const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
/**
 * Only BLOCK is stored and only BLOCK is read back. Whoever can write to the directory can make the
 * guard stricter, never weaker: a forged ALLOW or WARN is dropped and the seller is looked up again.
 */
function validEntry(parsed, key, now) {
    if (typeof parsed !== "object" || parsed === null)
        return null;
    const { at, value } = parsed;
    if (typeof at !== "number" || !Number.isFinite(at) || at > now || now - at >= exports.CACHE_MS)
        return null;
    if (typeof value !== "object" || value === null)
        return null;
    const r = value;
    const [method, bare] = key.split("\0");
    if (r.status !== "BLOCK" || r.url !== bare || r.method !== method)
        return null;
    if (typeof r.why !== "string" || typeof r.price !== "string")
        return null;
    if (!strings(r.reasons) || !strings(r.adverse))
        return null;
    const count = (n) => (typeof n === "number" && Number.isFinite(n) ? n : null);
    return {
        at,
        value: {
            status: "BLOCK",
            url: r.url,
            method: r.method,
            reasons: r.reasons,
            adverse: r.adverse,
            paid_attempts: count(r.paid_attempts),
            settled: count(r.settled),
            delivered: count(r.delivered),
            rules_version: typeof r.rules_version === "string" ? r.rules_version : undefined,
            page: typeof r.page === "string" ? r.page : null,
            price: r.price,
            why: r.why,
        },
    };
}
function readDiskCache(dir, key, now) {
    const path = cachePath(dir, key);
    let text;
    try {
        text = (0, node_fs_1.readFileSync)(path, "utf8");
    }
    catch {
        return null;
    }
    try {
        const entry = validEntry(JSON.parse(text), key, now);
        if (entry)
            return entry;
    }
    catch {
        /* not JSON */
    }
    try {
        (0, node_fs_1.unlinkSync)(path);
    }
    catch {
        /* the lookup below replaces it */
    }
    return null;
}
function writeDiskCache(dir, key, entry) {
    if (entry.value.status !== "BLOCK")
        return;
    const path = cachePath(dir, key);
    const temporary = `${path}.${(0, node_crypto_1.randomBytes)(8).toString("hex")}.tmp`;
    try {
        // Only a directory made here gets mode 700. One that already exists belongs to the host.
        const made = (0, node_fs_1.mkdirSync)(dir, { recursive: true, mode: 0o700 });
        if (made !== undefined)
            (0, node_fs_1.chmodSync)(dir, 0o700);
        (0, node_fs_1.writeFileSync)(temporary, JSON.stringify(entry), { mode: 0o600, encoding: "utf8", flag: "wx" });
        (0, node_fs_1.renameSync)(temporary, path);
    }
    catch {
        try {
            (0, node_fs_1.unlinkSync)(temporary);
        }
        catch {
            /* the cache is best-effort */
        }
    }
}
