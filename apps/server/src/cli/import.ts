/**
 * Import 1-minute OHLCV CSV files.
 *
 *   npm run import -- --symbol NQ path/to/file.csv [more files or folders]
 *
 * Known symbols (NQ, MNQ, ES) use their presets. For anything else pass
 * --tick 0.25 --point-value 20 [--timezone America/New_York] [--day-start 18:00].
 */
import { PRESETS, SymbolSpec } from '@fundedgym/engine';
import { expandInputs, importCsv } from '../importer.js';
import { config } from '../config.js';

function parseArgs(argv: string[]) {
  const opts: Record<string, string> = {};
  const files: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) opts[a.slice(2)] = argv[++i] ?? '';
    else files.push(a);
  }
  return { opts, files };
}

async function main() {
  const { opts, files } = parseArgs(process.argv.slice(2));
  const symbol = (opts.symbol ?? '').toUpperCase();
  if (!symbol || files.length === 0) {
    console.error('Usage: npm run import -- --symbol NQ <file.csv|folder> [...]');
    process.exit(2);
  }
  const preset = PRESETS[symbol];
  let spec: SymbolSpec;
  if (preset) spec = preset;
  else {
    if (!opts.tick || !opts['point-value']) {
      console.error(`Unknown symbol ${symbol}: pass --tick and --point-value.`);
      process.exit(2);
    }
    spec = {
      symbol,
      name: opts.name ?? symbol,
      tickSize: Number(opts.tick),
      pointValue: Number(opts['point-value']),
      timezone: opts.timezone ?? 'America/New_York',
      tradingDayStart: opts['day-start'] ?? '18:00',
      sessions: [
        { id: 'rth', label: 'NY open 09:30', open: '09:30' },
        { id: 'globex', label: 'Globex open 18:00', open: '18:00' },
      ],
    };
  }
  console.log(`Importing into ${config.dataDir}`);
  for (const file of expandInputs(files)) {
    const started = Date.now();
    console.log(`${file}`);
    const r = await importCsv(file, spec);
    console.log(`  done: ${r.rows.toLocaleString()} rows, ${r.months} months, ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
}

main().catch((e) => {
  console.error(`Import failed: ${(e as Error).message}`);
  process.exit(1);
});
