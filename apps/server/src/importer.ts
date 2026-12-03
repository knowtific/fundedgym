/**
 * Streams CSV files into month chunks. Used by the `import` CLI (and later by uploads).
 *
 * Memory stays bounded: bars are grouped by month while one file is read, written out at
 * the end of that file, then released.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { detectLayout, monthKey, parseLine, RawBar, SymbolSpec } from '@fundedgym/engine';
import { writeMonth, writeSpec } from './storage.js';

export interface ImportReport {
  file: string;
  rows: number;
  months: number;
}

export function expandInputs(inputs: string[]): string[] {
  const files: string[] = [];
  for (const p of inputs) {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const f of fs.readdirSync(p).sort()) {
        if (/\.csv$/i.test(f)) files.push(path.join(p, f));
      }
    } else files.push(p);
  }
  return files;
}

export async function importCsv(file: string, spec: SymbolSpec, log = console.log): Promise<ImportReport> {
  writeSpec(spec);
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  const byMonth = new Map<string, RawBar[]>();
  let layout: ReturnType<typeof detectLayout> | null = null;
  let rows = 0;
  let lineNo = 0;
  let symbolSeen: string | null = null;
  for await (const line of rl) {
    lineNo++;
    if (!layout) {
      if (!line.trim()) continue;
      layout = detectLayout(line);
      continue;
    }
    let bar: RawBar | null;
    try {
      bar = parseLine(line, layout);
    } catch (e) {
      throw new Error(`${path.basename(file)} line ${lineNo}: ${(e as Error).message}`);
    }
    if (!bar) continue;
    if (layout.symbol >= 0) {
      // A raw Databento file can hold several contracts. Mixing them corrupts the series.
      const sym = line.split(',')[layout.symbol]?.trim() ?? '';
      if (symbolSeen === null) symbolSeen = sym;
      else if (sym !== symbolSeen) {
        throw new Error(
          `${path.basename(file)} contains more than one instrument (${symbolSeen}, ${sym}). ` +
            `Request a continuous symbol such as NQ.v.0, or split the file per contract.`,
        );
      }
    }
    const m = monthKey(bar.t);
    let list = byMonth.get(m);
    if (!list) byMonth.set(m, (list = []));
    list.push(bar);
    rows++;
  }
  if (!layout) throw new Error(`${path.basename(file)} is empty`);
  for (const [month, bars] of [...byMonth.entries()].sort()) {
    const total = writeMonth(spec, month, bars);
    log(`  ${spec.symbol} ${month}: +${bars.length} bars (${total} stored)`);
  }
  return { file, rows, months: byMonth.size };
}
