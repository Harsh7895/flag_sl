import { useEffect, useMemo, useState } from 'react';
import { getTraderId, loadVariant, trackOrder, isLive, FLAG } from './experiment.js';

const CONTRACT = { symbol: 'NIFTY 24500 CE', expiry: 'Weekly expiry', ltp: 182.4, lotSize: 75 };
const DEFAULT_SL_PCT = 0.3; // option premiums are volatile; 30% below entry

const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

const VARIANT_LABEL = {
  control: 'A · Control',
  loss_preview: 'B · Loss preview',
  default_sl: 'C · Default stop-loss',
};

export default function App() {
  const [traderId, setTraderId] = useState(() => getTraderId());
  const [state, setState] = useState({ loading: true });
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    setState({ loading: true });
    loadVariant(traderId)
      .then((r) => setState({ loading: false, ...r }))
      .catch((e) => setState({ loading: false, variant: 'control', source: 'error', error: String(e) }));
  }, [traderId]);

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <span className="logo">◆</span> StopLoss Nudge
        </div>
        <div className="meta">
          <span className={'pill ' + (isLive ? 'live' : 'offline')}>
            {isLive ? 'Flagsmith live' : 'Offline demo (no key)'}
          </span>
          <span className="pill">{traderId}</span>
          {!state.loading && <span className="pill variant">{VARIANT_LABEL[state.variant]}</span>}
          <button className="ghost" onClick={() => { getTraderId(true); setTraderId(getTraderId()); setOrders([]); }}>
            New trader
          </button>
        </div>
      </header>

      <main className="grid">
        <section className="card">
          {state.loading ? (
            <p className="muted">Loading order ticket…</p>
          ) : (
            <OrderTicket
              key={traderId}
              variant={state.variant}
              onPlace={async (o) => {
                setOrders((prev) => [o, ...prev]);
                await trackOrder({ hasStopLoss: o.sl != null, notional: o.cost });
              }}
            />
          )}
          {state.error && <p className="error">Flagsmith error: {state.error}</p>}
        </section>

        <aside className="side">
          <div className="card">
            <h3>Order book</h3>
            {orders.length === 0 ? (
              <p className="muted">No orders yet.</p>
            ) : (
              <ul className="orders">
                {orders.map((o) => (
                  <li key={o.id}>
                    <span>BUY {o.lots} lot · {inr(o.cost)}</span>
                    <span className={o.sl != null ? 'tag ok' : 'tag warn'}>
                      {o.sl != null ? `SL ₹${o.sl}` : 'No SL'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card small">
            <h3>About this experiment</h3>
            <p>
              SEBI found that about <b>93% of individual F&amp;O traders lost money</b> in FY22–FY24.
              This ticket is an A/B test run with the Flagsmith flag <code>{FLAG}</code>:
            </p>
            <ul>
              <li><b>A</b>: standard ticket, stop-loss optional</li>
              <li><b>B</b>: shows the loss in rupees before you buy</li>
              <li><b>C</b>: stop-loss pre-filled, opt out to remove</li>
            </ul>
            <p className="muted">
              Primary metric <code>order_placed_with_sl</code>, guardrail <code>order_placed</code>.
            </p>
          </div>
        </aside>
      </main>
    </div>
  );
}

function OrderTicket({ variant, onPlace }) {
  const [lots, setLots] = useState(1);
  const defaultSl = +(CONTRACT.ltp * (1 - DEFAULT_SL_PCT)).toFixed(1);
  const [slOn, setSlOn] = useState(variant === 'default_sl');
  const [sl, setSl] = useState(variant === 'default_sl' ? defaultSl : '');
  const [placed, setPlaced] = useState(null);

  const qty = lots * CONTRACT.lotSize;
  const cost = qty * CONTRACT.ltp;
  const slNum = slOn && sl !== '' ? Number(sl) : null;
  const slValid = slNum == null || (slNum > 0 && slNum < CONTRACT.ltp);
  const lossAtSl = slNum != null && slValid ? (CONTRACT.ltp - slNum) * qty : null;

  const risk = useMemo(() => {
    if (lossAtSl != null) return { level: 'ok', text: `Max planned loss ${inr(lossAtSl)}` };
    return { level: 'warn', text: `Up to ${inr(cost)} at risk (no exit set)` };
  }, [lossAtSl, cost]);

  const submit = (e) => {
    e.preventDefault();
    if (!slValid) return;
    const o = { id: Date.now(), lots, cost, sl: slNum };
    setPlaced(o);
    onPlace(o);
  };

  const addSl = () => { setSlOn(true); setSl(defaultSl); };

  return (
    <form onSubmit={submit} className="ticket">
      <div className="contract">
        <div>
          <div className="sym">{CONTRACT.symbol}</div>
          <div className="muted">{CONTRACT.expiry} · Lot size {CONTRACT.lotSize}</div>
        </div>
        <div className="ltp">
          ₹{CONTRACT.ltp.toFixed(2)}
          <span className="chg">+4.2%</span>
        </div>
      </div>

      <div className="row">
        <label>
          Lots
          <input type="number" min="1" max="20" value={lots}
            onChange={(e) => setLots(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
        </label>
        <label>
          Price (limit)
          <input value={CONTRACT.ltp.toFixed(2)} readOnly />
        </label>
      </div>

      {/* Stop-loss field: optional in A/B, pre-filled in C */}
      <div className="sl-box">
        <label className="check">
          <input type="checkbox" checked={slOn} onChange={(e) => setSlOn(e.target.checked)} />
          Stop-loss {variant === 'default_sl' ? '(recommended, on by default)' : '(optional)'}
        </label>
        {slOn && (
          <label>
            Exit if premium falls to
            <input type="number" step="0.1" value={sl} onChange={(e) => setSl(e.target.value)} />
          </label>
        )}
        {!slValid && <p className="error">Stop-loss must be between ₹0 and ₹{CONTRACT.ltp}.</p>}
        {variant === 'default_sl' && slOn && (
          <button type="button" className="link" onClick={() => setSlOn(false)}>
            Remove stop-loss
          </button>
        )}
      </div>

      {/* Variant B: show the downside in rupees before the trader commits */}
      {variant === 'loss_preview' && (
        <div className={'preview ' + risk.level}>
          {lossAtSl != null ? (
            <>
              <b>If the trade goes wrong, you lose {inr(lossAtSl)}</b>
              <span>Your stop-loss caps the loss at ₹{slNum} premium.</span>
            </>
          ) : (
            <>
              <b>Without a stop-loss you could lose the full {inr(cost)}</b>
              <span>Weekly options often fall 50–100% by expiry.</span>
              <button type="button" className="cta-sl" onClick={addSl}>
                Add stop-loss at ₹{defaultSl} (cap loss at {inr((CONTRACT.ltp - defaultSl) * qty)})
              </button>
            </>
          )}
        </div>
      )}

      <div className="summary">
        <span>Qty {qty}</span>
        <span>Required {inr(cost)}</span>
        {variant !== 'control' && <span className={'tag ' + risk.level}>{risk.text}</span>}
      </div>

      <button className="buy" type="submit">Buy {lots} lot{lots > 1 ? 's' : ''}</button>

      {placed && (
        <p className="toast">
          Order placed {placed.sl != null ? `with stop-loss at ₹${placed.sl}` : 'without a stop-loss'}.
        </p>
      )}
    </form>
  );
}
