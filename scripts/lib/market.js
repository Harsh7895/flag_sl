// Market data from Yahoo Finance (yahoo-finance2). Shared by the data fetcher and the agent.
import YahooFinance from 'yahoo-finance2';

const yf = typeof YahooFinance === 'function'
  ? new YahooFinance({ suppressNotices: ['yahooSurvey'] })
  : YahooFinance;

export const INSTRUMENTS = [
  { id: 'NIFTY', name: 'NIFTY 50 FUT', yahoo: '^NSEI', lotSize: 75 },
  { id: 'BANKNIFTY', name: 'BANK NIFTY FUT', yahoo: '^NSEBANK', lotSize: 35 },
  { id: 'RELIANCE', name: 'RELIANCE FUT', yahoo: 'RELIANCE.NS', lotSize: 500 },
];

export async function fetchDaily(symbol, days = 730) {
  const period1 = new Date(Date.now() - days * 864e5);
  const r = await yf.chart(symbol, { period1, interval: '1d' });
  return r.quotes
    .filter((q) => q.open != null && q.close != null)
    .map((q) => ({
      time: q.date.toISOString().slice(0, 10),
      open: +q.open.toFixed(2), high: +q.high.toFixed(2),
      low: +q.low.toFixed(2), close: +q.close.toFixed(2),
    }));
}

// Worst peak-to-trough fall within any `window` trading days, as a fraction.
export function worstDrop(candles, window = 5) {
  let worst = 0, at = null;
  for (let i = 0; i < candles.length; i++) {
    for (let j = i + 1; j <= Math.min(i + window, candles.length - 1); j++) {
      const d = (candles[j].low - candles[i].close) / candles[i].close;
      if (d < worst) { worst = d; at = candles[i].time; }
    }
  }
  return { pct: +(worst * 100).toFixed(2), from: at };
}

export function dailyMovePct(candles) {
  const [a, b] = candles.slice(-2);
  return +(((b.close - a.close) / a.close) * 100).toFixed(2);
}

export async function fetchVix() {
  const c = await fetchDaily('^INDIAVIX', 30);
  return { value: c.at(-1).close, date: c.at(-1).time, prev: c.at(-2).close };
}
