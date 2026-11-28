// Pulls ~2 years of daily OHLC from Yahoo Finance into src/data/market.json for the app.
import { writeFileSync } from 'node:fs';
import { INSTRUMENTS, fetchDaily, worstDrop } from './lib/market.js';

const out = { fetchedAt: new Date().toISOString(), source: 'Yahoo Finance (yahoo-finance2)', instruments: [] };
for (const ins of INSTRUMENTS) {
  const candles = await fetchDaily(ins.yahoo);
  const drop = worstDrop(candles, 5);
  out.instruments.push({ ...ins, candles, worst5d: drop });
  console.log(`${ins.id.padEnd(10)} ${candles.length} candles, worst 5-day fall ${drop.pct}% (from ${drop.from})`);
}
writeFileSync(new URL('../src/data/market.json', import.meta.url), JSON.stringify(out));
console.log('Wrote src/data/market.json');
