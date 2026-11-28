# Flagsmith in StopLoss Nudge

## Flags

| Flag | Type | What it does | Why |
|---|---|---|---|
| `order_ticket` | Multivariate · Experiment | Serves order-ticket A (control), B (loss preview) or C (stop-loss pre-filled) | The A/B/C test: which design gets more traders to set a stop-loss |
| `high_volatility_mode` | Kill switch · JSON remote config | Shows a red banner and requires a stop-loss on every order | Switched by the Risk-Ops agent when India VIX spikes; the JSON records the VIX, the reason and the approver |
| `max_lots_per_order` | Remote config · Segment override | Limits lots per order: 10 by default, **2 for `new_traders`** | Limits position size for beginners |
| `enabled_instruments` | Remote config (JSON list) | Lists which instruments can be traded | Halt trading in one instrument instantly, with no deploy |
| `risk_disclosure` | Remote config (text) | Sets the SEBI risk line on the ticket | Compliance edits the wording without a release |
| `trade_replay` | Feature toggle | Turns the 20-day chart replay on or off | Switch off one feature without affecting the rest |

In the app, hover over any **ⓘ** to see this information.

## Flagsmith features used

| Feature | How it's used | Why |
|---|---|---|
| **Experimentation (A/B/C)** | `getExperimentFlag` records exposures; `trackEvent` sends `order_placed_with_sl` and `order_placed` | Bayesian win probability, lift and credible intervals per variant |
| **Metrics + guardrail** | Primary metric (increase) + guardrail (should not decrease) | Protect traders *without* reducing trading |
| **Multivariate flags** | `order_ticket` with keyed variations | One flag, three designs, split by percentage |
| **Identities** | A stable trader id | The same trader always sees the same variant |
| **Traits** | `experience` (new/pro) and `segment`, set with `setTrait` | Drive segment targeting from the user's profile |
| **Segments + segment overrides** | `new_traders` (experience = new) → `max_lots_per_order = 2` | Different rules for beginners, with no extra code |
| **Remote config** | JSON, list, number and text values | Change behaviour and content live |
| **Kill switch** | `high_volatility_mode`, `trade_replay` | Turn risky behaviour off in seconds |
| **Live updates** | `startListening(10000)` + `onChange` | Agent or dashboard changes reach open apps without a reload |
| **Default flags + caching** | `defaultFlags`, `cacheFlags` | Safe values if Flagsmith is unreachable; instant start |
| **Flag analytics** | `enableAnalytics: true` | Flag usage counts in the dashboard |
| **Tags** | `experiment`, `risk`, `remote-config`, `agent-managed` | Organise flags by purpose |
| **Environments** | Development + Production | Test safely before changing production |
| **Feature versioning (v2)** | The agent publishes new flag versions | Every change is versioned and shows in the audit log |
| **Admin REST API** | The agent reads results, publishes flag versions, completes experiments | Automation with a person approving each change (Track 02) |
| **Node.js SDK** | `scripts/simulate.js` sends simulated traders through the same flag | Enough data for the experiment within the hackathon |
| **JavaScript SDK (React)** | All client logic in `src/experiment.js` | Flag evaluation and events in the browser |
