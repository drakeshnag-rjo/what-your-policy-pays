// Worked scenario. Run: node scripts/demo.js
import { settle, improvements, coverGap } from '../src/claim.js';
import { decode } from '../src/clauses.js';
import { waitingTimeline, moratoriumStatus, claimOutlook } from '../src/waiting.js';

const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const lakh = (n) => `₹${(n / 100000).toFixed(2)}L`;

const bill = {
  roomRent: 90000, // 6 days at ₹15,000 — a private room in a metro hospital
  nursingAndOT: 60000,
  professionalFees: 120000,
  diagnostics: 45000,
  pharmacyAndImplants: 130000,
  other: 15000,
  consumables: 40000,
};

const policy = {
  sumInsured: 500000,
  roomRentCapType: 'percentOfSI',
  roomRentCapPct: 1,
  daysHospitalised: 6,
  subLimit: 0,
  deductible: 0,
  copayPct: 20,
  consumablesCovered: false,
};

const s = settle(bill, policy);

console.log('=== ₹5,00,000 hospital bill · ₹5,00,000 "cover" · 1% room limit · 20% co-pay ===\n');
console.log('You believe you are covered for', lakh(policy.sumInsured));
console.log('The bill is                     ', lakh(s.totalBill));
console.log('The insurer pays                ', lakh(s.payable));
console.log('You pay                         ', lakh(s.outOfPocket));
console.log('Your policy met                 ', (s.settlementRatio * 100).toFixed(1) + '% of the bill');

console.log('\n--- Where the other', lakh(s.outOfPocket), 'went ---');
for (const l of s.losses) {
  console.log(' ', l.label.padEnd(34), inr(l.amount).padStart(11));
}
console.log('  ' + '-'.repeat(46));
console.log(' ', 'attributed'.padEnd(34), inr(s.losses.reduce((t, l) => t + l.amount, 0)).padStart(11));

console.log('\n--- The room clause, in detail ---');
console.log('Room taken        ', inr(s.actualRoomPerDay) + '/day');
console.log('You were entitled ', inr(s.capPerDay) + '/day  (' + s.capBasis + ')');
console.log('So the insurer pays', (s.ratio * 100).toFixed(0) + '% of room, nursing, theatre and doctors’ fees');
console.log('But pharmacy, implants and diagnostics are paid in FULL —', inr(s.nonAmePayable));
console.log('  (IRDAI bars them from "Associated Medical Expenses")');

console.log('\n--- What single change would have helped most? ---');
const imp = improvements(bill, policy);
for (const r of imp.rows) {
  console.log(' ', r.label.padEnd(38), 'recovers', inr(r.recovers).padStart(11),
              '-> pays', (r.newSettlementRatio * 100).toFixed(0) + '%');
}

const gap = coverGap(bill, policy);
console.log('\nOf the', lakh(gap.believedCover), 'you thought you had,',
            gap.effectiveCoverPct.toFixed(1) + '% actually reached this claim.');

console.log('\n--- The clauses that did the damage ---');
for (const c of decode(s).filter((c) => c.bit)) {
  console.log('\n *', c.term, c.costYou != null ? `— cost you ${inr(c.costYou)}` : '');
  console.log('   means:', c.meansWhat);
}

console.log('\n\n--- Waiting periods, policy bought 2024-04-01, today 2026-08-17 ---');
for (const w of waitingTimeline({ policyStartDate: '2024-04-01', asOfDate: '2026-08-17', pedMonths: 48 })) {
  console.log(' ', w.label.padEnd(26), w.availableFromIso,
              w.cleared ? 'cleared' : `${w.daysRemaining} days to go`);
  if (w.flag) console.log('    !', w.flag);
}
const m = moratoriumStatus({ policyStartDate: '2024-04-01', asOfDate: '2026-08-17' });
console.log(' ', 'Moratorium (60 months)'.padEnd(26), m.availableFromIso,
            m.cleared ? 'cleared' : `${m.daysRemaining} days to go`);
console.log('    but:', m.doesNotProtect);

const ped = claimOutlook({ conditionType: 'ped', policyStartDate: '2024-04-01', asOfDate: '2026-08-17' });
console.log('\nA claim for a pre-existing condition today:', ped.covered ? 'covered' : `NOT covered until ${ped.clearsOn}`);
