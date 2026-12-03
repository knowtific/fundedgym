/**
 * Built-in account types for Topstep, Lucid Trading and Tradeify, read from each firm's own
 * help centre on 2026-12-02 (sources in each type's `verified` text). Apex lives in prop.ts.
 *
 * Firms change rules often and sell with coupons: the app shows `verified` next to every type,
 * and users duplicate a type to adjust it.
 */
import type { PhaseRules, PropPreset, ScalingTier } from './prop.js';

/** Phase rules with the common defaults (consistency "at or below", as these three firms word it). */
const phase = (p: Partial<PhaseRules> & Pick<PhaseRules, 'maxDrawdown' | 'drawdown'>): PhaseRules => ({
  trailStopsAt: null,
  dailyLossLimit: null,
  dllMode: 'none',
  consistencyPct: null,
  maxContracts: null,
  scaling: null,
  consistencyInclusive: true,
  ...p,
});

const tiers = (rows: Array<[number, number, number | null]>): ScalingTier[] => rows.map(([minProfit, maxContracts, dailyLossLimit]) => ({ minProfit, maxContracts, dailyLossLimit }));

const base = {
  evalFeeMonthly: false,
  activationFee: 0,
  minDays: 0,
  evalExpiryDays: null,
  passCheck: 'instant' as const,
  activationWindowDays: null,
  inactivity: null,
  flatBy: null,
  maxFunded: null,
  commissionPerSide: 2,
};

// ---- Topstep ---------------------------------------------------------------------------------

const TOPSTEP_VERIFIED =
  'help.topstep.com (Trading Combine Parameters, Express Funded Account Parameters, Payout Policy, Daily Loss Limit, What is the Maximum Loss Limit?) and topstep.com/express-funded-account-rules, read 2026-12-02. Standard payout path; the XFA scaling plan is an image on their site and is not modelled.';

const TOPSTEP_SIZES = [
  { k: '50K', size: 50_000, target: 3000, dd: 2000, dll: 1000, contracts: 5, std: 49, naf: 95, cap: 2000, id: 'topstep50' },
  { k: '100K', size: 100_000, target: 6000, dd: 3000, dll: 2000, contracts: 10, std: 99, naf: 149, cap: 3000, id: 'topstep-100k' },
  { k: '150K', size: 150_000, target: 9000, dd: 4500, dll: 3000, contracts: 15, std: 199, naf: 229, cap: 5000, id: 'topstep-150k' },
];

export const TOPSTEP_PRESETS: PropPreset[] = TOPSTEP_SIZES.flatMap((s) =>
  (['std', 'naf'] as const).map((path): PropPreset => {
    const rules = (funded: boolean) =>
      phase({
        maxDrawdown: s.dd,
        drawdown: 'eod',
        trailStopsAt: 0,
        dailyLossLimit: s.dll,
        dllMode: 'lockout-cut',
        consistencyPct: funded ? null : 0.55,
        maxContracts: s.contracts,
      });
    return {
      ...base,
      id: path === 'std' ? s.id : `${s.id}-naf`,
      firm: 'Topstep',
      name: `Topstep ${s.k} (Combine → Express Funded)${path === 'naf' ? ', No Activation Fee' : ''}`,
      accountSize: s.size,
      evalFee: path === 'std' ? s.std : s.naf,
      evalFeeMonthly: true,
      activationFee: path === 'std' ? 149 : 0,
      target: s.target,
      minDays: 2,
      passCheck: 'close',
      eval: rules(false),
      funded: rules(true),
      payout: {
        qualifyingDays: 5,
        minDayProfit: 150,
        minAmount: 125,
        caps: [s.cap],
        split: 0.9,
        safetyNet: 0,
        maxPayouts: null,
        maxPctOfProfit: 0.5,
        payoutLocksFloor: true,
        minCycleProfit: [0, 0.01],
      },
      flatBy: '16:10',
      verified: TOPSTEP_VERIFIED,
      notes:
        'Maximum Loss Limit trails the end-of-day balance, enforced in real time, locks at the start; every payout sets it to the start. The $1,000-per-50K daily loss limit is optional at purchase (on here): it flattens and pauses until 5 PM CT. Consistency: best day at or below 55% of the profit target, otherwise the target rises. Payouts: 5 winning days of $150+, up to 50% of the balance, capped by size; later payouts need a profit since the last one. Positions are closed at 3:10 PM CT (16:10 New York). The doubled payout caps for traders who add the DLL (a promotion) and the Consistency payout path are not modelled.',
    };
  }),
);

// ---- Lucid Trading ----------------------------------------------------------------------------

const LUCID_VERIFIED =
  'support.lucidtrading.com, every LucidFlex / LucidPro / LucidDaily / LucidDirect rules article, read 2026-12-02. Prices are NOT on their help centre: these are third-party list prices (proptradingvibes.com, Feb 2026; LucidDirect 25K pipback.com; LucidDaily and LucidDirect 50K from a 2026-08 pricing card). Check yours.';

const LUCID_SIZES = [
  { k: '25K', size: 25_000, target: 1250, dd: 1000, contracts: 2, dayMin: 100, flexCap: 1000, proGoal: 250, proCaps: [1000, 1500], proDll: 600, flexTiers: [[0, 1], [1000, 2]] as Array<[number, number]>, price: { flex: 75, pro: 94.5, daily: null, direct: 197 } },
  { k: '50K', size: 50_000, target: 3000, dd: 2000, contracts: 4, dayMin: 150, flexCap: 2000, proGoal: 500, proCaps: [2000, 2500], proDll: 1200, flexTiers: [[0, 2], [1000, 3], [2000, 4]] as Array<[number, number]>, price: { flex: 130, pro: 129.5, daily: 185, direct: 520 } },
  { k: '100K', size: 100_000, target: 6000, dd: 3000, contracts: 6, dayMin: 200, flexCap: 2500, proGoal: 750, proCaps: [2500, 3000], proDll: 1800, flexTiers: [[0, 3], [1000, 4], [2000, 5], [3000, 6]] as Array<[number, number]>, price: { flex: 230, pro: 199.5, daily: null, direct: null } },
  { k: '150K', size: 150_000, target: 9000, dd: 4500, contracts: 10, dayMin: 250, flexCap: 3000, proGoal: 1000, proCaps: [3000, 3500], proDll: 2700, flexTiers: [[0, 4], [1000, 5], [2000, 6], [3000, 8], [4500, 10]] as Array<[number, number]>, price: { flex: 345, pro: 259, daily: null, direct: null } },
];

/** LucidDirect is funded from day one, with its own (larger) drawdowns and goals. */
const LUCID_DIRECT = {
  '25K': { dd: 1000, dll: null, goals: [1500, 1250], caps: [1000] },
  '50K': { dd: 2000, dll: 1200, goals: [3000, 2500], caps: [2000, 2000, 2000, 2500] },
  '100K': { dd: 3500, dll: 2100, goals: [6000, 3500], caps: [2500, 2500, 2500, 3000] },
  '150K': { dd: 5000, dll: 3000, goals: [9000, 4500], caps: [3000, 3000, 3000, 3500] },
} as const;

const lucidCommon = { ...base, firm: 'Lucid', verified: LUCID_VERIFIED };

export const LUCID_PRESETS: PropPreset[] = LUCID_SIZES.flatMap((s): PropPreset[] => {
  const evalRules = (p: Partial<PhaseRules> = {}) => phase({ maxDrawdown: s.dd, drawdown: 'eod', maxContracts: s.contracts, ...p });
  const fundedRules = (p: Partial<PhaseRules> = {}) => phase({ maxDrawdown: s.dd, drawdown: 'eod', trailStopsAt: 100, maxContracts: s.contracts, ...p });
  const out: PropPreset[] = [
    {
      ...lucidCommon,
      id: `lucid-flex-${s.k.toLowerCase()}`,
      name: `Lucid ${s.k} LucidFlex`,
      accountSize: s.size,
      evalFee: s.price.flex,
      target: s.target,
      eval: evalRules({ consistencyPct: 0.4 }),
      funded: fundedRules({ scaling: tiers(s.flexTiers.map(([p, c]) => [p, c, null])) }),
      payout: { qualifyingDays: 5, minDayProfit: s.dayMin, minAmount: 500, caps: [s.flexCap], split: 0.9, safetyNet: 0, maxPayouts: 5, maxPctOfProfit: 0.5, payoutLocksFloor: true, minCycleProfit: [0.01] },
      notes: `Evaluation: 40% consistency ("40% or less"), no daily loss limit (it is an option at checkout). Funded: drawdown trails the end-of-day balance and locks at +$100; a payout locks it at once. Contracts scale with profit. Payouts: 5 days of $${s.dayMin}+, a net profit in the cycle, 50% of profit up to $${s.flexCap.toLocaleString('en-US')}; after the 5th payout the account moves to live (closed here).`,
    },
    {
      ...lucidCommon,
      id: `lucid-pro-${s.k.toLowerCase()}`,
      name: `Lucid ${s.k} LucidPro`,
      accountSize: s.size,
      evalFee: s.price.pro,
      target: s.target,
      eval: evalRules(s.k === '25K' ? {} : { dailyLossLimit: s.proDll, dllMode: 'lockout-cut' }),
      funded: fundedRules({ dailyLossLimit: s.proDll, dllMode: 'lockout-cut', consistencyPct: 0.4, dllScalePct: 0.6, dllScaleAfter: s.dd + 100 }),
      payout: { qualifyingDays: 0, minDayProfit: 0, minAmount: 500, caps: s.proCaps, split: 0.9, safetyNet: s.dd + 100, maxPayouts: null, minCycleProfit: [s.proGoal] },
      notes: `Pass in one day (no consistency in the evaluation). Funded: end-of-day drawdown locking at +$100; daily loss limit $${s.proDll.toLocaleString('en-US')} until the account closes above its trail balance, then 60% of the best end-of-day profit (LucidScale), soft breach. Payouts: $${s.proGoal} profit goal per cycle, 40% consistency, the $${(s.dd + 100).toLocaleString('en-US')} buffer stays, caps $${s.proCaps[0].toLocaleString('en-US')} then $${s.proCaps[1].toLocaleString('en-US')}. Lucid does not say whether the daily loss limit closes open trades: modelled as closing them.`,
    },
  ];
  if (s.price.daily !== null)
    out.push({
      ...lucidCommon,
      id: `lucid-daily-${s.k.toLowerCase()}`,
      name: `Lucid ${s.k} LucidDaily`,
      accountSize: s.size,
      evalFee: s.price.daily,
      target: s.target,
      eval: evalRules({ drawdown: 'intraday', consistencyPct: 0.4, dailyLossLimit: s.proDll, dllMode: 'lockout-cut' }),
      funded: fundedRules({ drawdown: 'intraday', dailyLossLimit: s.proDll, dllMode: 'lockout-cut' }),
      payout: { qualifyingDays: 0, minDayProfit: 0, minAmount: 500, caps: [], split: 0.9, safetyNet: s.dd + 100, maxPayouts: null, minCycleProfit: [0.01] },
      notes: 'Defaults of the configurable plan: intraday drawdown, daily loss limit on, 40% evaluation consistency (30% and 50% are add-ons). Funded: no consistency; payouts any day of everything above the buffer (no cap) once there is a profit since the last payout. Not modelled: the automatic move to live after a very large day.',
    });
  if (s.price.direct !== null) {
    const d = LUCID_DIRECT[s.k as keyof typeof LUCID_DIRECT];
    out.push({
      ...lucidCommon,
      id: `lucid-direct-${s.k.toLowerCase()}`,
      name: `Lucid ${s.k} LucidDirect (straight to funded)`,
      accountSize: s.size,
      evalFee: s.price.direct,
      target: 0,
      noEval: true,
      eval: fundedRules({ maxDrawdown: d.dd }),
      funded: fundedRules({
        maxDrawdown: d.dd,
        dailyLossLimit: d.dll,
        dllMode: d.dll === null ? 'none' : 'lockout-cut',
        consistencyPct: 0.2,
        dllScalePct: d.dll === null ? null : 0.6,
        dllScaleAfter: d.dll === null ? null : d.dd + 100,
      }),
      payout: { qualifyingDays: 0, minDayProfit: 0, minAmount: 500, caps: [...d.caps], split: 0.9, safetyNet: 0, maxPayouts: 5, minCycleProfit: [...d.goals] },
      notes: `No evaluation: funded from day one. 20% consistency per payout cycle; profit goal $${d.goals[0].toLocaleString('en-US')} for the first payout, then $${d.goals[1].toLocaleString('en-US')}; LucidScale daily loss limit as LucidPro. Five payouts, then live (closed here).`,
    });
  }
  return out;
});

// ---- Tradeify ----------------------------------------------------------------------------------

const TRADEIFY_VERIFIED =
  'help.tradeify.co (Growth Evaluation Accounts, Growth Funded Account Payout Policy, Select Evaluation Accounts, Select Flex and Select Daily Payout Policies, Lightning Funded Accounts and payout policy, Daily Loss Limit, Trailing Max Drawdowns, Consistency Rule, Tradeify Pricing Reference), read 2026-12-02. Prices are list prices; Tradeify runs frequent coupons. Parameters for accounts bought after 2026-09-01.';

const TRADEIFY_SIZES = [
  {
    k: '25K', size: 25_000, target: 1500, contracts: 1, scaledMax: 2, dayMin: 100, dd: 1000,
    growth: { price: 99, dll: 600, dll6: 1000, minBalance: 1500, min: 250, caps: [1000] },
    select: { price: 109, dd: 1000, flexCap: 1250, daily: { dd: 1000, dll: 500, buffer: 1100, cap: 600 }, scaling: [[0, 1], [1500, 2]] as Array<[number, number]> },
    lightning: { price: 345, dd: 1000, dll: null as number | null, dll6: null as number | null, goals: [1500, 1000], caps: [1000], contracts: 1 },
  },
  {
    k: '50K', size: 50_000, target: 3000, contracts: 4, scaledMax: 4, dayMin: 150, dd: 2000,
    growth: { price: 145, dll: 1250, dll6: 2000, minBalance: 3000, min: 500, caps: [1500, 2000, 2500, 3000] },
    select: { price: 174, dd: 2000, flexCap: 2500, daily: { dd: 2000, dll: 1000, buffer: 2100, cap: 1250 }, scaling: [[0, 2], [1500, 3], [2000, 4]] as Array<[number, number]> },
    lightning: { price: 492, dd: 2000, dll: 1250, dll6: 2000, goals: [3000, 2000], caps: [2000, 2000, 2000, 2500], contracts: 4 },
  },
  {
    k: '100K', size: 100_000, target: 6000, contracts: 8, scaledMax: 8, dayMin: 200, dd: 3500,
    growth: { price: 255, dll: 2500, dll6: 3500, minBalance: 4500, min: 1000, caps: [2000, 2500, 3000, 4000] },
    select: { price: 265, dd: 3000, flexCap: 3500, daily: { dd: 2500, dll: 1250, buffer: 2600, cap: 1750 }, scaling: [[0, 3], [1500, 4], [2000, 5], [3000, 8]] as Array<[number, number]> },
    lightning: { price: 660, dd: 3500, dll: 2250, dll6: 3500, goals: [6000, 3500], caps: [2500, 2500, 2500, 3000], contracts: 8 },
  },
  {
    k: '150K', size: 150_000, target: 9000, contracts: 12, scaledMax: 12, dayMin: 250, dd: 5000,
    growth: { price: 369, dll: 3750, dll6: 5000, minBalance: 6500, min: 1500, caps: [2500, 3000, 4000, 5000] },
    select: { price: 369, dd: 4500, flexCap: 4500, daily: { dd: 3500, dll: 1750, buffer: 3600, cap: 2500 }, scaling: [[0, 3], [1500, 4], [2000, 5], [3000, 8], [4500, 12]] as Array<[number, number]> },
    lightning: { price: 796, dd: 5250, dll: 3000, dll6: 5250, goals: [9000, 4500], caps: [3000, 3000, 3000, 3500], contracts: 12 },
  },
];

const tradeifyCommon = { ...base, firm: 'Tradeify', maxFunded: 5, verified: TRADEIFY_VERIFIED };
/** Every Tradeify funded drawdown trails the end-of-day balance and locks at +$100 (or on a payout). */
const tfFunded = (p: Partial<PhaseRules> & Pick<PhaseRules, 'maxDrawdown'>) => phase({ drawdown: 'eod', trailStopsAt: 100, ...p });

export const TRADEIFY_PRESETS: PropPreset[] = TRADEIFY_SIZES.flatMap((s): PropPreset[] => {
  const sixPct = s.size * 0.06;
  const selectEval = phase({ maxDrawdown: s.select.dd, drawdown: 'eod', consistencyPct: 0.4, maxContracts: s.contracts });
  const selectTiers = (dll: number | null) => tiers(s.select.scaling.map(([p, c]) => [p, c, dll]));
  return [
    {
      ...tradeifyCommon,
      id: `tradeify-growth-${s.k.toLowerCase()}`,
      name: `Tradeify ${s.k} Growth`,
      accountSize: s.size,
      evalFee: s.growth.price,
      target: s.target,
      minDays: 1,
      eval: phase({ maxDrawdown: s.dd, drawdown: 'eod', dailyLossLimit: s.growth.dll, dllMode: 'lockout-cut', maxContracts: s.contracts }),
      funded: tfFunded({
        maxDrawdown: s.dd,
        dailyLossLimit: s.growth.dll,
        dllMode: 'lockout-cut',
        consistencyPct: 0.35,
        maxContracts: s.contracts,
        scaling: tiers([
          [0, s.contracts, s.growth.dll],
          [sixPct, s.contracts, s.growth.dll6],
        ]),
      }),
      payout: { qualifyingDays: 5, minDayProfit: s.dayMin, minAmount: s.growth.min, caps: s.growth.caps, split: 0.9, safetyNet: 100, maxPayouts: null, minBalance: s.growth.minBalance, payoutLocksFloor: true },
      notes: `Pass in one day: no consistency in the evaluation, a soft daily loss limit. Funded: 35% consistency, 5 days of $${s.dayMin}+, balance at least $${(s.size + s.growth.minBalance).toLocaleString('en-US')} to request; the daily loss limit rises to $${s.growth.dll6.toLocaleString('en-US')} from the session after 6% profit. The payout keeps the balance above the locked floor (+$100).`,
    },
    {
      ...tradeifyCommon,
      id: `tradeify-select-flex-${s.k.toLowerCase()}`,
      name: `Tradeify ${s.k} Select → Flex payouts`,
      accountSize: s.size,
      evalFee: s.select.price,
      target: s.target,
      minDays: 3,
      eval: selectEval,
      funded: tfFunded({ maxDrawdown: s.select.dd, maxContracts: s.scaledMax, scaling: selectTiers(null) }),
      payout: { qualifyingDays: 5, minDayProfit: s.dayMin, minAmount: 250, caps: [s.select.flexCap], split: 0.9, safetyNet: 0, maxPayouts: null, maxPctOfProfit: 0.5, payoutLocksFloor: true, minCycleProfit: [0, 0.01] },
      notes: `Evaluation: 40% consistency (at or below), at least 3 days, no daily loss limit. Funded (Flex): no daily loss limit, no consistency; every 5 winning days of $${s.dayMin}+, up to 50% of total profit, capped at $${s.select.flexCap.toLocaleString('en-US')}; contracts scale with profit. Minimum payout for Flex is not stated: $250 assumed.`,
    },
    {
      ...tradeifyCommon,
      id: `tradeify-select-daily-${s.k.toLowerCase()}`,
      name: `Tradeify ${s.k} Select → Daily payouts`,
      accountSize: s.size,
      evalFee: s.select.price,
      target: s.target,
      minDays: 3,
      eval: selectEval,
      funded: tfFunded({ maxDrawdown: s.select.daily.dd, dailyLossLimit: s.select.daily.dll, dllMode: 'lockout-cut', maxContracts: s.scaledMax, scaling: selectTiers(s.select.daily.dll) }),
      payout: { qualifyingDays: 0, minDayProfit: 0, minAmount: 250, caps: [s.select.daily.cap], split: 0.9, safetyNet: s.select.daily.buffer, maxPayouts: null, maxCycleMultiple: 2, payoutLocksFloor: true, minCycleProfit: [0, 0.01] },
      notes: `Funded (Daily): $${s.select.daily.dll.toLocaleString('en-US')} daily loss limit, a $${s.select.daily.buffer.toLocaleString('en-US')} buffer that stays in the account, payouts any day up to $${s.select.daily.cap.toLocaleString('en-US')}; from the 2nd payout at most 2× the profit made since the last one.`,
    },
    {
      ...tradeifyCommon,
      id: `tradeify-lightning-${s.k.toLowerCase()}`,
      name: `Tradeify ${s.k} Lightning (straight to funded)`,
      accountSize: s.size,
      evalFee: s.lightning.price,
      target: 0,
      noEval: true,
      eval: tfFunded({ maxDrawdown: s.lightning.dd }),
      funded: tfFunded({
        maxDrawdown: s.lightning.dd,
        dailyLossLimit: s.lightning.dll,
        dllMode: s.lightning.dll === null ? 'none' : 'lockout-cut',
        consistencyPct: 0.3,
        consistencyByPayout: [0.2, 0.25, 0.3],
        maxContracts: s.lightning.contracts,
        scaling:
          s.lightning.dll === null
            ? null
            : tiers([
                [0, s.lightning.contracts, s.lightning.dll],
                [sixPct, s.lightning.contracts, s.lightning.dll6],
              ]),
      }),
      payout: { qualifyingDays: 0, minDayProfit: 0, minAmount: 1000, caps: s.lightning.caps, split: 0.9, safetyNet: 0, maxPayouts: null, payoutLocksFloor: true, minCycleProfit: s.lightning.goals },
      notes: `No evaluation. Consistency 20% for the 1st payout, 25% for the 2nd, 30% after; profit goal $${s.lightning.goals[0].toLocaleString('en-US')}, then $${s.lightning.goals[1].toLocaleString('en-US')} per payout; minimum payout $1,000.${s.k === '100K' ? ' 100K: the $3,500 drawdown and $2,250 limit of purchases from 2026-11-23; its 6%-profit limit is assumed to rise to the drawdown, as on the other sizes.' : ''}`,
    },
  ];
});
