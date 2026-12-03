/**
 * docs/reference/account-types.md, generated from the engine's built-in account types.
 *
 *   npm run build -w @fundedgym/engine && node scripts/docs/account-types.mjs docs/reference/account-types.md
 */
import fs from 'node:fs';
import { PROP_PRESETS } from '../../packages/engine/dist/index.js';

const $ = (v) => (v === null || v === undefined ? '—' : `$${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const dd = (r) => `${$(r.maxDrawdown)} ${r.drawdown === 'eod' ? 'EOD' : r.drawdown === 'intraday' ? 'intraday' : 'static'}${r.trailStopsAt != null ? `, locks +${$(r.trailStopsAt)}` : ''}`;
const dll = (r) => {
  if (r.dllMode === 'none' || r.dailyLossLimit == null) return r.scaling?.some((t) => t.dailyLossLimit != null) ? 'by level' : '—';
  const how = { lockout: 'pause', 'lockout-cut': 'close + pause', fail: 'fails' }[r.dllMode];
  const grow = r.dllScalePct != null ? `, grows to ${pct(r.dllScalePct)} of best day-end profit` : '';
  const lvl = r.scaling?.some((t) => t.dailyLossLimit != null && t.dailyLossLimit !== r.dailyLossLimit) ? ', rises by level' : '';
  return `${$(r.dailyLossLimit)} (${how})${grow}${lvl}`;
};
const cons = (r) => {
  const has = r.consistencyPct != null || r.consistencyByPayout?.length;
  if (!has) return '—';
  const v = r.consistencyByPayout?.length ? r.consistencyByPayout.map(pct).join(' → ') : pct(r.consistencyPct);
  return `${v} ${r.consistencyInclusive ? '(≤)' : '(<)'}`;
};
const payout = (p) =>
  [
    p.qualifyingDays ? `${p.qualifyingDays} days ≥ ${$(p.minDayProfit)}` : null,
    p.minCycleProfit?.length ? `goal ${p.minCycleProfit.map($).join(' → ')}` : null,
    p.minBalance != null ? `request from +${$(p.minBalance)}` : null,
    p.safetyNet ? `buffer ${$(p.safetyNet)}` : null,
    p.maxPctOfProfit != null ? `≤ ${pct(p.maxPctOfProfit)} of profit` : null,
    p.maxCycleMultiple != null ? `≤ ${p.maxCycleMultiple}× cycle profit` : null,
    p.caps.length ? `caps ${p.caps.map($).join(' / ')}` : 'no cap',
    `min ${$(p.minAmount)}`,
    p.maxPayouts != null ? `max ${p.maxPayouts}` : null,
  ]
    .filter(Boolean)
    .join('; ');

const lines = [
  '# Built-in account types',
  '',
  'Generated from `packages/engine/src/prop.ts` and `firms.ts` by `scripts/docs/account-types.mjs`. Every type can be',
  'edited in the app ([Account types](../guides/account-types.md)). Each firm section says where and when its rules were read.',
  '',
  'Legend: EOD = trails the end-of-day balance; intraday = trails equity in real time. "(≤)" = a best day exactly at the',
  'consistency limit passes, "(<)" = it must be under. Daily loss limit (DLL) actions: pause (the trade runs), close + pause, fails.',
  '',
];
for (const firm of [...new Set(PROP_PRESETS.map((p) => p.firm))]) {
  const list = PROP_PRESETS.filter((p) => p.firm === firm);
  lines.push(`## ${firm}`, '', `_${list[0].verified}_`, '');
  lines.push('| Type | Price | Activation | Target / min days | Evaluation drawdown · DLL · consistency | Funded drawdown · DLL · consistency | Payouts | Split |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const p of list) {
    const evalCol = p.noEval ? 'no evaluation' : `${dd(p.eval)} · ${dll(p.eval)} · ${cons(p.eval)}`;
    lines.push(
      `| ${p.name} | ${$(p.evalFee)}${p.evalFeeMonthly ? '/30 days' : ''} | ${$(p.activationFee)} | ${p.noEval ? '—' : `${$(p.target)} / ${p.minDays}`} | ${evalCol} | ${dd(p.funded)} · ${dll(p.funded)} · ${cons(p.funded)} | ${payout(p.payout)} | ${pct(p.payout.split)} |`,
    );
  }
  lines.push('');
}
const outFile = process.argv[2];
if (outFile) fs.writeFileSync(outFile, lines.join('\n'));
else process.stdout.write(lines.join('\n'));
