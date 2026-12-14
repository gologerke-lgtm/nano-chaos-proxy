# nano-chaos-proxy

Zero-dependency HTTP chaos and fault-injection reverse proxy for Node.js with a live runtime control API.

## Features
- **Latency & Jitter Injection**: Simulate slow upstreams with deterministic latency and random jitter.
- **HTTP Fault Injection**: Inject configurable HTTP error rates and status codes (`502`, `503`, `504`, etc.).
- **Connection Drops**: Simulate abrupt TCP socket resets via `--drop-rate`.
- **Live Control API**: Inspect metrics (`GET /_chaos/stats`), update fault rules live (`POST /_chaos/config`), or reset counters (`POST /_chaos/reset`).

## Usage
```bash
# Proxy port 8080 to an upstream service with 150ms latency and 10% 503 errors
node bin/cli.js --port 8080 --target http://127.0.0.1:3000 --latency 150 --jitter 50 --error-rate 0.1

# Update chaos rules live at runtime
curl -X POST http://127.0.0 \
  -H "content-type: application/json" \
  -d '{"errorRate": 0.5, "latencyMs": 300}'

# Inspect live proxy statistics
curl http://127.0.0
```

## Testing
```bash
npm test
```
