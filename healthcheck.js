// Periodically pings one or more health endpoints and, after several consecutive
// failures of a check, asks PM2 to restart that check's target process.
// A single instance watches everything — see ecosystem.config.js.
//
// Configuration:
//  - HEALTHCHECK_CHECKS: JSON array of { url, target, intervalMs?, maxFailures?, timeoutMs?, graceMs? }
//  - or, for a single check, HEALTHCHECK_URL / HEALTHCHECK_TARGET.
// Per-check defaults come from HEALTHCHECK_INTERVAL_MS, HEALTHCHECK_MAX_FAILURES,
// HEALTHCHECK_TIMEOUT_MS and HEALTHCHECK_GRACE_MS.

const pm2 = require('pm2');

const DEFAULTS = {
  intervalMs: Number(process.env.HEALTHCHECK_INTERVAL_MS) || 30000,
  maxFailures: Number(process.env.HEALTHCHECK_MAX_FAILURES) || 3,
  timeoutMs: Number(process.env.HEALTHCHECK_TIMEOUT_MS) || 8000,
  // Skip checks for this long after (a) the healthcheck process itself starts,
  // and (b) every time it triggers a restart of the target — the target needs
  // time to boot (migrations, admin seed, etc.) and shouldn't be judged
  // unhealthy just because it isn't listening yet.
  graceMs: Number(process.env.HEALTHCHECK_GRACE_MS) || 20000,
};

// Default URL matches the app's actual internal listen port (see PORT in
// ecosystem.config.js / doc/server.md). Not 80 — nginx owns 80/443 in
// production and only 301-redirects to HTTPS there (doc/nginx.md); it does
// not proxy the API on that port for local/internal requests.
const rawChecks = process.env.HEALTHCHECK_CHECKS
  ? JSON.parse(process.env.HEALTHCHECK_CHECKS)
  : [
      {
        url: process.env.HEALTHCHECK_URL || 'http://localhost:3000/api/ping',
        target: process.env.HEALTHCHECK_TARGET || 'baby-statistic-server',
      },
    ];

const checks = rawChecks.map((check) => {
  const merged = { ...DEFAULTS, ...check };
  return {
    ...merged,
    consecutiveFailures: 0,
    pausedUntil: Date.now() + merged.graceMs,
  };
});

const restartTarget = (target) => {
  pm2.connect((connectErr) => {
    if (connectErr) {
      console.error(`[healthcheck:${target}] pm2 connect failed:`, connectErr.message);
      return;
    }
    pm2.restart(target, (restartErr) => {
      if (restartErr) {
        console.error(`[healthcheck:${target}] restart failed:`, restartErr.message);
      } else {
        console.log(`[healthcheck:${target}] restarted successfully`);
      }
      pm2.disconnect();
    });
  });
};

const onCheckFailed = (check, reason) => {
  check.consecutiveFailures += 1;
  console.error(
    `[healthcheck:${check.target}] ping failed (${check.consecutiveFailures}/${check.maxFailures}):`,
    reason
  );
  if (check.consecutiveFailures >= check.maxFailures) {
    console.error(
      `[healthcheck:${check.target}] ${check.maxFailures} consecutive failures — restarting`
    );
    restartTarget(check.target);
    check.consecutiveFailures = 0;
    check.pausedUntil = Date.now() + check.graceMs; // give the restarted process time to boot
  }
};

const runCheck = async (check) => {
  if (Date.now() < check.pausedUntil) return; // still in a startup/post-restart grace period

  let response;
  try {
    response = await fetch(check.url, { signal: AbortSignal.timeout(check.timeoutMs) });
  } catch (err) {
    onCheckFailed(check, err instanceof Error ? err.message : err);
    return;
  }

  if (!response.ok) {
    onCheckFailed(check, `unhealthy status ${response.status}`);
    return;
  }

  check.consecutiveFailures = 0;
};

checks.forEach((check) => {
  console.log(
    `[healthcheck:${check.target}] watching ${check.url} every ${check.intervalMs}ms ` +
      `(timeout: ${check.timeoutMs}ms, grace: ${check.graceMs}ms, max failures: ${check.maxFailures})`
  );
  setInterval(() => runCheck(check), check.intervalMs);
});
