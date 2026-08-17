import test from 'node:test';
import assert from 'node:assert/strict';
import {
  settle,
  improvements,
  coverGap,
  roomEligibility,
  DEFAULT_BILL,
  DEFAULT_POLICY,
} from '../src/claim.js';
import { decode, CLAUSES } from '../src/clauses.js';

const near = (a, b, eps = 0.01) =>
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} to be within ${eps} of ${b}`);

// A ₹5,00,000 bill against a ₹5,00,000 policy. Every figure below is computed
// by hand in the comments so the engine is never checked against itself.
const BILL = {
  roomRent: 90000, // 6 days at ₹15,000
  nursingAndOT: 60000,
  professionalFees: 120000,
  diagnostics: 45000,
  pharmacyAndImplants: 130000,
  other: 15000,
  consumables: 40000,
}; // total 5,00,000

const POLICY = {
  sumInsured: 500000,
  roomRentCapType: 'percentOfSI',
  roomRentCapPct: 1, // ₹5,000/day
  daysHospitalised: 6,
  subLimit: 0,
  deductible: 0,
  copayPct: 20,
  consumablesCovered: false,
};

test('THE HEADLINE: a ₹5L policy pays ₹2.24L on a ₹5L bill', () => {
  //  AME              = 90,000 + 60,000 + 1,20,000 = 2,70,000
  //  room             = ₹15,000/day against ₹5,000 eligibility -> ratio 1/3
  //  AME allowed      = 90,000                      (lost 1,80,000)
  //  non-AME payable  = 45,000 + 1,30,000 + 15,000  = 1,90,000  (untouched)
  //  consumables      = 40,000 excluded
  //  admissible       = 2,80,000
  //  co-pay 20%       = 56,000
  //  payable          = 2,24,000
  const s = settle(BILL, POLICY);
  near(s.totalBill, 500000);
  near(s.ame, 270000);
  near(s.nonAmePayable, 190000);
  near(s.actualRoomPerDay, 15000);
  near(s.capPerDay, 5000);
  assert.equal(s.exceedsCap, true);
  near(s.ratio, 1 / 3, 1e-12);
  near(s.admissible, 280000);
  near(s.payable, 224000);
  near(s.outOfPocket, 276000);
  near(s.settlementRatio * 100, 44.8, 0.01);
});

test('IDENTITY: the losses account for every rupee of the shortfall', () => {
  const s = settle(BILL, POLICY);
  const attributed = s.losses.reduce((t, l) => t + l.amount, 0);
  near(attributed, s.totalBill - s.payable);
  near(s.payable + attributed, s.totalBill);
  // And the individual figures are the hand-computed ones.
  const byKey = Object.fromEntries(s.losses.map((l) => [l.key, l.amount]));
  near(byKey.proportionate, 180000);
  near(byKey.nonPayable, 40000);
  near(byKey.copay, 56000);
});

test('IDENTITY holds across a wide sweep of bills and policies', () => {
  // Deterministic pseudo-random sweep so a failure is always reproducible.
  let seed = 20260817;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

  for (let i = 0; i < 600; i++) {
    const bill = {
      roomRent: Math.round(rnd() * 300000),
      nursingAndOT: Math.round(rnd() * 100000),
      professionalFees: Math.round(rnd() * 250000),
      diagnostics: Math.round(rnd() * 80000),
      pharmacyAndImplants: Math.round(rnd() * 300000),
      other: Math.round(rnd() * 30000),
      consumables: Math.round(rnd() * 60000),
    };
    const policy = {
      sumInsured: [200000, 500000, 1000000, 2500000][Math.floor(rnd() * 4)],
      roomRentCapType: ['none', 'percentOfSI', 'perDay'][Math.floor(rnd() * 3)],
      roomRentCapPct: [0.5, 1, 2][Math.floor(rnd() * 3)],
      roomRentCapPerDay: Math.round(rnd() * 12000),
      daysHospitalised: 1 + Math.floor(rnd() * 20),
      subLimit: rnd() < 0.4 ? Math.round(rnd() * 400000) : 0,
      deductible: rnd() < 0.4 ? Math.round(rnd() * 150000) : 0,
      copayPct: [0, 10, 20, 30][Math.floor(rnd() * 4)],
      consumablesCovered: rnd() < 0.5,
    };

    const s = settle(bill, policy);
    const attributed = s.losses.reduce((t, l) => t + l.amount, 0);

    near(s.payable + attributed, s.totalBill, 0.02);
    assert.ok(s.payable >= -1e-9, `negative payout on iteration ${i}`);
    assert.ok(s.payable <= s.totalBill + 1e-6, `paid more than the bill on iteration ${i}`);
    assert.ok(s.payable <= policy.sumInsured + 1e-6, `exceeded the sum insured on iteration ${i}`);
    assert.ok(s.losses.every((l) => l.amount > 0), 'a zero loss was reported as a cause');
  }
});

test('proportionate deduction cannot touch pharmacy, implants or diagnostics', () => {
  // Wildly over the room limit — the non-AME heads must still be paid in full.
  const s = settle(BILL, { ...POLICY, roomRentCapPct: 0.2, copayPct: 0 });
  assert.ok(s.ratio < 0.15, 'expected a severe proportionate cut');
  // Admissible must still contain the whole ₹1,90,000 of non-AME.
  near(s.admissible - s.ame * s.ratio, 190000);
});

test('a room within eligibility triggers no deduction at all', () => {
  const s = settle({ ...BILL, roomRent: 24000 }, POLICY); // ₹4,000/day
  assert.equal(s.exceedsCap, false);
  assert.equal(s.ratio, 1);
  assert.ok(!s.losses.some((l) => l.key === 'proportionate'));
});

test('no room cap means no deduction however expensive the room', () => {
  const s = settle(BILL, { ...POLICY, roomRentCapType: 'none' });
  assert.equal(s.ratio, 1);
  assert.equal(s.capPerDay, null);
  near(s.admissible, 460000); // 2,70,000 AME + 1,90,000 non-AME
});

test('a sub-limit overrides the sum insured', () => {
  const s = settle(BILL, { ...POLICY, roomRentCapType: 'none', copayPct: 0, subLimit: 150000 });
  near(s.payable, 150000);
  const byKey = Object.fromEntries(s.losses.map((l) => [l.key, l.amount]));
  near(byKey.subLimit, 460000 - 150000);
});

test('the deductible is taken before co-payment, not after', () => {
  const s = settle(BILL, { ...POLICY, roomRentCapType: 'none', deductible: 100000, copayPct: 10 });
  // admissible 4,60,000 -> less 1,00,000 -> 3,60,000 -> less 10% -> 3,24,000
  near(s.afterDeductible, 360000);
  near(s.payable, 324000);
});

test('the sum insured is a ceiling, and the excess is attributed to it', () => {
  const s = settle(BILL, { ...POLICY, roomRentCapType: 'none', copayPct: 0, sumInsured: 300000 });
  near(s.payable, 300000);
  const byKey = Object.fromEntries(s.losses.map((l) => [l.key, l.amount]));
  near(byKey.sumInsured, 160000); // 4,60,000 admissible less the 3,00,000 cap
});

test('a consumables rider pays the non-payable list in full', () => {
  const without = settle(BILL, POLICY);
  const wth = settle(BILL, { ...POLICY, consumablesCovered: true });
  assert.ok(wth.payable > without.payable);
  // 40,000 enters the claim, then survives the 20% co-pay.
  near(wth.payable - without.payable, 40000 * 0.8);
  assert.ok(!wth.losses.some((l) => l.key === 'nonPayable'));
});

test('room eligibility is derived correctly for each cap type', () => {
  assert.equal(roomEligibility({ roomRentCapType: 'none' }).capPerDay, null);
  near(roomEligibility({ roomRentCapType: 'percentOfSI', sumInsured: 500000, roomRentCapPct: 1 }).capPerDay, 5000);
  near(roomEligibility({ roomRentCapType: 'perDay', roomRentCapPerDay: 7500 }).capPerDay, 7500);
});

/* ---------- what would have helped ---------- */

test('the ranked fixes identify the room cap as the biggest single win', () => {
  const { rows, best } = improvements(BILL, POLICY);
  assert.equal(best.key, 'noRoomCap');
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i - 1].recovers >= rows[i].recovers, 'fixes are not ranked by recovery');
  }
  assert.ok(rows.every((r) => r.recovers > 0), 'a fix that recovers nothing was suggested');
  // Removing the cap restores the full AME, less the 20% co-pay.
  near(best.recovers, 180000 * 0.8);
});

test('inapplicable fixes are never suggested', () => {
  const clean = { ...POLICY, roomRentCapType: 'none', copayPct: 0, consumablesCovered: true };
  const { rows } = improvements(BILL, clean);
  assert.ok(!rows.some((r) => ['noRoomCap', 'noCopay', 'consumables'].includes(r.key)));
});

test('the cover gap shows how little of the headline number survives', () => {
  const g = coverGap(BILL, POLICY);
  assert.equal(g.believedCover, 500000);
  near(g.actualPayout, 224000);
  near(g.effectiveCoverPct, 44.8, 0.01);
  assert.ok(g.fullCoverPayout > g.actualPayout);
});

/* ---------- the decoder ---------- */

test('clauses are bound to the reader’s own numbers and ranked by damage', () => {
  const s = settle(BILL, POLICY);
  const decoded = decode(s);
  assert.equal(decoded.length, CLAUSES.length);
  const top = decoded[0];
  assert.equal(top.key, 'proportionate');
  near(top.costYou, 180000);
  assert.equal(top.bit, true);
  // Clauses with no monetary hook still appear, just without a figure.
  const moratorium = decoded.find((c) => c.key === 'moratorium');
  assert.equal(moratorium.costYou, null);
  assert.equal(moratorium.bit, false);
});

test('the decoder survives being handed nothing', () => {
  assert.equal(decode(null).length, CLAUSES.length);
  assert.equal(decode({}).length, CLAUSES.length);
});

test('the shipped defaults produce a coherent settlement', () => {
  const s = settle(DEFAULT_BILL, DEFAULT_POLICY);
  assert.ok(s.payable > 0 && s.payable < s.totalBill);
  near(s.payable + s.losses.reduce((t, l) => t + l.amount, 0), s.totalBill);
});
