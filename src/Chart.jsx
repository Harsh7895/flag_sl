import { useEffect, useRef } from 'react';
import { createChart, CrosshairMode, LineStyle } from 'lightweight-charts';

const C = {
  up: '#22c55e', down: '#ef4444', text: '#8b95a7', grid: 'rgba(139,149,167,0.08)',
  entry: '#60a5fa', sl: '#f87171', exit: '#fbbf24',
};

/**
 * Candlestick chart. `candles` is the visible history; `replay` is the list of
 * candles revealed after entry. Price lines show entry and stop-loss.
 */
export default function Chart({ candles, replay = [], entry, sl, exit, overlay }) {
  const box = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const linesRef = useRef([]);

  useEffect(() => {
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: C.text, fontFamily: 'inherit' },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, rightOffset: 6 },
    });
    const series = chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down,
    });
    chartRef.current = chart;
    seriesRef.current = series;
    return () => chart.remove();
  }, []);

  // Base history
  useEffect(() => {
    seriesRef.current.setData(candles);
    chartRef.current.timeScale().setVisibleLogicalRange({ from: candles.length - 90, to: candles.length + 22 });
  }, [candles]);

  // Replayed candles (appended one by one)
  useEffect(() => {
    if (replay.length) seriesRef.current.update(replay[replay.length - 1]);
    else seriesRef.current.setData(candles);
  }, [replay, candles]);

  // Entry / stop-loss / exit lines and markers
  useEffect(() => {
    const s = seriesRef.current;
    linesRef.current.forEach((l) => s.removePriceLine(l));
    linesRef.current = [];
    const add = (price, color, title, style = LineStyle.Dashed) =>
      linesRef.current.push(s.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, axisLabelVisible: true, title }));
    if (entry) add(entry.price, C.entry, 'ENTRY', LineStyle.Solid);
    if (sl) add(sl, C.sl, 'STOP-LOSS');

    const markers = [];
    if (entry) markers.push({ time: entry.time, position: 'belowBar', color: C.entry, shape: 'arrowUp', text: 'BUY' });
    if (exit) markers.push({
      time: exit.time, position: 'aboveBar', color: exit.reason === 'sl' ? C.sl : C.exit,
      shape: 'arrowDown', text: exit.reason === 'sl' ? 'SL HIT' : 'EXIT',
    });
    s.setMarkers(markers);
  }, [entry, sl, exit]);

  return (
    <div className="chart-wrap">
      <div ref={box} className="chart" />
      {overlay && <div className="chart-overlay">{overlay}</div>}
    </div>
  );
}
