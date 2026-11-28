import { useEffect, useMemo, useRef, useState } from 'react';
import market from './data/market.json';
import Chart from './Chart.jsx';
import InfoTip from './InfoTip.jsx';
import FlagsPanel from './FlagsPanel.jsx';
import {
  getTraderId, getExperience, setExperience, loadFlags, onFlagsChange, trackOrder, isLive, FLAG, VOL_FLAG,
} from './experiment.js';

const DEFAULT_SL_PCT = 0.02; // stop-loss 2% below entry
const REPLAY_DAYS = 20;
const HISTORY = 160;

const inr = (n) => (n < 0 ? '−' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
const px = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const VARIANT_LABEL = { control: 'A · Control', loss_preview: 'B · Loss preview', default_sl: 'C · Default stop-loss' };

// Pick a historical "today" with enough future candles to replay the trade.
function pickScenario(len) {
  const min = HISTORY, max = len - REPLAY_DAYS - 1;
  return min + Math.floor(Math.random() * (max - min));
}

export default function App() {
  const [traderId, setTraderId] = useState(() => getTraderId());
  const [flags, setFlags] = useState({ loading: true });
  const [insIdx, setInsIdx] = useState(0);
  const [startIdx, setStartIdx] = useState(() => pickScenario(market.instruments[0].candles.length));
  const [orders, setOrders] = useState([]);
  const [trade, setTrade] = useState(null); // { entry, sl, qty, lots, revealed, exit }

  const ins = market.instruments[insIdx];
  const history = useMemo(() => ins.candles.slice(startIdx - HISTORY, startIdx + 1), [ins, startIdx]);
  const last = history[history.length - 1];

  const [experience, setExp] = useState(getExperience);

  useEffect(() => {
    setFlags({ loading: true });
    loadFlags(traderId, getExperience())
      .then((r) => setFlags({ loading: false, ...r }))
      .catch((e) => setFlags({ loading: false, variant: 'control', vol: { on: false }, maxLots: 10,
        instruments: market.instruments.map((m) => m.id), replay: true, error: String(e) }));
  }, [traderId]);

  // Live updates pushed by Flagsmith (e.g. the agent switching high_volatility_mode).
  useEffect(() => onFlagsChange((snap) => setFlags((f) => ({ ...f, ...snap }))), []);

  const changeExperience = async (e) => {
    setExp(e);
    const snap = await setExperience(e);
    setFlags((f) => ({ ...f, ...snap }));
  };

  // If the current instrument gets disabled by the enabled_instruments flag, move to one that is allowed.
  const allowed = (id) => !flags.instruments || flags.instruments.includes(id);
  useEffect(() => {
    if (!flags.loading && !allowed(ins.id)) {
      const i = market.instruments.findIndex((m) => allowed(m.id));
      if (i >= 0) switchIns(i);
    }
  }, [flags.instruments]);

  const resetTrade = () => setTrade(null);
  const newScenario = (i = insIdx) => { resetTrade(); setStartIdx(pickScenario(market.instruments[i].candles.length)); };
  const switchIns = (i) => { setInsIdx(i); newScenario(i); };
  const newTrader = () => { getTraderId(true); setTraderId(getTraderId()); setOrders([]); newScenario(); };

  // Replay the real candles that followed the entry, exiting at the stop-loss if hit.
  const timer = useRef(null);
  useEffect(() => () => clearInterval(timer.current), []);
  const place = async ({ lots, sl }) => {
    const qty = lots * ins.lotSize;
    const entry = { price: last.close, time: last.time };
    const future = ins.candles.slice(startIdx + 1, startIdx + 1 + REPLAY_DAYS);
    const order = { id: Date.now(), ins: ins.id, lots, qty, entry, sl, notional: qty * entry.price };
    setOrders((p) => [order, ...p]);
    setTrade({ ...order, revealed: [], exit: null, worst: entry.price });
    trackOrder({ hasStopLoss: sl != null, notional: order.notional });

    clearInterval(timer.current);
    if (!flags.replay) { setTrade(null); return; } // trade_replay flag is off
    let i = 0, worst = entry.price;
    timer.current = setInterval(() => {
      const c = future[i++];
      worst = Math.min(worst, c.low);
      const hitSl = sl != null && c.low <= sl;
      const done = hitSl || i >= future.length;
      const exit = done ? { time: c.time, price: hitSl ? Math.min(sl, c.open) : c.close, reason: hitSl ? 'sl' : 'time' } : null;
      setTrade((t) => t && t.id === order.id ? { ...t, revealed: future.slice(0, i), exit, worst } : t);
      if (done) clearInterval(timer.current);
    }, 140);
  };

  const pnl = trade?.exit ? (trade.exit.price - trade.entry.price) * trade.qty : null;
  const worstNoSl = trade ? (trade.worst - trade.entry.price) * trade.qty : null;

  const overlay = !flags.loading && (
    <>
      <span className="flag-chip">
        <b>⚑ {FLAG}</b> = <code>{flags.variant}</code>
        <em>{flags.source === 'experiment' ? 'experiment' : flags.source}</em>
        <InfoTip flag={FLAG} />
      </span>
      <span className={'flag-chip ' + (flags.vol?.on ? 'danger' : '')}>
        <b>⚑ {VOL_FLAG}</b> = <code>{flags.vol?.on ? 'ON' : 'off'}</code>
        <InfoTip flag={VOL_FLAG} />
      </span>
      <span className="flag-chip">
        <b>⚑ trade_replay</b> = <code>{flags.replay ? 'on' : 'off'}</code>
        <InfoTip flag="trade_replay" />
      </span>
    </>
  );

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <span className="logo">◆</span> StopLoss Nudge
          <span className="sub">Flagsmith experiment for safer F&amp;O trading</span>
        </div>
        <div className="meta">
          <span className={'pill ' + (isLive ? 'live' : 'offline')}>{isLive ? '● Flagsmith live' : 'Offline demo'}</span>
          <div className="exp-toggle" title="Sets the Flagsmith trait experience (segment new_traders)">
            <button className={experience === 'new' ? 'on' : ''} onClick={() => changeExperience('new')}>New to F&amp;O</button>
            <button className={experience === 'pro' ? 'on' : ''} onClick={() => changeExperience('pro')}>Experienced</button>
          </div>
          <span className="pill mono">{traderId}</span>
          {!flags.loading && <span className="pill variant">{VARIANT_LABEL[flags.variant]}</span>}
          <button className="ghost" onClick={newTrader}>New trader ↻</button>
        </div>
      </header>

      {flags.vol?.on && (
        <div className="vol-banner">
          <b>High volatility mode</b>
          <span>
            {flags.vol.vix ? `India VIX ${flags.vol.vix}` : 'Elevated volatility'}
            {flags.vol.reason ? ` · ${flags.vol.reason}` : ''} · Stop-loss is required on every order.
          </span>
          {flags.vol.set_by && <em>set by {flags.vol.set_by}{flags.vol.approved_by ? `, approved by ${flags.vol.approved_by}` : ''}</em>}
        </div>
      )}

      <main className="grid">
        <section className="card chart-card">
          <div className="chart-head">
            <div className="tabs">
              {market.instruments.map((m, i) => (
                <button key={m.id} className={i === insIdx ? 'tab on' : 'tab'} disabled={!allowed(m.id)}
                  title={allowed(m.id) ? '' : 'Trading halted by the enabled_instruments flag'} onClick={() => switchIns(i)}>{m.id}</button>
              ))}
              <InfoTip flag="enabled_instruments" />
            </div>
            <div className="quote">
              <span className="sym">{ins.name}</span>
              <span className="ltp">{px(last.close)}</span>
              <span className={last.close >= history.at(-2).close ? 'chg up' : 'chg down'}>
                {(((last.close - history.at(-2).close) / history.at(-2).close) * 100).toFixed(2)}%
              </span>
              <span className="muted small-t">as of {last.time}</span>
            </div>
            <button className="ghost" onClick={() => newScenario()}>Another day ↻</button>
          </div>

          <Chart
            candles={history}
            replay={trade?.revealed || []}
            entry={trade?.entry}
            sl={trade ? trade.sl : null}
            exit={trade?.exit}
            overlay={overlay}
          />

          <div className="replay">
            {!trade && <span className="muted">{flags.replay
              ? `Place an order to replay the next ${REPLAY_DAYS} real trading days from Yahoo Finance data.`
              : 'Trade replay is switched off by the trade_replay flag.'}</span>}
            {trade && !trade.exit && <span className="muted">Replaying day {trade.revealed.length} of {REPLAY_DAYS}…</span>}
            {trade?.exit && (
              <>
                <div className={'outcome ' + (pnl >= 0 ? 'good' : 'bad')}>
                  <span className="lbl">{trade.exit.reason === 'sl' ? 'Stop-loss hit on ' + trade.exit.time : 'Closed after ' + REPLAY_DAYS + ' days'}</span>
                  <span className="big">{inr(pnl)}</span>
                </div>
                <div className="outcome neutral">
                  <span className="lbl">Worst point during the trade</span>
                  <span className="big">{inr(worstNoSl)}</span>
                </div>
                <div className="verdict">
                  {trade.sl != null
                    ? trade.exit.reason === 'sl'
                      ? `The stop-loss capped this loss at ${inr(pnl)}. Without it, the position fell as far as ${inr(worstNoSl)}.`
                      : `The stop-loss was not needed this time, but it limited the risk to ${inr((trade.sl - trade.entry.price) * trade.qty)} the whole way.`
                    : `No stop-loss: the position was exposed to ${inr(worstNoSl)} at its worst, with no exit planned.`}
                </div>
              </>
            )}
          </div>
        </section>

        <aside className="side">
          <div className="card">
            {flags.loading ? (
              <p className="muted">Loading order ticket…</p>
            ) : (
              <OrderTicket
                key={traderId + ins.id + startIdx}
                variant={flags.variant}
                volMode={flags.vol?.on}
                maxLots={flags.maxLots || 10}
                newTrader={experience === 'new'}
                disclosure={flags.disclosure}
                ins={ins}
                price={last.close}
                busy={trade && !trade.exit}
                onPlace={place}
              />
            )}
            {flags.error && <p className="error">Flagsmith error: {flags.error}</p>}
          </div>

          {!flags.loading && <FlagsPanel flags={flags} experience={experience} />}

          <div className="card">
            <h3>Order book</h3>
            {orders.length === 0 ? <p className="muted">No orders yet.</p> : (
              <ul className="orders">
                {orders.slice(0, 6).map((o) => (
                  <li key={o.id}>
                    <span>BUY {o.lots}× {o.ins} @ {px(o.entry.price)}</span>
                    <span className={o.sl != null ? 'tag ok' : 'tag warn'}>{o.sl != null ? `SL ${px(o.sl)}` : 'No SL'}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </main>

      <section className="card about">
        <div>
          <h3>Why this experiment</h3>
          <p>
            SEBI found that about <b>93% of individual F&amp;O traders lost money</b> in FY22–FY24, roughly
            ₹1.8 lakh crore in total. Many leveraged orders go in with no stop-loss, because order screens
            show the price, not the possible loss.
          </p>
        </div>
        <div>
          <h3>Variants behind <code>{FLAG}</code></h3>
          <ul>
            <li><b>A · control</b>: standard ticket, stop-loss optional</li>
            <li><b>B · loss_preview</b>: the worst real 5-day fall, in rupees, before you buy</li>
            <li><b>C · default_sl</b>: stop-loss pre-filled 2% below entry</li>
          </ul>
        </div>
        <div>
          <h3>Measured in Flagsmith</h3>
          <p>
            Primary <code>order_placed_with_sl</code> (should increase). Guardrail <code>order_placed</code> (should
            not decrease). Prices: {market.source}, fetched {market.fetchedAt.slice(0, 10)}.
          </p>
        </div>
      </section>
    </div>
  );
}

function OrderTicket({ variant, volMode, maxLots, newTrader, disclosure, ins, price, busy, onPlace }) {
  const [lots, setLotsRaw] = useState(1);
  const setLots = (n) => setLotsRaw(Math.max(1, Math.min(maxLots, n)));
  useEffect(() => { if (lots > maxLots) setLotsRaw(maxLots); }, [maxLots]);
  const defaultSl = +(price * (1 - DEFAULT_SL_PCT)).toFixed(2);
  const [slOn, setSlOn] = useState(variant === 'default_sl' || volMode);
  const [sl, setSl] = useState(variant === 'default_sl' || volMode ? defaultSl : '');

  const qty = lots * ins.lotSize;
  const notional = qty * price;
  const slNum = slOn && sl !== '' ? Number(sl) : null;
  const slValid = slNum == null || (slNum > 0 && slNum < price);
  const lossAtSl = slNum != null && slValid ? (price - slNum) * qty : null;
  const worstLoss = (ins.worst5d.pct / 100) * notional; // negative
  const blocked = volMode && slNum == null;

  const submit = (e) => {
    e.preventDefault();
    if (!slValid || blocked || busy) return;
    onPlace({ lots, sl: slNum });
  };
  const addSl = () => { setSlOn(true); setSl(defaultSl); };

  return (
    <form onSubmit={submit} className="ticket">
      <div className="ticket-head">
        <span className="side-tag">BUY</span>
        <span className="sym">{ins.name}</span>
        <span className="muted">Lot {ins.lotSize}</span>
      </div>

      <div className="row">
        <label>
          <span className="lbl-row">Lots <InfoTip flag="max_lots_per_order" /> <span className="hint">max {maxLots}{newTrader ? ' (new trader)' : ''}</span></span>
          <input type="number" min="1" max={maxLots} value={lots}
            onChange={(e) => setLots(Number(e.target.value) || 1)} />
        </label>
        <label>Price (limit)
          <input value={px(price)} readOnly />
        </label>
      </div>

      <div className="sl-box">
        <label className="check">
          <input type="checkbox" checked={slOn} disabled={volMode} onChange={(e) => setSlOn(e.target.checked)} />
          Stop-loss {volMode ? '(required: high volatility)' : variant === 'default_sl' ? '(recommended, on by default)' : '(optional)'}
        </label>
        {slOn && (
          <label>Exit if price falls to
            <input type="number" step="0.05" value={sl} onChange={(e) => setSl(e.target.value)} />
          </label>
        )}
        {!slValid && <p className="error">Stop-loss must be below the entry price.</p>}
        {variant === 'default_sl' && slOn && !volMode && (
          <button type="button" className="link" onClick={() => setSlOn(false)}>Remove stop-loss</button>
        )}
      </div>

      {variant === 'loss_preview' && (
        <div className={'preview ' + (lossAtSl != null ? 'ok' : 'warn')}>
          {lossAtSl != null ? (
            <>
              <b>If the trade goes wrong, you lose {inr(lossAtSl)}</b>
              <span>Your stop-loss caps the loss. Without it, {ins.id}'s worst 5-day fall in 2 years ({ins.worst5d.pct}%) would cost {inr(worstLoss)}.</span>
            </>
          ) : (
            <>
              <b>{ins.id} fell {Math.abs(ins.worst5d.pct)}% in 5 days (from {ins.worst5d.from})</b>
              <span>The same move on this position: <b>{inr(worstLoss)}</b>, with no exit planned.</span>
              <button type="button" className="cta-sl" onClick={addSl}>
                Add stop-loss at {px(defaultSl)} · cap loss at {inr((price - defaultSl) * qty)}
              </button>
            </>
          )}
        </div>
      )}

      <div className="summary">
        <span>Qty <b>{qty}</b></span>
        <span>Notional <b>{inr(notional)}</b></span>
        {variant !== 'control' && (
          <span className={'tag ' + (lossAtSl != null ? 'ok' : 'warn')}>
            {lossAtSl != null ? `Max loss ${inr(lossAtSl)}` : 'Loss not capped'}
          </span>
        )}
      </div>

      <button className="buy" type="submit" disabled={busy || blocked}>
        {busy ? 'Replaying…' : blocked ? 'Add a stop-loss to trade' : `Buy ${lots} lot${lots > 1 ? 's' : ''}`}
      </button>

      {disclosure && (
        <p className="disclosure"><InfoTip flag="risk_disclosure" /> {disclosure}</p>
      )}
    </form>
  );
}
