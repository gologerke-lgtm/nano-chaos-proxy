#!/usr/bin/env node
const { parseArgs } = require("node:util");
const { ChaosProxy } = require("../src/proxy");

const { values } = parseArgs({
  options: {
    port: { type: "string", short: "p", default: "8080" },
    target: { type: "string", short: "t" },
    latency: { type: "string", short: "l", default: "0" },
    jitter: { type: "string", short: "j", default: "0" },
    "error-rate": { type: "string", short: "e", default: "0" },
    "error-status": { type: "string", default: "503" },
    "drop-rate": { type: "string", short: "d", default: "0" },
    help: { type: "boolean", short: "h", default: false }
  }
});

if (values.help || !values.target) {
  console.log(`Usage: nano-chaos --target <url> [options]

Options:
  -p, --port <number>          Proxy listen port (default: 8080)
  -t, --target <url>           Upstream target URL (required)
  -l, --latency <ms>           Base injected latency in ms (default: 0)
  -j, --jitter <ms>            Random +/- latency jitter in ms (default: 0)
  -e, --error-rate <0..1>      Probability of HTTP error injection (default: 0)
      --error-status <code>    HTTP status code for injected errors (default: 503)
  -d, --drop-rate <0..1>       Probability of socket drop (default: 0)
  -h, --help                   Show this help message
`);
  process.exit(values.help ? 0 : 1);
}

const proxy = new ChaosProxy({
  port: Number(values.port),
  target: values.target,
  latencyMs: Number(values.latency),
  jitterMs: Number(values.jitter),
  errorRate: Number(values["error-rate"]),
  errorStatus: Number(values["error-status"]),
  dropRate: Number(values["drop-rate"])
});

proxy.start().then((addr) => {
  console.log(`nano-chaos-proxy listening on http://127.0.0.1:${addr.port} -> ${proxy.target.origin}`);
});

process.on("SIGINT", async () => {
  await proxy.stop();
  process.exit(0);
});
