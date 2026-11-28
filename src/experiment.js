// All Flagsmith logic lives here.
import flagsmith from '@flagsmith/flagsmith';

export const FLAG = 'order_ticket';
export const VOL_FLAG = 'high_volatility_mode';
export const VARIANTS = ['control', 'loss_preview', 'default_sl'];
export const EVENTS = { placed: 'order_placed', placedWithSl: 'order_placed_with_sl' };
const ALL_INSTRUMENTS = ['NIFTY', 'BANKNIFTY', 'RELIANCE'];

const ENV_KEY = import.meta.env.VITE_FLAGSMITH_ENV_KEY;
const API = import.meta.env.VITE_FLAGSMITH_API;
export const isLive = Boolean(ENV_KEY);

// Used if Flagsmith can't be reached, so the app still works with safe values.
const DEFAULT_FLAGS = {
  [FLAG]: { enabled: true, value: 'control' },
  [VOL_FLAG]: { enabled: false, value: '{}' },
  max_lots_per_order: { enabled: true, value: '10' },
  enabled_instruments: { enabled: true, value: JSON.stringify(ALL_INSTRUMENTS) },
  risk_disclosure: { enabled: true, value: '9 out of 10 individual traders in equity F&O incurred net losses (SEBI study, FY22-FY24).' },
  trade_replay: { enabled: true, value: null },
};

export function getTraderId(reset = false) {
  let id = null;
  try { id = reset ? null : localStorage.getItem('trader_id'); } catch {}
  if (!id) {
    id = 'trader_' + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem('trader_id', id); } catch {}
  }
  return id;
}

export function getExperience() {
  try { return localStorage.getItem('experience') || 'new'; } catch { return 'new'; }
}

function localVariant(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return VARIANTS[h % VARIANTS.length];
}

const json = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };

// Snapshot of every flag the UI uses (except the experiment variant, read once per identity).
function readFlags() {
  if (!isLive) {
    return {
      vol: { on: false }, maxLots: 10, instruments: ALL_INSTRUMENTS,
      disclosure: DEFAULT_FLAGS.risk_disclosure.value, replay: true,
    };
  }
  return {
    vol: flagsmith.hasFeature(VOL_FLAG) ? { on: true, ...json(flagsmith.getValue(VOL_FLAG), {}) } : { on: false },
    maxLots: Number(flagsmith.getValue('max_lots_per_order', { fallback: 10 })) || 10,
    instruments: flagsmith.hasFeature('enabled_instruments')
      ? json(flagsmith.getValue('enabled_instruments'), ALL_INSTRUMENTS) : ALL_INSTRUMENTS,
    disclosure: flagsmith.hasFeature('risk_disclosure') ? flagsmith.getValue('risk_disclosure') : '',
    replay: flagsmith.hasFeature('trade_replay'),
  };
}

let initPromise = null;
let listener = () => {};

/** Called whenever Flagsmith pushes new values (polling every 10 s). */
export function onFlagsChange(fn) { listener = fn; }

export async function loadFlags(traderId, experience) {
  if (!isLive) return { variant: localVariant(traderId), source: 'offline', ...readFlags() };
  const traits = { segment: 'new_fno_trader', experience };
  if (!initPromise) {
    initPromise = flagsmith.init({
      environmentID: ENV_KEY,
      ...(API ? { api: API } : {}),
      identity: traderId,
      traits,
      enableEvents: true,     // experiment exposures + conversions
      enableAnalytics: true,  // flag usage analytics in the dashboard
      cacheFlags: true,       // instant start from the last known flags
      defaultFlags: DEFAULT_FLAGS,
      onChange: () => listener(readFlags()),
    });
    await initPromise;
    flagsmith.startListening(10000); // poll for changes made by the agent or the dashboard
  } else {
    await initPromise;
    await flagsmith.flushEvents?.();
    await flagsmith.identify(traderId, traits);
  }
  // getExperimentFlag evaluates the flag AND records the exposure for the experiment.
  const flag = flagsmith.getExperimentFlag(FLAG);
  return {
    variant: VARIANTS.includes(flag?.value) ? flag.value : 'control',
    source: flag?.experiment?.inExperiment ? 'experiment' : 'flag',
    ...readFlags(),
  };
}

/** Updates the `experience` trait; Flagsmith re-evaluates segments (new_traders). */
export async function setExperience(experience) {
  try { localStorage.setItem('experience', experience); } catch {}
  if (!isLive) return readFlags();
  await flagsmith.setTrait('experience', experience);
  return readFlags();
}

export async function trackOrder({ hasStopLoss, notional }) {
  if (!isLive) return;
  flagsmith.trackEvent(EVENTS.placed, { value: notional });
  if (hasStopLoss) flagsmith.trackEvent(EVENTS.placedWithSl, { value: notional });
  await flagsmith.flushEvents?.();
}
