const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");

const ZcashRPC = require("../lib/zcashRpc");

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

function rpcAt(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zsp-rpc-"));
  const cookie = path.join(dir, "cookie");
  fs.writeFileSync(cookie, "__cookie__:secret\n");
  return new ZcashRPC({ rpcHost: "127.0.0.1", rpcPort: port, rpcCookiePath: cookie }, quiet);
}

function closedPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

test("a node that is not listening yet counts as not ready", async () => {
  const rpc = rpcAt(await closedPort());
  const err = await rpc.getInfo().then(() => null, (e) => e);
  assert.ok(err, "getInfo must fail against a closed port");
  assert.strictEqual(err.code, "ECONNREFUSED");
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(err), true);
});

test("a node that drops the connection mid-start counts as not ready", async () => {
  const srv = net.createServer((sock) => sock.destroy());
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  try {
    const rpc = rpcAt(srv.address().port);
    const err = await rpc.getInfo().then(() => null, (e) => e);
    assert.ok(err, "getInfo must fail when the socket is dropped");
    assert.strictEqual(ZcashRPC.isNodeNotReadyError(err), true);
  } finally {
    srv.close();
  }
});

test("a node container whose address is not up yet counts as not ready", () => {
  const e = new Error("RPC getblockchaininfo Failed: Network Error - connect EHOSTUNREACH 172.30.42.4:18232");
  e.code = "EHOSTUNREACH";
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(e), true);
});

test("zebrad warm-up replies still count as not ready", () => {
  assert.strictEqual(ZcashRPC.isNodeNotReadyError({ rpc: { code: -28, message: "x" } }), true);
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(new Error("Loading block index...")), true);
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(new Error("Verifying blocks")), true);
});

test("a node still catching up to the tip counts as not ready", () => {
  const msg = "Zebra has not synced to the chain tip, time since tip: TimeDelta { secs: 2215639, nanos: 0 }";
  assert.strictEqual(ZcashRPC.isNodeNotReadyError({ rpc: { code: -10, message: msg } }), true);
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(new Error(msg)), true);
});

test("real RPC and auth failures are still fatal", () => {
  assert.strictEqual(ZcashRPC.isNodeNotReadyError({ rpc: { code: -8, message: "Invalid parameter" } }), false);
  const auth = new Error("RPC getblockchaininfo Failed: 401 - Request failed with status code 401");
  auth.status = 401;
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(auth), false);
  assert.strictEqual(ZcashRPC.isNodeNotReadyError(null), false);
});
