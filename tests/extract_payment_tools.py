#!/usr/bin/env python3
"""Extract registerTool names and URL param keys from npm-packed payment plugins."""
import re
import tarfile
from pathlib import Path

PACK_DIR = Path("/tmp/vet402-npm-pack")
OUT = Path(__file__).resolve().parents[1] / "SOURCES.md"

PACKAGES = [
    "openclaw-x402-0.12.1.tgz",
    "openclaw-mpp-0.2.8.tgz",
    "x402-proxy-0.13.0.tgz",
    "elliotpadfield-openclaw-x402-0.1.1.tgz",
    "zauthx402-openclaw-x402-0.1.6.tgz",
    "parad0x_labs-openclaw-x402-pay-2.0.2.tgz",
]

NAME_RE = re.compile(r'name\s*:\s*["\']([^"\']+)["\']')
REGISTER_CTX = re.compile(r"registerTool\s*\(", re.M)


def scan_file(text: str, relpath: str):
    tools = []
    lines = text.splitlines()
    for i, line in enumerate(lines, 1):
        if "registerTool" in line or (i > 1 and "registerTool" in lines[i - 2]):
            window = "\n".join(lines[max(0, i - 3) : min(len(lines), i + 40)])
            m = re.search(r'name\s*:\s*["\']([^"\']+)["\']', window)
            if m:
                tool_name = m.group(1)
                url_keys = []
                for key in ("url", "uri", "endpoint", "href", "target", "resource", "link"):
                    if re.search(rf'\b{key}\s*:', window):
                        url_keys.append(key)
                tools.append((tool_name, url_keys, relpath, i))
    return tools


def main():
    rows = []
    for pack in PACKAGES:
        tgz = PACK_DIR / pack
        if not tgz.exists():
            rows.append((pack, "?", "?", "?", "?", f"missing {tgz}"))
            continue
        pkg_name = pack.rsplit("-", 1)[0]
        with tarfile.open(tgz, "r:gz") as tf:
            for member in tf.getmembers():
                if not member.isfile():
                    continue
                if not member.name.endswith((".js", ".mjs", ".ts", ".cjs")):
                    continue
                if "node_modules" in member.name:
                    continue
                f = tf.extractfile(member)
                if not f:
                    continue
                try:
                    text = f.read().decode("utf-8", errors="replace")
                except Exception:
                    continue
                relpath = member.name.split("/", 1)[-1]
                for tool_name, url_keys, path, lineno in scan_file(text, member.name):
                    rows.append(
                        (
                            pkg_name,
                            pack,
                            tool_name,
                            ",".join(url_keys) if url_keys else "(none in window)",
                            f"{member.name}:{lineno}",
                            "guarded" if url_keys else "watch-only?",
                        )
                    )

    # dedupe
    seen = set()
    unique = []
    for r in rows:
        key = (r[0], r[2])
        if key in seen:
            continue
        seen.add(key)
        unique.append(r)

    lines = [
        "# Payment plugin sources (read-only npm pack)",
        "",
        "| npm package | packed version file | tool name | URL arg keys | source file:line | notes |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for r in unique:
        lines.append(f"| {r[0]} | {r[1]} | {r[2]} | {r[3]} | {r[4]} | {r[5]} |")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {len(unique)} rows to {OUT}")


if __name__ == "__main__":
    main()