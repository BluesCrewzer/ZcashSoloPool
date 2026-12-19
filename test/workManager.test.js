"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const WorkManager = require("../lib/workManager");
const fx = require("./helpers/fixtures");

const quiet = { info() {}, warn() {}, debug() {}, error() {} };

function makeWM(tpl, verifier = { enabled: true, verify: () => false }) {
  const rpc = { getBlockTemplate: async () => tpl };
  return new WorkManager(rpc, fx.POOL_ADDRESS, quiet, { verifier });
}

test("job records the miner reward a v6 (NU7) coinbase pays the pool address", async () => {
  const job = await makeWM(fx.template()).generateJob(true);
  assert.equal(job.minerRewardZat, 41670668);
});

test("job records the miner reward a v5 coinbase pays the pool address", async () => {
  const tpl = fx.template({ coinbase: fx.coinbaseTx({ version: 5, outputs: fx.NU7_OUTPUTS }) });
  const job = await makeWM(tpl).generateJob(true);
  assert.equal(job.minerRewardZat, 41670668);
});

test("miner reward sums only the outputs that pay the pool address", async () => {
  const outputs = [
    { value: 30000000, script: fx.p2pkh(fx.POOL_HASH160) },
    { value: 4166666, script: fx.p2sh(fx.OTHER_HASH160) },
    { value: 11670668, script: fx.p2pkh(fx.POOL_HASH160) },
  ];
  const job = await makeWM(fx.template({ coinbase: fx.coinbaseTx({ outputs }) })).generateJob(true);
  assert.equal(job.minerRewardZat, 41670668);
});

test("job records the miner reward a V7 (NU8) coinbase pays the pool address", async () => {
  const outputs = [{ value: 41668668, script: fx.p2pkh(fx.POOL_HASH160) }];
  const tpl = fx.template({ coinbase: fx.v7CoinbaseTx({ outputs }) });
  const job = await makeWM(tpl).generateJob(true);
  assert.equal(job.minerRewardZat, 41668668);
});

test("V7 miner reward sums only the outputs that pay the pool address", async () => {
  const tpl = fx.template({ coinbase: fx.v7CoinbaseTx({ outputs: [
    { value: 30000000, script: fx.p2pkh(fx.POOL_HASH160) },
    { value: 4166666, script: fx.p2sh(fx.OTHER_HASH160) },
    { value: 11670668, script: fx.p2pkh(fx.POOL_HASH160) },
  ] }) });
  const job = await makeWM(tpl).generateJob(true);
  assert.equal(job.minerRewardZat, 41670668);
});

test("V7 miner reward is null when the transparent bundle has inputs", async () => {
  const outputs = [{ value: 41668668, script: fx.p2pkh(fx.POOL_HASH160) }];
  const tpl = fx.template({ coinbase: fx.v7CoinbaseTx({ outputs, inputs: 1 }) });
  const job = await makeWM(tpl).generateJob(true);
  assert.equal(job.minerRewardZat, null);
});

test("V7 miner reward is null for a coinbase cut inside its transparent bundle", async () => {
  const outputs = [{ value: 41668668, script: fx.p2pkh(fx.POOL_HASH160) }];
  const full = fx.v7CoinbaseTx({ outputs });
  const wm = makeWM(fx.template());
  const script = wm.buildP2PKHScript(fx.POOL_ADDRESS);
  // The bytes after the transparent bundle (coinbase bundle, auth map) are not read.
  const transparentEnd = full.length - (2 * 3 + fx.V7_COINBASE_BUNDLE.length + 2);
  assert.equal(wm.coinbaseValueToScript(full.slice(0, transparentEnd), script), 41668668);
  for (let cut = 2; cut < transparentEnd; cut += 2) {
    assert.equal(wm.coinbaseValueToScript(full.slice(0, cut), script), null, `cut at ${cut / 2} bytes`);
  }
});

test("miner reward is null for a coinbase version it cannot parse", async () => {
  const tpl = fx.template({ coinbase: fx.coinbaseTx({ version: 4, outputs: fx.NU7_OUTPUTS }) });
  const job = await makeWM(tpl).generateJob(true);
  assert.equal(job.minerRewardZat, null);
});

test("generateJob builds from a supplied template without fetching one", async () => {
  const rpc = { getBlockTemplate: async () => { throw new Error("must not fetch"); } };
  const wm = new WorkManager(rpc, fx.POOL_ADDRESS, quiet, { verifier: { enabled: true, verify: () => false } });
  const tpl = fx.template();
  const job = await wm.generateJob(true, tpl);
  assert.equal(job.height, tpl.height);
  assert.equal(job.prevhash, tpl.previousblockhash);
});

test("an accepted share carries its job's miner reward", async () => {
  const wm = makeWM(fx.template(), { enabled: true, verify: () => true });
  const job = await wm.generateJob(true);
  const res = await wm.validateShare({
    jobId: job.jobId,
    nTime: job.ntime,
    nonce: "00".repeat(32),
    solution: "fd4005" + "00".repeat(1344),
    client: {},
  });
  assert.equal(res.valid, true);
  assert.equal(res.minerRewardZat, 41670668);
});
