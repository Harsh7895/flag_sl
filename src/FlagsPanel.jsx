import InfoTip from './InfoTip.jsx';

const show = (v) => (v === true ? 'on' : v === false ? 'off' : String(v));

/** Live view of every Flagsmith flag this trader receives. */
export default function FlagsPanel({ flags, experience }) {
  const rows = [
    ['order_ticket', flags.variant, true],
    ['high_volatility_mode', flags.vol?.on ? 'ON' : 'off', !flags.vol?.on],
    ['max_lots_per_order', flags.maxLots + (experience === 'new' ? '  (new_traders segment)' : ''), true],
    ['enabled_instruments', (flags.instruments || []).join(', '), true],
    ['risk_disclosure', flags.disclosure ? 'on' : 'off', true],
    ['trade_replay', show(flags.replay), flags.replay],
  ];
  return (
    <div className="card">
      <h3>Live Flagsmith flags</h3>
      <ul className="flags">
        {rows.map(([name, value, ok]) => (
          <li key={name}>
            <span className="fname"><InfoTip flag={name} align="right" /> <code>{name}</code></span>
            <span className={'fval ' + (ok ? '' : 'hot')}>{value}</span>
          </li>
        ))}
      </ul>
      <p className="muted small-t">Values update automatically every 10 seconds. Hover over ⓘ to see what each flag does.</p>
    </div>
  );
}
