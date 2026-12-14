const http = require("node:http");
const { URL } = require("node:url");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

class ChaosProxy {
  constructor(opts = {}) {
    if (!opts.target) throw new Error("target URL is required");
    this.target = new URL(opts.target);
    this.port = Number(opts.port ?? 8080);
    this.config = {
      latencyMs: Number(opts.latencyMs ?? 0),
      jitterMs: Number(opts.jitterMs ?? 0),
      errorRate: Number(opts.errorRate ?? 0),
      errorStatus: Number(opts.errorStatus ?? 503),
      dropRate: Number(opts.dropRate ?? 0),
      timeoutMs: Number(opts.timeoutMs ?? 10000)
    };
    this.stats = {
      totalRequests: 0,
      forwarded: 0,
      injectedErrors: 0,
      dropped: 0,
      upstreamErrors: 0,
      totalAddedLatencyMs: 0
    };
    this.server = http.createServer((req, res) => this.#handleRequest(req, res));
  }

  getStats() {
    const avgAddedLatencyMs = this.stats.totalRequests > 0
      ? Number((this.stats.totalAddedLatencyMs / this.stats.totalRequests).toFixed(2))
      : 0;
    return {
      target: this.target.origin,
      config: { ...this.config },
      stats: { ...this.stats, avgAddedLatencyMs }
    };
  }

  updateConfig(patch = {}) {
    const numericKeys = ["latencyMs", "jitterMs", "errorRate", "errorStatus", "dropRate", "timeoutMs"];
    for (const key of numericKeys) {
      if (patch[key] !== undefined && Number.isFinite(Number(patch[key]))) {
        this.config[key] = Number(patch[key]);
      }
    }
    return { ...this.config };
  }

  resetStats() {
    this.stats = {
      totalRequests: 0,
      forwarded: 0,
      injectedErrors: 0,
      dropped: 0,
      upstreamErrors: 0,
      totalAddedLatencyMs: 0
    };
    return this.getStats();
  }

  async #handleRequest(req, res) {
    if (req.url === "/_chaos/stats" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(this.getStats(), null, 2));
      return;
    }

    if (req.url === "/_chaos/config" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(this.config, null, 2));
      return;
    }

    if (req.url === "/_chaos/config" && req.method === "POST") {
      try {
        const patch = await readJsonBody(req);
        const updated = this.updateConfig(patch);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(updated, null, 2));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid JSON payload" }));
      }
      return;
    }

    if (req.url === "/_chaos/reset" && req.method === "POST") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(this.resetStats(), null, 2));
      return;
    }

    this.stats.totalRequests += 1;

    if (this.config.dropRate > 0 && Math.random() < this.config.dropRate) {
      this.stats.dropped += 1;
      req.socket.destroy();
      return;
    }

    const jitter = this.config.jitterMs > 0
      ? Math.round((Math.random() * 2 - 1) * this.config.jitterMs)
      : 0;
    const delayMs = Math.max(0, this.config.latencyMs + jitter);
    if (delayMs > 0) {
      this.stats.totalAddedLatencyMs += delayMs;
      await sleep(delayMs);
    }

    if (this.config.errorRate > 0 && Math.random() < this.config.errorRate) {
      this.stats.injectedErrors += 1;
      res.writeHead(this.config.errorStatus, {
        "content-type": "application/json",
        "x-chaos-injected": "true"
      });
      res.end(JSON.stringify({
        error: "Injected chaos fault",
        status: this.config.errorStatus
      }));
      return;
    }

    const upstreamUrl = new URL(req.url || "/", this.target);
    const headers = { ...req.headers, host: this.target.host };

    const proxyReq = http.request({
      hostname: upstreamUrl.hostname,
      port: upstreamUrl.port || 80,
      path: upstreamUrl.pathname + upstreamUrl.search,
      method: req.method,
      headers,
      timeout: this.config.timeoutMs
    }, (proxyRes) => {
      this.stats.forwarded += 1;
      res.writeHead(proxyRes.statusCode || 502, {
        ...proxyRes.headers,
        "x-chaos-proxied": "true"
      });
      proxyRes.pipe(res);
    });

    proxyReq.on("timeout", () => {
      proxyReq.destroy(new Error("Upstream timeout"));
    });

    proxyReq.on("error", (err) => {
      this.stats.upstreamErrors += 1;
      if (!res.headersSent) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Upstream error", message: err.message }));
      }
    });

    req.pipe(proxyReq);
  }

  start() {
    return new Promise((resolve) => {
      this.server.listen(this.port, () => resolve(this.server.address()));
    });
  }

  stop() {
    return new Promise((resolve) => {
      this.server.closeAllConnections?.();
      this.server.close(() => resolve());
    });
  }
}

module.exports = { ChaosProxy };
