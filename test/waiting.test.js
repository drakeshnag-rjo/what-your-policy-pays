import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  addDays,
  daysBetween,
  isoDate,
  waitingTimeline,
  moratoriumStatus,
  claimOutlook,
  IRDAI_LIMITS,
} from '../src/waiting.js';

const START = '2024-04-01';
const TODAY = '2026-08-17';

test('the 2024 limits are the ones applied', () => {
  assert.equal(IRDAI_LIMITS.pedMaxMonths, 36);
  assert.equal(IRDAI_LIMITS.moratoriumMonths, 60);
  assert.equal(IRDAI_LIMITS.initialWaitingDays, 30);
});

test('month arithmetic does not overflow past a month end', () => {
  assert.equal(isoDate(addMonths('2024-01-31', 1)), '2024-02-29'); // leap year
  assert.equal(isoDate(addMonths('2025-01-31', 1)), '2025-02-28');
  assert.equal(isoDate(addMonths('2024-03-31', 1)), '2024-04-30');
  assert.equal(isoDate(addMonths('2024-04-01', 36)), '2027-04-01');
  assert.equal(isoDate(addDays('2024-04-01', 30)), '2024-05-01');
});

test('each waiting period lands on the right date', () => {
  const rows = waitingTimeline({ policyStartDate: START, asOfDate: TODAY });
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));

  assert.equal(byKey.initial.availableFromIso, '2024-05-01');
  assert.equal(byKey.initial.cleared, true);

  assert.equal(byKey.specific.availableFromIso, '2026-04-01');
  assert.equal(byKey.specific.cleared, true);

  // Still running: 36 months from April 2024 is April 2027.
  assert.equal(byKey.ped.availableFromIso, '2027-04-01');
  assert.equal(byKey.ped.cleared, false);
  assert.equal(byKey.ped.daysRemaining, 227);
});

test('maternity only appears when the cover is held', () => {
  const without = waitingTimeline({ policyStartDate: START, asOfDate: TODAY });
  assert.ok(!without.some((r) => r.key === 'maternity'));
  const wth = waitingTimeline({ policyStartDate: START, asOfDate: TODAY, hasMaternityCover: true });
  assert.ok(wth.some((r) => r.key === 'maternity'));
});

test('a PED waiting period above the statutory cap is clamped AND flagged', () => {
  const rows = waitingTimeline({ policyStartDate: START, asOfDate: TODAY, pedMonths: 48 });
  const ped = rows.find((r) => r.key === 'ped');
  assert.equal(ped.availableFromIso, '2027-04-01'); // 36 months, not 48
  assert.match(ped.flag, /cap is 36 months/);
  assert.match(ped.flag, /worth querying/);
});

test('a compliant PED period raises no flag', () => {
  const rows = waitingTimeline({ policyStartDate: START, asOfDate: TODAY, pedMonths: 24 });
  const ped = rows.find((r) => r.key === 'ped');
  assert.equal(ped.flag, null);
  assert.equal(ped.availableFromIso, '2026-04-01');
});

test('the moratorium runs 60 months and states what it does not do', () => {
  const m = moratoriumStatus({ policyStartDate: START, asOfDate: TODAY });
  assert.equal(m.availableFromIso, '2029-04-01');
  assert.equal(m.cleared, false);
  // Stated in plain language deliberately — "non-disclosure" is the jargon the
  // tool exists to translate, so it must not leak into the explanation.
  assert.match(m.protects, /failed to disclose something/);
  assert.match(m.protects, /fraud/);
  assert.match(m.doesNotProtect, /waiting period/);
  assert.ok(!/non-disclosure/.test(m.protects), 'explanation should avoid the jargon');
});

test('THE MISREADING: the moratorium never arrives before the PED period ends', () => {
  // People treat "five years and you are safe" as blanket cover. The PED clock
  // is capped at 36 months and always clears first; the moratorium is a
  // different protection entirely, not an earlier finish line.
  for (const start of ['2024-04-01', '2025-01-15', '2026-06-30']) {
    const ped = waitingTimeline({ policyStartDate: start, asOfDate: start })
      .find((r) => r.key === 'ped');
    const mor = moratoriumStatus({ policyStartDate: start, asOfDate: start });
    assert.ok(
      daysBetween(ped.availableFrom, mor.availableFrom) > 0,
      `moratorium should fall after the PED period for a policy starting ${start}`,
    );
  }
});

test('claim outlook gates each kind of condition on the right periods', () => {
  const base = { policyStartDate: START, asOfDate: TODAY };

  // An accident is covered from day one.
  assert.equal(claimOutlook({ ...base, conditionType: 'accident' }).covered, true);

  // A plain illness clears the 30-day period long ago.
  assert.equal(claimOutlook({ ...base, conditionType: 'illness' }).covered, true);

  // A listed illness cleared at 24 months.
  assert.equal(claimOutlook({ ...base, conditionType: 'specific' }).covered, true);

  // A pre-existing condition is still blocked, and the tool says until when.
  const ped = claimOutlook({ ...base, conditionType: 'ped' });
  assert.equal(ped.covered, false);
  assert.equal(ped.clearsOn, '2027-04-01');
  assert.equal(ped.blocking.length, 1);
  assert.equal(ped.blocking[0].key, 'ped');
});

test('early in the policy almost everything is blocked', () => {
  const outlook = claimOutlook({
    policyStartDate: START,
    asOfDate: '2024-04-10',
    conditionType: 'specific',
  });
  assert.equal(outlook.covered, false);
  // Both the initial and the specific-illness period are still running.
  assert.equal(outlook.blocking.length, 2);
  assert.equal(outlook.clearsOn, '2026-04-01'); // the later of the two
});

test('dates are timezone-proof', () => {
  assert.equal(daysBetween('2026-08-17', '2027-04-01'), 227);
  assert.equal(daysBetween('2026-01-01', '2026-01-01'), 0);
});
