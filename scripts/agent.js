#!/usr/bin/env node
// Risk-Ops agent: observes market + experiment data, proposes Flagsmith changes,
// and applies them only after a human approves each one.
//
//   npm run agent                     # full check (volatility guard + experiment rollout)
//   npm run agent -- --only=vol       # only the volatility guard
//   npm run agent -- --only=exp       # only the experiment review
//   npm run agent -- --dry-run        # propose, never change anything
//   npm run agent -- --simulate-vix=24   # pretend India VIX is 24 (for demos)
import { createInterface } from 'node:readline/promises';
import { execSync } from 'node:child_process';
import { fetchDaily, fetchVix, dailyMovePct } from './lib/market.js';

// ---------- config ----------
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));
const ENV_KEY = process.env.FLAGSMITH_ENV_KEY;
const TOKEN = process.env.FLAGSMITH_API_TOKEN;
const PROJECT = process.env.FLAGSMITH_PROJECT_ID;
const API = (process.env.FLAGSMITH_ADMIN_API || 'https://api.flagsmith.com/api/v1').replace(/\/$/, '');
const VIX_ON = Number(args['vix-on'] || 18);     // turn guard on at/above this VIX
const VIX_OFF = Number(args['vix-off'] || 15);   // turn guard off below this VIX
const MOVE_ON = Number(args['move-on'] || 1.5);  // or on a NIFTY daily move of this % or more
const WIN_PROB = 0.95;                           // experiment winner threshold
const GUARDRAIL_MAX_DROP = -0.05;                // guardrail estimate may not be worse than -5%
const DRY = Boolean(args['dry-run']);

for (const [k, v] of Object.entries({ FLAGSMITH_ENV_KEY: ENV_KEY, FLAGSMITH_API_TOKEN: TOKEN, FLAGSMITH_PROJECT_ID: PROJECT })) {
  if (!v) { console.error(`Missing ${k} in .env`); process.exit(1); }
}

// ---------- output helpers ----------
const c = (n) => (s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s);
const bold = c(1), dim = c(2), red = c(31), green = c(32), yellow = c(33), cyan = c(36);
const line = () => console.log(dim('─'.repeat(64)));
const step = (s) => console.log(`${cyan('›')} ${s}`);

// ---------- Flagsmith Admin API ----------
async function fs(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { Authorization: `Token ${TOKEN}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${opts.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const feature = async (name) =>
  (await fs(`/projects/${PROJECT}/features/?search=${name}`)).results.find((f) => f.name === name);
const envId = async () => (await fs(`/environments/${ENV_KEY}/`)).id;

async function currentState(featureId) {
  const r = await fs(`/environments/${ENV_KEY}/featurestates/?feature=${featureId}`);
  const s = r.results.find((x) => x.feature_segment == null && x.identity == null);
  let value = {};
  try { value = JSON.parse(s?.feature_state_value || '{}'); } catch {}
  return { enabled: Boolean(s?.enabled), value };
}

async function setFlag(featureId, enabled, value) {
  // Environments use v2 feature versioning: publish a new version of the flag.
  return fs(`/environments/${await envId()}/features/${featureId}/versions/`, {
    method: 'POST',
    body: JSON.stringify({
      publish_immediately: true,
      feature_states_to_update: [{
        feature_segment: null, enabled,
        feature_state_value: { type: 'unicode', string_value: JSON.stringify(value) },
      }],
    }),
  });
}

// ---------- human approval ----------
const approver = (() => {
  try { return execSync('git config user.name', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  return process.env.USERNAME || process.env.USER || 'operator';
})();

async function approve(question) {
  if (DRY) { console.log(yellow('  [dry-run] not applying.')); return false; }
  // Reads the answer from the terminal (or from piped input, e.g. `echo y |`). No answer means no.
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await Promise.race([
    rl.question(`  ${bold(question)} ${dim('[y/N]')} `),
    new Promise((r) => rl.once('close', () => r(''))),
  ]);
  rl.close();
  const yes = ['y', 'yes'].includes(String(a).trim().toLowerCase());
  if (!process.stdin.isTTY) console.log(dim(`  (answer from input: ${yes ? 'yes' : 'no'})`));
  if (!yes) console.log(dim('  Not approved. Nothing changed.'));
  return yes;
}

// ---------- job 1: volatility guard ----------
async function volatilityGuard() {
  console.log(bold('\n1. Volatility guard  ') + dim('flag: high_volatility_mode'));
  line();
  step('Reading India VIX and NIFTY from Yahoo Finance…');
  const vix = await fetchVix();
  if (args['simulate-vix']) { vix.value = Number(args['simulate-vix']); vix.simulated = true; }
  const nifty = await fetchDaily('^NSEI', 10);
  const move = dailyMovePct(nifty);
  console.log(`  India VIX   ${bold(vix.value.toFixed(2))}${vix.simulated ? yellow(' (simulated)') : ''}  ${dim(`as of ${vix.date}, prev ${vix.prev.toFixed(2)}`)}`);
  console.log(`  NIFTY move  ${bold((move > 0 ? '+' : '') + move + '%')}  ${dim(`last close ${nifty.at(-1).close} on ${nifty.at(-1).time}`)}`);

  const f = await feature('high_volatility_mode');
  if (!f) { console.log(red('  Flag high_volatility_mode not found in project.')); return; }
  const cur = await currentState(f.id);
  console.log(`  Flag now    ${cur.enabled ? red('ON') : green('off')}`);

  const hot = vix.value >= VIX_ON || Math.abs(move) >= MOVE_ON;
  const calm = vix.value < VIX_OFF && Math.abs(move) < MOVE_ON;
  const v = vix.value.toFixed(1);
  const reason = vix.value >= VIX_ON ? `VIX ${v} ≥ ${VIX_ON}`
    : Math.abs(move) >= MOVE_ON ? `NIFTY moved ${move}% in a day`
    : vix.value < VIX_OFF ? `VIX ${v} < ${VIX_OFF}`
    : `VIX ${v} is between ${VIX_OFF} and ${VIX_ON}`;

  if (hot && !cur.enabled) {
    console.log(`\n  ${red('Proposal')}: turn ${bold('high_volatility_mode ON')}`);
    console.log(`  Why: ${reason}. Every order will need a stop-loss until markets calm down.`);
    if (await approve('Turn on high_volatility_mode in production?')) {
      const value = { vix: +vix.value.toFixed(2), reason, set_by: 'risk-ops-agent', approved_by: approver, at: new Date().toISOString() };
      await setFlag(f.id, true, value);
      console.log(green(`  ✓ Done. Flag is ON, approved by ${approver}. Traders see it on their next load.`));
    }
  } else if (calm && cur.enabled) {
    console.log(`\n  ${green('Proposal')}: turn ${bold('high_volatility_mode off')}`);
    console.log(`  Why: ${reason} and NIFTY moved only ${move}%.`);
    if (await approve('Turn off high_volatility_mode in production?')) {
      await setFlag(f.id, false, { reason, set_by: 'risk-ops-agent', approved_by: approver, at: new Date().toISOString() });
      console.log(green(`  ✓ Done. Flag is off, approved by ${approver}.`));
    }
  } else {
    console.log(dim(`\n  No change needed (${reason}; flag ${cur.enabled ? 'ON' : 'off'}).`));
  }
}

// ---------- job 2: experiment review + rollout ----------
const pct = (x) => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';

async function experimentReview() {
  console.log(bold('\n2. Experiment review  ') + dim('flag: order_ticket'));
  line();
  const f = await feature('order_ticket');
  const list = (await fs(`/environments/${ENV_KEY}/experiments/`)).results;
  const exp = process.env.FLAGSMITH_EXPERIMENT_ID
    ? list.find((e) => String(e.id) === String(process.env.FLAGSMITH_EXPERIMENT_ID))
    : list.find((e) => (e.feature?.id ?? e.feature) === f.id && e.status === 'running');
  if (!exp) { console.log(dim('  No running experiment on order_ticket.')); return; }
  console.log(`  ${bold(exp.name)}  ${dim(`#${exp.id}, status ${exp.status}`)}`);
  if (exp.status !== 'running') { console.log(dim(`  Already ${exp.status}${exp.rollout_variant ? ', winner rolled out' : ''}.`)); return; }

  step('Refreshing results…');
  try { await fs(`/environments/${ENV_KEY}/experiments/${exp.id}/results/refresh/`, { method: 'POST' }); }
  catch { console.log(dim('  (refresh rate-limited, using latest results)')); }
  const { results } = await fs(`/environments/${ENV_KEY}/experiments/${exp.id}/results/`);
  const detail = await fs(`/environments/${ENV_KEY}/experiments/${exp.id}/`);
  const [primary, guard] = detail.metrics;
  const m = (id) => results.payload.metrics.find((x) => x.metric_id === id);
  const P = m(primary.metric), G = guard && m(guard.metric);
  console.log(dim(`  Results as of ${results.as_of}`));

  console.log(`\n  ${bold('Variant'.padEnd(14))}${'Users'.padStart(7)}${'SL orders'.padStart(11)}${'Lift'.padStart(9)}${'Win prob'.padStart(10)}${'Guardrail'.padStart(11)}`);
  for (const [v, s] of Object.entries(P.variants)) {
    const inf = P.inference[v];
    const g = G?.inference[v];
    console.log(
      `  ${v.padEnd(14)}${String(s.n).padStart(7)}${String(s.sum).padStart(11)}` +
      `${(inf ? pct(inf.lift) : '—').padStart(9)}${(inf ? (inf.chance_to_win * 100).toFixed(1) + '%' : 'control').padStart(10)}` +
      `${(g ? pct(g.lift) : '—').padStart(11)}`,
    );
  }

  const ranked = Object.entries(P.inference).sort((a, b) => b[1].chance_to_win - a[1].chance_to_win);
  const [winner, w] = ranked[0] || [];
  const g = G?.inference[winner];
  // Guardrail passes when there is no significant drop: the 95% CI includes zero
  // and the point estimate is no worse than GUARDRAIL_MAX_DROP.
  const guardOk = !g || (g.ci_high > 0 && g.lift > GUARDRAIL_MAX_DROP);

  if (!winner || w.chance_to_win < WIN_PROB) {
    console.log(dim(`\n  No variant has ${WIN_PROB * 100}% chance to win yet. Keep collecting data.`));
    return;
  }
  console.log(`\n  ${green('Finding')}: ${bold(winner)} raises orders with a stop-loss by ${bold(pct(w.lift))} ` +
    `(95% CI ${pct(w.ci_low)} to ${pct(w.ci_high)}), ${(w.chance_to_win * 100).toFixed(2)}% chance to beat control.`);
  if (g) console.log(`  Guardrail (orders placed): ${pct(g.lift)}, CI ${pct(g.ci_low)} to ${pct(g.ci_high)} → ${guardOk ? green('no significant drop') : red('possible harm')}`);
  if (!guardOk) { console.log(yellow(`  Not proposing rollout: orders may be falling (estimate below ${pct(GUARDRAIL_MAX_DROP)} or CI entirely below zero).`)); return; }

  const option = detail.feature.multivariate_options.find((o) => o.key === winner || o.string_value === winner);
  console.log(`\n  ${green('Proposal')}: end the experiment and roll out ${bold(winner)} to 100% of traders.`);
  console.log(dim('  This freezes the results and cannot be undone.'));
  if (await approve(`Roll out "${winner}" to everyone?`)) {
    await fs(`/environments/${ENV_KEY}/experiments/${exp.id}/complete/`, {
      method: 'POST', body: JSON.stringify({ rollout_decision: 'variant', rollout_variant: option.id }),
    });
    console.log(green(`  ✓ Done. "${winner}" is now served to all traders, approved by ${approver}.`));
  }
}

// ---------- main ----------
console.log(bold('\n◆ StopLoss Nudge · Risk-Ops agent') + dim(`   ${new Date().toLocaleString('en-IN')}${DRY ? '   [dry-run]' : ''}`));
console.log(dim(`  Every change needs approval. Approver: ${approver}`));
try {
  if (args.only !== 'exp') await volatilityGuard();
  if (args.only !== 'vol') await experimentReview();
  console.log();
} catch (e) {
  console.error(red(`\nAgent error: ${e.message}`));
  process.exit(1);
}
