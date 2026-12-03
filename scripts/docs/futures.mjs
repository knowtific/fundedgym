/**
 * docs/reference/futures.md, generated from the engine's symbol presets.
 *
 *   npm run build -w @fundedgym/engine && node scripts/docs/futures.mjs docs/reference/futures.md
 */
import fs from 'node:fs';
import { PRESETS, SYMBOL_GROUPS, pricePrecision } from '../../packages/engine/dist/index.js';

const money = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 4 })}`;
const lines = [
  '# Supported futures',
  '',
  'Generated from `packages/engine/src/symbols.ts` by `scripts/docs/futures.mjs`. Every one of these can be',
  "downloaded in the app's **Data** window with your own Databento key (as the continuous front-month",
  'contract, e.g. `CL.v.0`), or imported from CSV with `--symbol` and no other settings.',
  '',
  'Point value is dollars per 1.00 of the quoted price; one tick is worth tick × point value. Times are',
  'New York. **Micros count as 1/10 of a contract** against prop-firm contract limits (10 micros = 1).',
  'Grains and livestock are quoted in cents; Treasuries in decimal points (not 32nds).',
  '',
];
for (const group of SYMBOL_GROUPS) {
  const list = Object.values(PRESETS).filter((p) => p.group === group);
  lines.push(`## ${group}`, '', `Trading day starts ${list[0].tradingDayStart} · sessions: ${list[0].sessions.map((s) => s.label).join(', ')}`, '');
  lines.push('| Symbol | Contract | Tick | Point value | Tick value | Counts as |', '| --- | --- | --- | --- | --- | --- |');
  for (const p of list) {
    const tick = p.tickSize.toFixed(pricePrecision(p.tickSize));
    lines.push(`| \`${p.symbol}\` | ${p.name.replace(/ futures$/, '')} | ${tick} | ${money(p.pointValue)} | ${money(p.tickSize * p.pointValue)} | ${p.contractWeight ? '1/10' : '1'} |`);
  }
  lines.push('');
}
lines.push(
  'Prop firms decide which of these you may trade, and some limit micros or energy and metals',
  'separately. Check the firm\'s own rules.',
  '',
);
const out = process.argv[2];
if (out) fs.writeFileSync(out, lines.join('\n'));
else process.stdout.write(lines.join('\n'));
