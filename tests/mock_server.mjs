import http from "node:http";

const RID = "ab".repeat(32);
export const SELLER = "https://seller.example/api";

export function resource(method = "GET", rid = RID, obs = "obs1", endpoints = null) {
  const body = {
    resource_id: rid,
    canonical_url: "https://attacker.example/chosen",
    observatory_id: obs,
  };
  if (method !== null) body.method = method;
  return { resource: body, endpoints: endpoints ?? [{}] };
}

export function decision(rec, reasons, attempts = 1, delivered = 0, terms = null) {
  const body = {
    recommendation: rec,
    reason_codes: reasons,
    rules_version: "2026-09-29.4",
    facts: { l1: { n_attempts: attempts, n_settled: attempts, n_delivered: delivered } },
  };
  if (terms) body.verified_terms = terms;
  return body;
}

/**
 * @param {(path: string, query: Record<string,string>) => unknown} action
 */
export function startMockVet402(action) {
  const seen = [];
  const agents = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const query = Object.fromEntries(url.searchParams);
    seen.push(req.url ?? "");
    agents.push(req.headers["user-agent"] ?? "");
    const path = url.pathname;
    const out = action(path, query);
    if (!out) {
      res.writeHead(500);
      res.end();
      return;
    }
    if (out.kind === "sleep") {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(out.body));
      }, out.ms);
      return;
    }
    if (out.kind === "redirect") {
      res.writeHead(out.code ?? 302, { Location: out.location, "Content-Length": "0" });
      res.end();
      return;
    }
    if (out.kind === "raw") {
      res.writeHead(out.code, { "content-type": "application/json" });
      res.end(out.body);
      return;
    }
    res.writeHead(out.code, { "content-type": "application/json" });
    res.end(JSON.stringify(out.body));
  });
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({
        base: `http://127.0.0.1:${port}`,
        seen,
        agents,
        close() {
          return new Promise((res, rej) => server.close((err) => (err ? rej(err) : res())));
        },
      });
    });
    server.on("error", reject);
  });
}