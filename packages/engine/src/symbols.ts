import { parseHhMm } from './time.js';

/** A session template the trader can jump between, e.g. the RTH open at 09:30. */
export interface SessionTemplate {
  id: string;
  label: string;
  /** Local open time, "HH:MM" in the symbol's timezone. */
  open: string;
}

export interface SymbolSpec {
  symbol: string;
  name: string;
  /** Minimum price increment, e.g. 0.25 for NQ. */
  tickSize: number;
  /** Dollars per 1.00 of price per contract, e.g. 20 for NQ. */
  pointValue: number;
  /** Exchange timezone, IANA name. */
  timezone: string;
  /**
   * Local time at which a new trading day starts. CME equity futures roll at 18:00 New York,
   * so a bar at 18:05 on Monday belongs to Tuesday's trading day (as on TradingView).
   * "00:00" means plain calendar days.
   */
  tradingDayStart: string;
  sessions: SessionTemplate[];
  /** For pickers: Equity index, Energy, Metals… */
  group?: SymbolGroup;
  /** How much one contract counts against a prop firm's contract limit: 0.1 for micros. Default 1. */
  contractWeight?: number;
}

/** Session templates: the reference open of the day session, and the Globex reopen at 18:00. */
const globexWith = (open: string, label: string): SessionTemplate[] => [
  { id: 'rth', label: `${label} ${open}`, open },
  { id: 'globex', label: 'Globex open 18:00', open: '18:00' },
];

export type SymbolGroup = 'Equity index' | 'Energy' | 'Metals' | 'Currencies' | 'Interest rates' | 'Grains' | 'Livestock' | 'Crypto';

type Row = [symbol: string, name: string, tickSize: number, pointValue: number, micro?: boolean];

/**
 * CME Group futures on Globex (CME, CBOT, NYMEX, COMEX), all in Databento's GLBX.MDP3 dataset.
 * Tick sizes and point values are the exchanges' contract specifications: dollars per 1.00 of the
 * quoted price (grains and livestock are quoted in cents, Treasuries in decimal points). Times are
 * New York. Micros count as 1/10 of a contract against prop-firm contract limits.
 */
const GROUPS: Array<{ group: SymbolGroup; tradingDayStart: string; sessions: SessionTemplate[]; rows: Row[] }> = [
  {
    group: 'Equity index',
    tradingDayStart: '18:00',
    sessions: globexWith('09:30', 'NY open'),
    rows: [
      ['ES', 'E-mini S&P 500', 0.25, 50],
      ['MES', 'Micro E-mini S&P 500', 0.25, 5, true],
      ['NQ', 'E-mini Nasdaq-100', 0.25, 20],
      ['MNQ', 'Micro E-mini Nasdaq-100', 0.25, 2, true],
      ['YM', 'E-mini Dow ($5)', 1, 5],
      ['MYM', 'Micro E-mini Dow', 1, 0.5, true],
      ['RTY', 'E-mini Russell 2000', 0.1, 50],
      ['M2K', 'Micro E-mini Russell 2000', 0.1, 5, true],
      ['EMD', 'E-mini S&P MidCap 400', 0.1, 100],
      ['NKD', 'Nikkei 225 (dollar)', 5, 5],
    ],
  },
  {
    group: 'Energy',
    tradingDayStart: '18:00',
    sessions: globexWith('09:00', 'NYMEX open'),
    rows: [
      ['CL', 'Crude Oil (WTI)', 0.01, 1000],
      ['MCL', 'Micro WTI Crude Oil', 0.01, 100, true],
      ['QM', 'E-mini Crude Oil', 0.025, 500],
      ['BZ', 'Brent Crude Oil', 0.01, 1000],
      ['NG', 'Henry Hub Natural Gas', 0.001, 10_000],
      ['MNG', 'Micro Henry Hub Natural Gas', 0.001, 1000, true],
      ['QG', 'E-mini Natural Gas', 0.005, 2500],
      ['RB', 'RBOB Gasoline', 0.0001, 42_000],
      ['HO', 'NY Harbor ULSD (heating oil)', 0.0001, 42_000],
    ],
  },
  {
    group: 'Metals',
    tradingDayStart: '18:00',
    sessions: globexWith('08:20', 'COMEX open'),
    rows: [
      ['GC', 'Gold', 0.1, 100],
      ['MGC', 'Micro Gold', 0.1, 10, true],
      ['SI', 'Silver', 0.005, 5000],
      ['SIL', 'Micro Silver', 0.005, 1000, true],
      ['HG', 'Copper', 0.0005, 25_000],
      ['MHG', 'Micro Copper', 0.0005, 2500, true],
      ['PL', 'Platinum', 0.1, 50],
      ['PA', 'Palladium', 0.5, 100],
    ],
  },
  {
    group: 'Currencies',
    tradingDayStart: '18:00',
    sessions: globexWith('08:20', 'FX open'),
    rows: [
      ['6E', 'Euro FX', 0.00005, 125_000],
      ['M6E', 'Micro EUR/USD', 0.0001, 12_500, true],
      ['6B', 'British Pound', 0.0001, 62_500],
      ['M6B', 'Micro GBP/USD', 0.0001, 6250, true],
      ['6J', 'Japanese Yen', 0.0000005, 12_500_000],
      ['6A', 'Australian Dollar', 0.00005, 100_000],
      ['M6A', 'Micro AUD/USD', 0.0001, 10_000, true],
      ['6C', 'Canadian Dollar', 0.00005, 100_000],
      ['6S', 'Swiss Franc', 0.00005, 125_000],
    ],
  },
  {
    group: 'Interest rates',
    tradingDayStart: '18:00',
    sessions: globexWith('08:20', 'Treasury open'),
    rows: [
      ['ZT', '2-Year T-Note', 0.00390625, 2000],
      ['ZF', '5-Year T-Note', 0.0078125, 1000],
      ['ZN', '10-Year T-Note', 0.015625, 1000],
      ['TN', 'Ultra 10-Year T-Note', 0.015625, 1000],
      ['ZB', 'U.S. Treasury Bond', 0.03125, 1000],
      ['UB', 'Ultra U.S. Treasury Bond', 0.03125, 1000],
    ],
  },
  {
    group: 'Grains',
    // The CBOT night session opens at 19:00 Chicago (20:00 New York) and starts the trading day.
    tradingDayStart: '20:00',
    sessions: [
      { id: 'rth', label: 'Day open 09:30', open: '09:30' },
      { id: 'globex', label: 'Night open 20:00', open: '20:00' },
    ],
    rows: [
      ['ZC', 'Corn (cents/bushel)', 0.25, 50],
      ['ZS', 'Soybeans (cents/bushel)', 0.25, 50],
      ['ZW', 'Chicago SRW Wheat (cents/bushel)', 0.25, 50],
      ['KE', 'KC HRW Wheat (cents/bushel)', 0.25, 50],
      ['ZM', 'Soybean Meal', 0.1, 100],
      ['ZL', 'Soybean Oil (cents/pound)', 0.01, 600],
    ],
  },
  {
    group: 'Livestock',
    tradingDayStart: '00:00',
    sessions: [{ id: 'rth', label: 'Open 09:30', open: '09:30' }],
    rows: [
      ['LE', 'Live Cattle (cents/pound)', 0.025, 400],
      ['GF', 'Feeder Cattle (cents/pound)', 0.025, 500],
      ['HE', 'Lean Hogs (cents/pound)', 0.025, 400],
    ],
  },
  {
    group: 'Crypto',
    tradingDayStart: '18:00',
    sessions: globexWith('09:30', 'NY open'),
    rows: [
      ['BTC', 'Bitcoin', 5, 5],
      ['MBT', 'Micro Bitcoin', 5, 0.1, true],
      ['ETH', 'Ether', 0.5, 50],
      ['MET', 'Micro Ether', 0.5, 0.1, true],
    ],
  },
];

export const PRESETS: Record<string, SymbolSpec> = Object.fromEntries(
  GROUPS.flatMap((g) =>
    g.rows.map(([symbol, name, tickSize, pointValue, micro]): [string, SymbolSpec] => [
      symbol,
      {
        symbol,
        name: `${name} futures`,
        tickSize,
        pointValue,
        timezone: 'America/New_York',
        tradingDayStart: g.tradingDayStart,
        sessions: g.sessions,
        group: g.group,
        ...(micro ? { contractWeight: 0.1 } : {}),
      },
    ]),
  ),
);

/** The symbol groups in display order, for pickers. */
export const SYMBOL_GROUPS: SymbolGroup[] = GROUPS.map((g) => g.group);

/** How much one contract counts against a prop firm's contract limit (micros 0.1). */
export function contractWeight(spec: Pick<SymbolSpec, 'symbol' | 'contractWeight'> | null | undefined): number {
  if (!spec) return 1;
  return spec.contractWeight ?? PRESETS[spec.symbol]?.contractWeight ?? 1;
}

/** Synthetic instrument shipped for the demo. Its prices are made up. */
export const DEMO_SPEC: SymbolSpec = {
  ...PRESETS.NQ,
  symbol: 'DEMO',
  name: 'Demo data (synthetic, not real prices)',
};

export function validateSpec(spec: SymbolSpec): SymbolSpec {
  if (!/^[A-Z0-9._-]{1,20}$/i.test(spec.symbol)) throw new Error(`Bad symbol "${spec.symbol}"`);
  if (!(spec.tickSize > 0)) throw new Error('tickSize must be > 0');
  if (!(spec.pointValue > 0)) throw new Error('pointValue must be > 0');
  parseHhMm(spec.tradingDayStart);
  for (const s of spec.sessions) parseHhMm(s.open);
  // Throws RangeError for unknown zones.
  new Intl.DateTimeFormat('en-US', { timeZone: spec.timezone });
  return spec;
}

/** Number of decimals needed to print prices on this tick grid (0.25 -> 2). */
export function pricePrecision(tickSize: number): number {
  // Not String(tickSize): the yen's 0.0000005 prints as "5e-7".
  for (let p = 0; p <= 10; p++) {
    const x = tickSize * 10 ** p;
    if (Math.abs(x - Math.round(x)) < 1e-9 * Math.max(1, x)) return p;
  }
  return 10;
}
