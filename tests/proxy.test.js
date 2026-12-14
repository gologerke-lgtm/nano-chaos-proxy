const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { ChaosProxy } = require("../src/proxy");

const execFileAsync = promisify(execFile);

test("ChaosProxy forwards requests and adds x-chaos-proxied header", async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  await new Promise((r) => upstream.listen(0, r));
  const upPort = upstream.address().port;

  const proxy = new ChaosProxy({ port: 0, target: "http://127.0.0.1:" + upPort });
  const proxyAddr = await proxy.start();

  const res = await fetch(`http://127.0.0.1:${proxyAddr.port}/hello?x=1`);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-chaos-proxied"), "true");
  assert.deepEqual(body, { ok: true, path: "/hello?x=1" });

  await proxy.stop();
  upstream.closeAllConnections();
  await new Promise((r) => upstream.close(r));
});

test("ChaosProxy injects latency, errors, and updates config at runtime", async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("ok");
  });
  await new Promise((r) => upstream.listen(0, r));
  const upPort = upstream.address().port;

  const proxy = new ChaosProxy({ port: 0, target: "http://127.0.0.1:" + upPort, latencyMs: 60 });
  const proxyAddr = await proxy.start();
  const base = `http://127.0.0.1:${proxyAddr.port}`;

  const t0 = Date.now();
  const okRes = await fetch(base + "/ping");
  assert.equal(okRes.status, 200);
  assert.ok(Date.now() - t0 >= 50);

  const cfgRes = await fetch(base + "/_chaos/config", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ errorRate: 1, errorStatus: 502, latencyMs: 0 })
  });
  assert.equal(cfgRes.status, 200);

  const errRes = await fetch(base + "/ping");
  assert.equal(errRes.status, 502);
  assert.equal(errRes.headers.get("x-chaos-injected"), "true");

  const statsRes = await fetch(base + "/_chaos/stats");
  const stats = await statsRes.json();
  assert.equal(stats.stats.totalRequests, 2);
  assert.equal(stats.stats.forwarded, 1);
  assert.equal(stats.stats.injectedErrors, 1);

  await proxy.stop();
  upstream.closeAllConnections();
  await new Promise((r) => upstream.close(r));
});

test("CLI --help exits 0 and prints usage", async () => {
  const { stdout } = await execFileAsync(process.execPath, ["bin/cli.js", "--help"], { encoding: "utf8" });
  assert.match(stdout, /Usage: nano-chaos/);
});
