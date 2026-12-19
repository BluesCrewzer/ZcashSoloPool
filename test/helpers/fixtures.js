"use strict";

// Synthetic Zebra getblocktemplate fixtures. The coinbase layout copies a live
// Zebra 7.0.0 post-NU7 coinbase (v6, 2026-11-08); the payout key is a dummy.
const bs58checkRaw = require("bs58check");
const bs58check = bs58checkRaw.default || bs58checkRaw;

const POOL_HASH160 = "11".repeat(20);
const POOL_ADDRESS = bs58check.encode(Buffer.from("1cb8" + POOL_HASH160, "hex"));
const OTHER_HASH160 = "22".repeat(20);

const p2pkh = (h160) => `76a914${h160}88ac`;
const p2sh = (h160) => `a914${h160}87`;

function compactSize(n) {
  if (n < 0xfd) return n.toString(16).padStart(2, "0");
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return `fd${b.toString("hex")}`;
}

function u64le(n) {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(n));
  return b.toString("hex");
}

const HEADERS = {
  6: "06000080" + "98b684d8" + "d90a1977" + "00000000" + "43343600",
  5: "05000080" + "0a27a726" + "5510e7c8" + "00000000" + "43343600",
  4: "04000080" + "85202f89",
};

// outputs: [{ value, script }]
function coinbaseTx({ version = 6, outputs }) {
  const vin = "01" + "00".repeat(32) + "ffffffff" + "09" + "0343343604f09fa693" + "ffffffff";
  const vout = compactSize(outputs.length) +
    outputs.map((o) => u64le(o.value) + compactSize(o.script.length / 2) + o.script).join("");
  return HEADERS[version] + vin + vout + "00000000";
}

// V7 (ZIP 248) coinbase, laid out like a live zebrad 8.0.0 mainnet NU8 coinbase
// (height 3,693,541, 2026-12-19): 16-byte header, value deltas (transparent,
// coinbase, burn), then the transparent effecting bundle (no legacy inputs, the
// outputs, no PQ inputs/outputs) and the coinbase bundle, then an empty auth map.
const V7_HEADER = "07000080" + "20a38787" + "9230e142" + "e55b3800";
const V7_COINBASE_BUNDLE = "e55b380085ba1a030000000002000f5e5f0000000000010a943f000000000004f09fa69300";

function v7CoinbaseTx({ outputs, inputs = 0 }) {
  const vout = compactSize(outputs.length) +
    outputs.map((o) => u64le(o.value) + compactSize(o.script.length / 2) + o.script).join("");
  const transparent = compactSize(inputs) + vout + "00" + "00";
  const total = outputs.reduce((s, o) => s + o.value, 0);
  const deltas = "03" + "0000" + u64le(-total) + "0100" + u64le(total - 5000) + "0500" + u64le(5000);
  const bundles = "02" +
    "0000" + compactSize(transparent.length / 2) + transparent +
    "0100" + compactSize(V7_COINBASE_BUNDLE.length / 2) + V7_COINBASE_BUNDLE;
  return V7_HEADER + deltas + bundles + "00";
}

// Miner output 41,670,668 zat (NU7 subsidy share + fee share) plus the lockbox P2SH output.
const NU7_OUTPUTS = [
  { value: 41670668, script: p2pkh(POOL_HASH160) },
  { value: 4166666, script: p2sh(OTHER_HASH160) },
];

function template({ prev = "00000000006d0000000000000000000000000000000000000000000000000001", coinbase } = {}) {
  return {
    version: 4,
    previousblockhash: prev,
    blockcommitmentshash: "bc".repeat(32),
    bits: "1c013fbe",
    target: "000000000013fbe0000000000000000000000000000000000000000000000000",
    curtime: 1794159182,
    height: 3552315,
    longpollid: "lp-1",
    coinbasetxn: { data: coinbase || coinbaseTx({ outputs: NU7_OUTPUTS }), hash: "33".repeat(32) },
    transactions: [],
  };
}

module.exports = { POOL_ADDRESS, POOL_HASH160, OTHER_HASH160, p2pkh, p2sh, coinbaseTx, v7CoinbaseTx, V7_COINBASE_BUNDLE, NU7_OUTPUTS, template };
