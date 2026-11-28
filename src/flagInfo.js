// Plain-language description of every Flagsmith flag, shown in the (i) tooltips.
export const FLAG_INFO = {
  order_ticket: {
    kind: 'Multivariate · Experiment',
    what: 'Decides which order-ticket design this trader sees: A control, B loss preview, or C stop-loss pre-filled.',
    why: 'Runs the A/B/C test. Flagsmith counts orders with a stop-loss per version and reports which one wins.',
  },
  high_volatility_mode: {
    kind: 'Kill switch · Remote config (JSON)',
    what: 'When ON, a red banner appears and every order must have a stop-loss.',
    why: 'Switched by the Risk-Ops agent when India VIX spikes, after a person approves. Its JSON value records the VIX, the reason and the approver.',
  },
  max_lots_per_order: {
    kind: 'Remote config · Segment override',
    what: 'Maximum lots allowed in one order: 10 by default, 2 for the new_traders segment.',
    why: 'Limits position size for beginners without separate code paths. The segment matches the trait experience = new.',
  },
  enabled_instruments: {
    kind: 'Remote config (JSON list)',
    what: 'Which instruments can be traded right now.',
    why: 'Operations can halt trading in one instrument (for example during a corporate event) by editing the list, with no deploy.',
  },
  risk_disclosure: {
    kind: 'Remote config (text)',
    what: 'The risk-disclosure line shown on the order ticket.',
    why: 'Compliance can update the wording the moment regulations change, without a release.',
  },
  trade_replay: {
    kind: 'Feature toggle',
    what: 'Turns the 20-day trade replay on the chart on or off.',
    why: 'A feature that can be released, or switched off if it misbehaves, independently of the rest of the app.',
  },
};
