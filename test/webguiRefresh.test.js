"use strict";

// Runs webgui/app.js in a vm with a stub DOM, fake clock/timers and fake localStorage, and checks the
// dashboard auto-refresh control: default interval, countdown, saved choice, Off, hidden-tab pause, no overlap.
const test = require("node:test");
const vm = require("vm"), fs = require("fs"), path = require("path"), assert = require("node:assert/strict");
const src = fs.readFileSync(path.join(__dirname, "..", "webgui", "app.js"), "utf8").replace(/\nstartDashboard\(\);\s*$/, "\n");
function makeEnv({ saved = undefined, configMs = 10000, fetchDelay = 0 } = {}) {
  let now = 1_000_000, timers = [], tid = 0;
  const els = {}, listeners = {}, store = {};
  if (saved !== undefined) store["zcashSoloPool.refreshMs"] = String(saved);
  const el = (sel) => els[sel] || (els[sel] = {
    textContent: "", disabled: false, value: "", classList: { add() {}, remove() {}, toggle() {} },
    options: sel === "#refresh-interval" ? ["0", "5000", "10000", "30000", "60000"].map((v) => ({ value: v })) : [],
    add(o) { this.options.push(o); }, _l: {}, addEventListener(t, f) { this._l[t] = f; }, dispatch(t) { return this._l[t] && this._l[t](); },
  });
  const document = { hidden: false, querySelector: el, querySelectorAll: () => [], addEventListener: (t, f) => { listeners[t] = f; } };
  const window = {
    DASHBOARD_CONFIG: { refreshMs: configMs }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    setInterval: (f, ms) => { timers.push({ id: ++tid, f, ms, next: now + ms }); return tid; },
    clearInterval: (id) => { timers = timers.filter((t) => t.id !== id); },
  };
  const ctx = { window, document, console, Date: class extends Date { static now() { return now; } }, Option: function (t, v) { this.text = t; this.value = v; },
    DASHBOARD_CONFIG_READY: Promise.resolve(), localStorage: window.localStorage, setTimeout, Promise, Math, Number, String, JSON, Object, Array };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const calls = { fetch: 0, render: 0, rendered: [] };
  vm.runInContext("fetchDashboardData = async () => { __calls.fetch++; const n = __calls.fetch; if (__delay) await new Promise(r => setTimeout(r, __delay)); return { n }; }; render = (d) => { __calls.render++; __calls.rendered.push(d.n); };", Object.assign(ctx, { __calls: calls, __delay: fetchDelay }));
  const advance = async (ms) => { const end = now + ms; for (;;) { timers.sort((a, b) => a.next - b.next); const t = timers[0]; if (!t || t.next > end) break; now = t.next; t.next += t.ms; t.f(); await new Promise((r) => setImmediate(r)); } now = end; await new Promise((r) => setImmediate(r)); };
  return { ctx, els, el, document, store, calls, advance, listeners, timers: () => timers, flush: () => new Promise((r) => setImmediate(r)) };
}
test("dashboard auto-refresh control", async () => {
  // 1. default (nothing saved): 10 s from config, select shows 10000, countdown ticks, refresh every 10 s
  let e = makeEnv(); await e.ctx.startDashboard(); await e.flush();
  assert.equal(e.el("#refresh-interval").value, "10000");
  assert.equal(e.calls.render, 1, "initial render");
  assert.match(e.el("#refresh-countdown").textContent, /next in 10 s/);
  await e.advance(3000); assert.match(e.el("#refresh-countdown").textContent, /next in 7 s/);
  await e.advance(7000); assert.equal(e.calls.render, 2, "refreshed at 10 s");
  await e.advance(20000); assert.equal(e.calls.render, 4, "every 10 s");
  // 2. change to 5 s: saved, applied
  e.el("#refresh-interval").value = "5000"; e.el("#refresh-interval").dispatch("change");
  assert.equal(e.store["zcashSoloPool.refreshMs"], "5000");
  await e.advance(10000); assert.equal(e.calls.render, 6, "every 5 s after change");
  // 3. Off: no more refreshes, countdown says off, no timers left
  e.el("#refresh-interval").value = "0"; e.el("#refresh-interval").dispatch("change");
  await e.advance(60000); assert.equal(e.calls.render, 6, "no refresh when off");
  assert.match(e.el("#refresh-countdown").textContent, /auto-refresh off/); assert.equal(e.timers().length, 0);
  // 4. manual refresh still works when off
  await e.el("#refresh-now").dispatch("click"); assert.equal(e.calls.render, 7);
  // 5. saved choice survives a reload and wins over config
  e = makeEnv({ saved: 30000, configMs: 10000 }); await e.ctx.startDashboard(); await e.flush();
  assert.equal(e.el("#refresh-interval").value, "30000"); await e.advance(29000); assert.equal(e.calls.render, 1); await e.advance(1000); assert.equal(e.calls.render, 2);
  // 6. junk saved value falls back to config; odd config value gets its own option
  e = makeEnv({ saved: "abc", configMs: 15000 }); await e.ctx.startDashboard(); await e.flush();
  assert.equal(e.el("#refresh-interval").value, "15000"); assert.ok(e.el("#refresh-interval").options.some((o) => o.value === "15000"));
  // 7. hidden tab pauses (no timers), visible resumes with an immediate refresh
  e = makeEnv(); await e.ctx.startDashboard(); await e.flush();
  e.document.hidden = true; e.listeners.visibilitychange(); assert.equal(e.timers().length, 0); assert.match(e.el("#refresh-countdown").textContent, /paused/);
  await e.advance(60000); assert.equal(e.calls.render, 1);
  e.document.hidden = false; e.listeners.visibilitychange(); await e.flush(); assert.equal(e.calls.render, 2); assert.equal(e.timers().length, 2);
  // 8. slow API: overlapping refreshes are skipped, not stacked
  e = makeEnv({ fetchDelay: 30 }); const p = e.ctx.refresh(); e.ctx.refresh(); e.ctx.refresh(); await p;
  assert.equal(e.calls.fetch, 1, "only one fetch in flight"); assert.equal(e.el("#refresh-now").disabled, false);
});
