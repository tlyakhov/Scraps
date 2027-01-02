'use strict';

/**
 * Scraps Master Unit Test Runner
 *
 * Runs every categorized gameplay test suite in sequence and prints a consolidated
 * per-suite and grand-total summary. Exits non-zero if any assertion fails.
 *
 * Usage (macOS JavaScriptCore):
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/runAll.mjs
 */

import { log } from './testHarness.mjs';

// Prevent individual suites from auto-running at module evaluation time so this
// master runner controls execution order and aggregates all results cleanly.
globalThis.__SCRAPS_BATCH_TEST_RUN__ = true;

const SUITE_MODULES = [
  './physicsRobustness.test.mjs',
  './wfcTerrain.test.mjs',
  './weapons.test.mjs',
  './ctf.test.mjs',
  './aiBehaviors.test.mjs',
  './fieldNavigation.test.mjs',
  './gameplaySystems.test.mjs',
  './architecture.test.mjs',
  './aiSelfPlay.integration.test.mjs',
];

async function runAllSuites() {
  const summaries = [];
  let grandPassed = 0;
  let grandFailed = 0;
  let grandTotal = 0;
  const startMs = Date.now();

  log('================================================================');
  log('  SCRAPS FULL GAMEPLAY UNIT TEST SUITE');
  log('================================================================');

  for (const modPath of SUITE_MODULES) {
    const mod = await import(modPath);
    if (!mod || !mod.suite || typeof mod.suite.run !== 'function') {
      throw new Error(`Test suite module ${modPath} does not export a valid suite`);
    }
    const result = mod.suite.run();
    summaries.push({ path: modPath, ...result });
    grandPassed += result.passed;
    grandFailed += result.failed;
    grandTotal += result.total;
  }

  const elapsedMs = Date.now() - startMs;
  log('\n================================================================');
  log('  CONSOLIDATED TEST SUMMARY');
  log('================================================================');
  for (const s of summaries) {
    const badge = s.failed === 0 ? 'PASS' : 'FAIL';
    log(`  [${badge}] ${s.suiteName.padEnd(34, ' ')} ${String(s.passed).padStart(3, ' ')}/${String(s.total).padStart(3, ' ')} (${s.path})`);
  }
  log('----------------------------------------------------------------');
  log(`  TOTAL: ${grandPassed}/${grandTotal} passed, ${grandFailed} failed (${elapsedMs}ms)`);
  log('================================================================');

  if (grandFailed > 0) {
    throw new Error(`Scraps test suite failed: ${grandFailed}/${grandTotal} test(s) failed`);
  }
}

await runAllSuites();
