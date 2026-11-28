// Traffic simulator: drives N fake traders through the same flag + events the UI uses.
// Usage: npm run simulate -- 600
import { Flagsmith } from '@flagsmith/nodejs';

const KEY = process.env.FLAGSMITH_ENV_KEY;
if (!KEY) { console.error('Set FLAGSMITH_ENV_KEY in .env'); process.exit(1); }

const N = Number(process.argv[2] || 600);
const FLAG = 'order_ticket';

// Assumed behaviour per variant (the "truth" the experiment should discover).
// p_order: chance the trader places the order; p_sl: chance that order has a stop-loss.
const BEHAVIOUR = {
  control:      { p_order: 0.72, p_sl: 0.18 },
  loss_preview: { p_order: 0.70, p_sl: 0.41 },
  default_sl:   { p_order: 0.69, p_sl: 0.63 },
};

const flagsmith = new Flagsmith({ environmentKey: KEY, enableEvents: true });
const run = `${Date.now().toString(36)}`;
const tally = {};

async function trader(i) {
  const id = `sim_${run}_${i}`;
  const flag = await flagsmith.getExperimentFlag(FLAG, id, { segment: 'new_fno_trader' }); // records exposure
  const variant = BEHAVIOUR[flag.value] ? flag.value : 'control';
  const b = BEHAVIOUR[variant];
  const t = (tally[variant] ??= { traders: 0, orders: 0, withSl: 0 });
  t.traders++;
  if (Math.random() < b.p_order) {
    const notional = 75 * 182.4 * (1 + Math.floor(Math.random() * 3));
    flagsmith.trackEvent('order_placed', { identifier: id, value: notional });
    t.orders++;
    if (Math.random() < b.p_sl) {
      flagsmith.trackEvent('order_placed_with_sl', { identifier: id, value: notional });
      t.withSl++;
    }
  }
}

const BATCH = 20;
for (let i = 0; i < N; i += BATCH) {
  await Promise.all(Array.from({ length: Math.min(BATCH, N - i) }, (_, k) => trader(i + k)));
  process.stdout.write(`\r${Math.min(i + BATCH, N)}/${N} traders`);
}
await flagsmith.close();

console.log('\n\nVariant        traders  orders  with SL  SL rate');
for (const [v, t] of Object.entries(tally)) {
  console.log(`${v.padEnd(14)} ${String(t.traders).padStart(7)} ${String(t.orders).padStart(7)} ${String(t.withSl).padStart(8)}  ${(100 * t.withSl / Math.max(1, t.orders)).toFixed(1)}%`);
}
console.log('\nEvents flushed. Refresh results in Flagsmith > Experiments in a minute or two.');
