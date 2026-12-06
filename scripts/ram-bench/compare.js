#!/usr/bin/env node
// Compares ram-bench result files (by label): node scripts/ram-bench/compare.js baseline optimized [...]
// The first label is the reference; later columns show the delta against it.

const fs = require('fs');
const path = require('path');

const labels = process.argv.slice(2);
if (labels.length < 1) {
  console.error('Usage: node scripts/ram-bench/compare.js <baseline-label> [other-label...]');
  process.exit(1);
}

const MB = 1024 * 1024;
const runs = labels.map((label) => JSON.parse(fs.readFileSync(path.join(__dirname, 'results', `${label}.json`), 'utf8')));

const delta = (value, base, unit) => `${value.toFixed(1)} ${unit} (${value - base >= 0 ? '+' : ''}${(value - base).toFixed(1)})`;
const cell = (run, i, get, unit) => (i === 0 ? `${get(run).toFixed(1)} ${unit}` : delta(get(run), get(runs[0]), unit));

const rows = [
  ...['startup', 'load', 'peak', 'idle'].map((phase) => [`RSS ${phase}`, (run) => run[phase].total.rss / MB, 'MB']),
  ['private idle', (run) => run.idle.total.private / MB, 'MB'],
  ['req/s under load', (run) => run.stats.rps, 'rps'],
  ['p95 under load', (run) => run.stats.p95Ms, 'ms'],
  ['seq p50 /api/home', (run) => run.latency.p50Ms, 'ms'],
  ['seq p95 /api/home', (run) => run.latency.p95Ms, 'ms'],
].map(([name, get, unit]) => [name, ...runs.map((run, i) => cell(run, i, get, unit))]);

const widths = ['metric', ...labels].map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
const format = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join('  ');
console.log(format(['metric', ...labels]));
rows.forEach((row) => console.log(format(row)));
