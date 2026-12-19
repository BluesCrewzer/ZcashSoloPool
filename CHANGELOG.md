# Changelog

## 0.3.1
- Fix: add `WorkManager.getCurrentJob()` so the height poller doesn’t throw.

## 0.3.2
- Fix: handle mining.configure for Innosilicon firmware.
- Fix: send mining.notify immediately after authorize to prevent auth timeout.

## 0.3.3
- Fix: advertise mining.set_target in subscribe response (InnoMiner auth stability).
- Add pool.useSetTarget (default true) and pool.logOutbound (debug).

## 0.3.4
- Fix: send miner-facing notify fields in BE (prevhash/merkleroot/ntime) while keeping LE internals for hashing.
- Compat: try both BE and LE nTime layouts when validating shares.

## 0.3.5
- Fix: syntax error in WorkManager validateShare loop (nTime candidates).

## 0.3.6
- Add pool.notifyFormat preset: 'inno' (default) or 'zcash' for mining.notify param ordering.

## 0.3.7
- Add pool.notifyPreset: 'headerle' (default) vs 'display' to match picky miner notify endian expectations.

## 0.3.8
- Add pool.extranonce2Size (default 8) for ASIC subscribe compatibility.
- Add pool.notifyReservedMode (default 'empty') to avoid firmware disconnects on reserved field.

## 0.3.9
- Add pool.notifyVersionEndian (default 'be') to satisfy firmware that rejects LE version in notify.

## 0.4.0
- Implement ZIP 301 (Zcash Stratum spec) protocolMode for mining.subscribe + mining.notify encoding.
- Add pool.shareValidationMode: local vs node (proposal-based) for debugging/Option-A-style validation.

## 0.5.0

### Bug fixes (miner disconnect resolution)

- Fix: ZIP 301 `mining.subscribe` response now includes `extranonce2_size` as the third element (`[sessionId, extranonce1, extranonce2Size]`). Previously only `[sessionId, extranonce1]` was sent, causing miners to fail protocol negotiation and disconnect.
- Fix: `extranonce2Size` default changed from 8 to 0 for Equihash miners. Equihash ASICs generate their own full nonce, so `extranonce2_size` should be 0. The config value `0` was previously ignored due to a `> 0` check instead of `>= 0`.
- Fix: `mining.authorize` no longer calls `updateJob(true)`, which was broadcasting a clean job to ALL connected miners every time any single miner reconnected. This caused cascading disruption. The stratum server already sends `lastJob` directly to the newly authorized client.

### Network stability

- Add TCP keepalive on stratum sockets (`setKeepAlive(true, 15000)`) to keep NAT state tables alive on firewalls (especially OPNsense).
- Add `socket.setNoDelay(true)` to reduce latency on stratum messages.
- Add 10-minute socket read timeout to detect and clean up dead connections.
- Add `pool.jobRefresh` periodic notify rebroadcast to improve ASIC session stability during long no-block gaps.
- Add richer disconnect logging in Stratum (`reason`, `worker`, `uptime`, `endpoint`) for easier troubleshooting.

### Stratum server hardening

- Add `pool.connectionAcl` support: allow/deny CIDR filtering plus temporary bans for malformed traffic.
- Add per-client buffer size cap (16 KB). Clients sending data without newlines are disconnected and banned to prevent memory exhaustion.
- Add per-IP connection limit (8). Prevents a single IP from consuming all connection slots.
- Add 30-second pre-auth timeout. Unauthenticated clients that don't complete `mining.authorize` within 30s are disconnected.
- Add pre-auth message rate limit (10 messages). Clients sending excessive messages before authenticating are disconnected and banned.
- Bad JSON tracking now applies to both authenticated and unauthenticated clients. Authorized clients are disconnected (but not IP-banned) after `maxBadJsonBeforeClose` malformed messages.
- Worker names are sanitized: control characters stripped, length capped at 128 characters. Applies to both `mining.authorize` and `mining.submit`.
- Method names in "Unsupported method" error responses are sanitized (control chars stripped, truncated to 64 chars) to prevent log injection.
- `cleanupAddressBans()` runs on a periodic 60-second interval instead of per-connection.
- Safe error handling on `socket.write()` failures.

### API hardening

- Internal error responses no longer expose `e.message` details to clients. Error details are logged server-side only.

## 0.6.0 (2026-11-08)

### NU7
- NU7 block spacing: effort, luck and time-to-block use 25 s from the node-reported NU7 activation height (75 s before). `pool.blockIntervalSeconds` is now an optional override.
- Block reward display reads what the job's v5/v6 coinbase pays the pool address (about 0.4167 ZEC after NU7) instead of a fixed "1.25 ZEC"; `pool.blockReward` is the fallback.
- API `/stats` and `/network` report `blockIntervalSeconds`; `/network` reports `nu7ActivationHeight`. The dashboard uses the API value.

### Bug fixes
- Fix: the height poll compared `getblockcount` (tip) with the template height (tip + 1), so it never matched and broadcast a clean job every 2 s, rejecting shares and blocks on jobs older than ~2 s as "Job Expired".
- New blocks are taken from the `getblocktemplate` long poll, with a `getbestblockhash` poll every 2 s as the fallback. A tip-triggered update whose template still builds on the current job's parent is dropped, so miners get one clean job per new tip.
- A found block now refreshes work only if the tip moved.
- Fix: hashrate was ~262x low with the example config. One unit of share difficulty is 2^256 / `shareTarget` solutions (262,144 for the default target), not the hand-set `solutionRateScale` (1000). Miner/pool hashrate, effort and time-to-block now use the target-derived value; `pool.solutionRateScale` is ignored with a startup warning.
- Fix: hashrate read low for several minutes after every (re)connect, because the window estimate divided by the full window and the EWMA started from a seed. Both are now normalised by the time the connection has actually been mining (30 s floor), so a steady miner reads its true rate from the first minute; long-connected miners are unchanged.
- Fix: shares were rejected as "Low Diff" when they arrived more than 30 s after a VarDiff raise on a job sent before it. A miner keeps working its job until a clean job arrives, which is once per tip now. Each miner's jobs now record the target they were sent with. A share is judged at the easier of that target and the current one, and credited at the matching difficulty. This replaces the 30 s grace window.
- Fix: share difficulty (best share per miner, all-time best, `Share Accepted ... diff=`) was measured against `shareTarget` (0x00003fff...), so it read 32x lower than miners and network difficulty. Zcash difficulty 1 is the powLimit (mainnet 0x0007ffff...). Share difficulty is now powLimit / hash, which compares directly with network difficulty. A persisted all-time best share is re-scored from its hash on startup. VarDiff/assigned difficulty and its config keys are unchanged.
- Native addon: `binding.gyp` no longer forces `-std=c++17` (Node 24's V8 headers need C++20).

### Other
- Unit tests (`npm test`, node:test).
- `node_modules/`, native build output, `pool-state.json` and the unused `zcash/` source tree are no longer tracked; `.gitignore` added.

## Unreleased

- Rejected shares are logged at info level with the reason, worker and job id (`Share Rejected: <reason> worker=<name> job=<id>`); before, the reason was only logged at debug level.
- Log lines no longer carry raw miner-supplied text. The authorize line, the `[Stratum][Audit]` line (`pool.submitAudit`) and the debug submit lines strip control characters from the user/worker name, job id, nTime and nonce, and cap the job id at 64 characters. Before, a newline in any of these split the log line, so a miner could write a fake log line.
- NU8: the block reward display reads V7 (ZIP 248) coinbases. Under NU8, zebrad 8.0.0 templates carry a V7 coinbase, which the v5/v6-only parser rejected, so the dashboard and API showed `blockReward` as `--` (or `pool.blockReward`) and a found block recorded that fallback. Display only: blocks always used Zebra's coinbase verbatim, and the header's merkle root and block commitments match the node's `defaultroots` on NU8 templates.
- Dashboard: an auto-refresh control in the Pool Overview header (Off / 5 s / 10 s / 30 s / 60 s, default 10 s, remembered per browser), a "next in N s" countdown and a Refresh button. The default interval drops from 30 s to 10 s. Refreshes no longer overlap when the API is slow, and an older response can no longer overwrite a newer one. Refresh still pauses while the tab is hidden.
