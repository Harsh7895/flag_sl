# StopLoss Nudge

**An A/B test with Flagsmith Experimentation to find the order-ticket design that gets retail F&O traders to cap their losses.**

Built for *Toggle Wars: The Flagsmith Experimentation Hackathon* (Track 01: Test Something Real).

---

## The problem

SEBI's 2024 study found that about **93% of individual F&O traders in India lost money** between FY22 and FY24, with combined losses of about **₹1.8 lakh crore**.

One reason is that traders often buy leveraged options **without a stop-loss**. Most order screens show the price, quantity and margin, but not *how much you could lose*. The stop-loss is an optional field that's easy to skip.

Brokers usually A/B test for more orders. **This project uses A/B testing to protect traders**, while checking that the change doesn't reduce trading activity.

## The experiment

| | |
|---|---|
| **Hypothesis** | Showing the possible loss in rupees (B) or pre-filling a stop-loss (C) increases the share of orders placed with a stop-loss, without reducing orders placed. |
| **Flag** | `order_ticket` (multivariate) |
| **A: `control`** | Standard ticket; the stop-loss is optional and off |
| **B: `loss_preview`** | A banner shows the downside in rupees ("you could lose the full ₹13,680"), with a one-tap "Add stop-loss" |
| **C: `default_sl`** | The stop-loss is pre-filled 30% below entry; the trader has to opt out |
| **Split** | 34% / 33% / 33% of identified traders |
| **Primary metric** | `order_placed_with_sl`: occurrence, expected to **increase** |
| **Guardrail metric** | `order_placed`: occurrence, should **not decrease** |
| **Ship the winner** | End the experiment in Flagsmith and pick the winning variant. The same flag serves it to everyone, with no redeploy. |

## How Flagsmith is used

All Flagsmith code is in [`src/experiment.js`](src/experiment.js):

```js
await flagsmith.init({ environmentID, identity: traderId, enableEvents: true });
const flag = flagsmith.getExperimentFlag('order_ticket');   // evaluates + records exposure
// ...render variant flag.value...
flagsmith.trackEvent('order_placed', { value: notional });
if (hasStopLoss) flagsmith.trackEvent('order_placed_with_sl', { value: notional });
```

- **Identity-based bucketing:** each trader gets a stable id, so they always see the same variant.
- **Exposures** are recorded by `getExperimentFlag`, and **conversions** by `trackEvent`.
- **Analysis:** Flagsmith's Bayesian stats engine reports win probability, lift and credible intervals per variant.
- **Traffic simulator** ([`scripts/simulate.js`](scripts/simulate.js)): uses `@flagsmith/nodejs` to send simulated traders through the **same flag and events**, so the experiment collects enough data within the hackathon (the rules allow simulated traffic).

## Setup

Requirements: Node.js 22 or later and a Flagsmith account (Cloud or self-hosted).

1. **Set up Flagsmith** in the dashboard:
   - Create a multivariate flag `order_ticket` with control value `control`, and variations `loss_preview` and `default_sl`. Give each variation its matching **key**.
   - Under **Metrics**, create `Orders with stop-loss` (event `order_placed_with_sl`, occurrence, higher is better) and `Orders placed` (event `order_placed`, occurrence).
   - Under **Experiments**, create an experiment on `order_ticket`: split evenly, primary metric *Orders with stop-loss* (increase), guardrail *Orders placed* (should not decrease). Start it.
2. **Configure:**
   ```bash
   cp .env.example .env    # paste your client-side environment key into both variables
   npm install
   ```
3. **Run the app:**
   ```bash
   npm run dev
   ```
   Open the printed URL. Click **New trader** to get a new identity, which may land in a different variant.
4. **Simulate traffic:**
   ```bash
   npm run simulate -- 600
   ```
   After a minute or two, open Flagsmith > Experiments, click **Refresh results**, and read the win probability.

With no key set, the app runs in **offline demo mode** and picks a variant locally, so the UI can still be explored.

## Results

From a run of 600 simulated traders (the simulator's built-in behaviour assumptions):

| Variant | Traders | Orders | With stop-loss | SL rate |
|---|---|---|---|---|
| A: control | 218 | 145 | 27 | 18.6% |
| B: loss_preview | 200 | 134 | 47 | 35.1% |
| C: default_sl | 182 | 115 | 80 | 69.6% |

**Flagsmith's Bayesian analysis of that run:**

| Variant | Orders with stop-loss: lift vs control | Chance to win | Orders placed (guardrail): lift | 95% credible interval |
|---|---|---|---|---|
| B: loss_preview | **+90%** | 98.4% | +0.7% | −13% to +14% |
| C: default_sl | **+255%** | **99.98%** | −5.0% | −19% to +9% |

**Reading the results:** pre-filling the stop-loss (C) more than triples the number of protected orders, with near-certain confidence. The guardrail's credible interval includes zero, so this run shows no clear drop in orders. **Decision:** end the experiment in Flagsmith and roll out `default_sl` to all traders using the same flag.

> These numbers come from simulated traders whose behaviour is set in `scripts/simulate.js`. The pipeline is real (Flagsmith flag, exposures, events and stats engine), but the effect sizes are assumptions, not measured user behaviour.

## Why it matters

- **Traders** lose less, because a stop-loss caps a bad trade.
- **Brokers** keep customers longer, since traders who wipe out their accounts usually leave. It also supports their investor-protection duties to SEBI.
- **Product teams** ship a safety change based on evidence, behind a flag they can turn off at any time.

## Tech

React 18 + Vite · `@flagsmith/flagsmith` (JS SDK with Experimentation) · `@flagsmith/nodejs` (simulator)
