// All Flagsmith logic lives here.
//  - order_ticket (multivariate): the A/B/C experiment
//  - high_volatility_mode (flag + JSON remote config): set by the Risk-Ops agent
import flagsmith from '@flagsmith/flagsmith';

export const FLAG = 'order_ticket';
export const VOL_FLAG = 'high_volatility_mode';
export const VARIANTS = ['control', 'loss_preview', 'default_sl'];
export const EVENTS = { placed: 'order_placed', placedWithSl: 'order_placed_with_sl' };

const ENV_KEY = import.meta.env.VITE_FLAGSMITH_ENV_KEY;
const API = import.meta.env.VITE_FLAGSMITH_API;

export const isLive = Boolean(ENV_KEY);

// Stable trader id so the same trader always sees the same variant.
export function getTraderId(reset = false) {
  let id = null;
  try { id = reset ? null : localStorage.getItem('trader_id'); } catch {}
  if (!id) {
    id = 'trader_' + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem('trader_id', id); } catch {}
  }
  return id;
}

// Offline fallback: deterministic hash so the UI still works without a key.
function localVariant(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return VARIANTS[h % VARIANTS.length];
}

function readVolMode() {
  if (!flagsmith.hasFeature(VOL_FLAG)) return { on: false };
  let info = {};
  try { info = JSON.parse(flagsmith.getValue(VOL_FLAG) || '{}'); } catch {}
  return { on: true, ...info };
}

let initPromise = null;

export async function loadFlags(traderId) {
  if (!isLive) return { variant: localVariant(traderId), source: 'offline', vol: { on: false } };
  const traits = { segment: 'new_fno_trader' };
  if (!initPromise) {
    // Init once per page; later trader switches use identify().
    initPromise = flagsmith.init({
      environmentID: ENV_KEY,
      ...(API ? { api: API } : {}),
      identity: traderId,
      traits,
      enableEvents: true,
    });
    await initPromise;
  } else {
    await initPromise;
    await flagsmith.flushEvents?.();
    await flagsmith.identify(traderId, traits);
  }
  // getExperimentFlag evaluates the flag AND records the exposure for the experiment.
  const flag = flagsmith.getExperimentFlag(FLAG);
  const value = flag?.value;
  return {
    variant: VARIANTS.includes(value) ? value : 'control',
    source: flag?.experiment?.inExperiment ? 'experiment' : 'flag',
    vol: readVolMode(),
  };
}

export async function trackOrder({ hasStopLoss, notional }) {
  if (!isLive) return;
  flagsmith.trackEvent(EVENTS.placed, { value: notional });
  if (hasStopLoss) flagsmith.trackEvent(EVENTS.placedWithSl, { value: notional });
  await flagsmith.flushEvents?.();
}
