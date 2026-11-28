# StopLoss Nudge

**A trading screen that tests, with Flagsmith Experimentation, which order-ticket design gets retail F&O traders to cap their losses. It comes with a Risk-Ops agent that runs the flags for you, with a person approving every change.**

Built for *Toggle Wars: The Flagsmith Experimentation Hackathon*, entered in:
- **Track 01: Test Something Real**: a real A/B/C test with a clear hypothesis, a primary metric and a guardrail.
- **Track 02: AI Agents and Feature Flags**: a Risk-Ops agent that reads market data and experiment results, proposes flag changes, and applies them through the Flagsmith API after a person approves.

---

## The problem

SEBI's 2024 study found that about **93% of individual F&O traders in India lost money** between FY22 and FY24, about **₹1.8 lakh crore** in total.

A big reason is that leveraged orders go in **without a stop-loss**. Order screens show the price and margin, not *how much you could lose*. Brokers usually A/B test for more orders; **this project uses A/B testing to protect traders**, with a guardrail to check that trading volume doesn't drop.

## What you see

- **Real market charts.** About two years of daily OHLC candles for NIFTY, BANK NIFTY and RELIANCE, fetched from Yahoo Finance with `yahoo-finance2`.
- **The flags on the chart.** An overlay shows the live Flagsmith values: `order_ticket = default_sl (experiment)` and `high_volatility_mode = off`.
- **Trade replay.** Place an order and the chart plays the **next 20 real trading days**. If the price hits your stop-loss, you exit there, and the app compares the loss you actually took with the worst point you'd have reached without a stop-loss.
- **High-volatility mode.** When the agent switches it on, a banner appears and every order requires a stop-loss.

## Track 01: the experiment

| | |
|---|---|
| **Hypothesis** | Showing the possible loss in rupees (B), or pre-filling a stop-loss (C), increases the share of orders placed with a stop-loss without reducing orders placed. |
| **Flag** | `order_ticket` (multivariate, identity-based bucketing) |
| **A: `control`** | Standard ticket; the stop-loss is optional and off |
| **B: `loss_preview`** | Shows the instrument's **worst real 5-day fall** from the data (for example, NIFTY −7.55% from 28 Mar 2025) as a rupee loss on *this* position, with a one-tap "Add stop-loss" |
| **C: `default_sl`** | Stop-loss pre-filled 2% below entry; the trader has to opt out |
| **Split** | 34 / 33 / 33 |
| **Primary metric** | `order_placed_with_sl`: occurrence, expected to **increase** |
| **Guardrail** | `order_placed`: occurrence, **should not decrease** |

### Results

Flagsmith's Bayesian analysis of about 600 simulated traders:

| Variant | Orders with stop-loss: lift | Chance to beat control | Orders placed: lift (95% CI) |
|---|---|---|---|
| B: loss_preview | **+96%** | 98.7% | +1.2% (−13% to +15%) |
| C: default_sl | **+260%** | **99.99%** | −4.5% (−18% to +9%) |

**Decision:** pre-filling the stop-loss (C) more than triples protected orders, and the guardrail shows no significant drop. Roll out `default_sl` with the same flag; the agent below can do it.

> The traders are simulated (`scripts/simulate.js`, which the rules allow), and their behaviour rates are assumptions. The flag, exposures, events and statistics are all real Flagsmith Experimentation.

## Track 02: the Risk-Ops agent

`npm run agent` runs an **observe → decide → propose → approve → act** loop over the Flagsmith Admin API:

**1. Volatility guard** (`high_volatility_mode`)
- Reads **India VIX** and NIFTY's daily move from Yahoo Finance.
- If VIX ≥ 18 or NIFTY moves ≥ 1.5% in a day, it proposes turning the flag **ON**. If VIX falls below 15, it proposes turning it **off**.
- On approval, it publishes a new flag version. The flag's value is a JSON **remote config** (`vix`, `reason`, `set_by`, `approved_by`, `at`) that the app shows in its banner, so traders can see who changed what and why.

**2. Experiment review and rollout** (`order_ticket`)
- Refreshes and reads the experiment results, then prints a short table of lift, win probability and guardrail per variant.
- If a variant has ≥ 95% chance to win **and** the guardrail shows no significant drop, it proposes ending the experiment and **rolling out the winner** to 100% of traders.

**Safety**
- Nothing changes without a typed `y`. No answer means no.
- `--dry-run` shows proposals without applying them.
- Every change records the approver (from `git config user.name`).
- Thresholds can be set with options: `--vix-on=18 --vix-off=15 --move-on=1.5`.

```
◆ StopLoss Nudge · Risk-Ops agent
1. Volatility guard  flag: high_volatility_mode
  India VIX   24.00 (simulated)
  NIFTY move  -1.07%
  Proposal: turn high_volatility_mode ON
  Why: VIX 24.0 ≥ 18. Every order will need a stop-loss until markets calm down.
  Turn on high_volatility_mode in production? [y/N] y
  ✓ Done. Flag is ON, approved by Harsh7895.

2. Experiment review  flag: order_ticket
  Variant         Users  SL orders     Lift  Win prob  Guardrail
  control           219         27        —   control          —
  default_sl        185         82  +259.5%    100.0%      -4.5%
  loss_preview      203         49   +95.8%     98.7%      +1.2%
  Proposal: end the experiment and roll out default_sl to 100% of traders.
```

`--simulate-vix=24` sets a pretend VIX value so the guard can be demonstrated on a calm day.

## How Flagsmith is used

**[FLAGSMITH.md](FLAGSMITH.md) lists all 6 flags and 17 Flagsmith features used, with a one-line reason for each.** In the app, a "Live Flagsmith flags" panel shows every flag's current value, and an ⓘ next to each one explains what it does and why.

Also used: a **segment** `new_traders` (trait `experience = new`) that caps `max_lots_per_order` at 2; **remote config** for instruments, risk disclosure and the volatility context; **tags**; **flag analytics**; **default flags**; and **live updates** (changes reach open apps within 10 seconds).

| Feature | Where |
|---|---|
| Multivariate flag + Experimentation (`getExperimentFlag`, exposures) | [`src/experiment.js`](src/experiment.js) |
| Conversion events (`trackEvent`, `flushEvents`) | [`src/experiment.js`](src/experiment.js), [`scripts/simulate.js`](scripts/simulate.js) |
| Identities + traits for consistent bucketing | browser SDK and Node SDK |
| Kill switch + JSON remote config (`high_volatility_mode`) | [`src/experiment.js`](src/experiment.js), [`scripts/agent.js`](scripts/agent.js) |
| Admin API: feature versions, experiment results, complete with rollout | [`scripts/agent.js`](scripts/agent.js) |
| Node SDK traffic simulation | [`scripts/simulate.js`](scripts/simulate.js) |

## Setup

Requirements: Node.js 22 or later and a Flagsmith account (Cloud or self-hosted).

1. **In Flagsmith:**
   - Create a multivariate flag `order_ticket` with control value `control`, and variations `loss_preview` and `default_sl`. Each variation's **key** must equal its value.
   - Create a standard flag `high_volatility_mode`, off by default, with value `{}`.
   - Create flags `max_lots_per_order` (value `10`), `enabled_instruments` (value `["NIFTY","BANKNIFTY","RELIANCE"]`), `risk_disclosure` (text) and `trade_replay` (on).
   - Create a segment `new_traders` with the rule `experience = new`, and give it an override of `max_lots_per_order = 2`.
   - Create metrics `order_placed_with_sl` and `order_placed` (occurrence). Create an experiment on `order_ticket` with the first metric as primary (increase) and the second as guardrail (should not decrease), and start it.
2. **Configure and install:**
   ```bash
   cp .env.example .env
   npm install
   ```
3. **Market data** (already committed; refresh with):
   ```bash
   npm run fetch-data
   ```
4. **Run the app:**
   ```bash
   npm run dev
   ```
5. **Simulate traffic:**
   ```bash
   npm run simulate -- 600
   ```
6. **Run the agent:**
   ```bash
   npm run agent -- --dry-run
   ```
   Then run it without `--dry-run` to approve changes.

With no key set, the app runs in **offline demo mode** and picks variants locally.

## Tech

React 18 · Vite · lightweight-charts (TradingView) · yahoo-finance2 · `@flagsmith/flagsmith` · `@flagsmith/nodejs` · Flagsmith Admin API
