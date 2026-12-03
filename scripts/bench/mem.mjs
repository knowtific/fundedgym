// Memory of a realistic replay working set vs loading everything.
const mb = () => process.memoryUsage().arrayBuffers / 1048576;
function load(bars, indicators, timeframes) {
  const keep = [];
  for (const tfDiv of timeframes) {               // 1m, 5m, 15m, 1h ...
    const n = Math.ceil(bars / tfDiv);
    for (let f = 0; f < 6; f++) keep.push(new Float64Array(n));          // time,o,h,l,c,v
    for (let k = 0; k < indicators; k++) keep.push(new Float64Array(n)); // one line per indicator
  }
  return keep;
}
const base = mb();
const MONTH = 30000;
const a = load(3 * MONTH, 10, [1, 5, 15, 60]);
console.log(`3 months loaded, 10 indicators on 4 timeframes: ${(mb() - base).toFixed(1)} MB`);
const b = load(12 * MONTH, 10, [1, 5, 15, 60]);
console.log(`+12 months loaded, same:                       ${(mb() - base).toFixed(1)} MB total`);
const c = load(3_600_000, 10, [1, 5, 15, 60]);
console.log(`+ALL 10 years loaded at once (worst case):     ${(mb() - base).toFixed(1)} MB total`);
