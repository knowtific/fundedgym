// 10 years of 1-minute bars ~ 3.6M. Synthetic random walk (compute cost is what matters).
const N = 3_600_000, BPD = 1380;
let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const o = new Float64Array(N), h = new Float64Array(N), l = new Float64Array(N), c = new Float64Array(N), v = new Float64Array(N);
let p = 15000;
for (let i = 0; i < N; i++) { o[i] = p; p += (rnd() - 0.5) * 10; const hi = Math.max(o[i], p) + rnd() * 3, lo = Math.min(o[i], p) - rnd() * 3; h[i] = hi; l[i] = lo; c[i] = p; v[i] = 100 + rnd() * 1000; }
function ema(x, n) { const out = new Float64Array(x.length), k = 2 / (n + 1); let e = x[0]; for (let i = 0; i < x.length; i++) { e = x[i] * k + e * (1 - k); out[i] = e; } return out; }
function atr(n) { const out = new Float64Array(N); let a = h[0] - l[0]; for (let i = 1; i < N; i++) { const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])); a = (a * (n - 1) + tr) / n; out[i] = a; } return out; }
function rsi(n) { const out = new Float64Array(N); let g = 0, ls = 0; for (let i = 1; i < N; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; ls = (ls * (n - 1) + Math.max(-d, 0)) / n; out[i] = ls === 0 ? 100 : 100 - 100 / (1 + g / ls); } return out; }
function vwap() { const out = new Float64Array(N); let pv = 0, vv = 0; for (let i = 0; i < N; i++) { if (i % BPD === 0) { pv = 0; vv = 0; } const tp = (h[i] + l[i] + c[i]) / 3; pv += tp * v[i]; vv += v[i]; out[i] = pv / vv; } return out; }
function agg5() { const M = Math.floor(N / 5), O = new Float64Array(M), H = new Float64Array(M), L = new Float64Array(M), C = new Float64Array(M); for (let j = 0; j < M; j++) { const s = j * 5; O[j] = o[s]; let hh = -Infinity, ll = Infinity; for (let k = s; k < s + 5; k++) { if (h[k] > hh) hh = h[k]; if (l[k] < ll) ll = l[k]; } H[j] = hh; L[j] = ll; C[j] = c[s + 4]; } return C; }
const t = (name, f) => { f(); const s = performance.now(); f(); console.log(name.padEnd(28), (performance.now() - s).toFixed(1), "ms"); };
console.log(`JS (Node ${process.version}), ${N.toLocaleString()} bars = ~10 years of 1m`);
t("EMA(20)", () => ema(c, 20)); t("ATR(14)", () => atr(14)); t("RSI(14)", () => rsi(14)); t("session VWAP", () => vwap()); t("1m -> 5m aggregation", () => agg5());
// one replay step: update 5 indicators for ONE new bar, repeated 1M times
let e = 0, a = 0, g = 0, ls = 0, pv = 0, vv = 0; const s = performance.now();
for (let i = 1; i < 1_000_000; i++) { e = c[i] * 0.0952 + e * 0.9048; const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])); a = (a * 13 + tr) / 14; const d = c[i] - c[i - 1]; g = (g * 13 + Math.max(d, 0)) / 14; ls = (ls * 13 + Math.max(-d, 0)) / 14; pv += (h[i] + l[i] + c[i]) / 3 * v[i]; vv += v[i]; }
console.log("one replay step (5 indic.)".padEnd(28), ((performance.now() - s) / 1e6 * 1e6).toFixed(3), "µs per bar");
