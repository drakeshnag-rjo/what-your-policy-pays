// The claim settlement waterfall for an Indian indemnity health policy.
//
// This module does not read your policy document and does not guess at your
// cover. You supply the structural terms; it computes the arithmetic those
// terms imply on a given hospital bill. Every rupee that fails to reach you is
// attributed to the clause that took it, and those attributions sum exactly to
// the shortfall.
//
// Verified 2026-08:
//  - Proportionate deduction applies ONLY to "Associated Medical Expenses"
//    (room, nursing, operation theatre, and the fees of the surgeon,
//    anaesthetist, consultants and medical practitioners). IRDAI bars insurers
//    from including pharmacy, implants, medical devices and diagnostics in AME,
//    so a large slice of a real bill is paid in full regardless of your room.
//  - Consumables (gloves, syringes, PPE, and the rest of the standardised
//    non-payable annexure) are excluded unless a consumables rider is held, and
//    run to roughly 5-15% of a hospital bill.

/** Heads of a hospital bill, split the way a claim is actually assessed. */
export const BILL_HEADS = [
  { key: 'roomRent', label: 'Room / ICU charges', ame: true },
  { key: 'nursingAndOT', label: 'Nursing & operation theatre', ame: true },
  { key: 'professionalFees', label: 'Surgeon, anaesthetist, consultants', ame: true },
  { key: 'diagnostics', label: 'Diagnostics & investigations', ame: false },
  { key: 'pharmacyAndImplants', label: 'Pharmacy, implants & devices', ame: false },
  { key: 'other', label: 'Ambulance & other admissible', ame: false },
  { key: 'consumables', label: 'Consumables & non-payable items', ame: false, nonPayable: true },
];

export const DEFAULT_BILL = {
  roomRent: 90000,
  nursingAndOT: 60000,
  professionalFees: 120000,
  diagnostics: 45000,
  pharmacyAndImplants: 130000,
  other: 15000,
  consumables: 40000,
};

export const DEFAULT_POLICY = {
  sumInsured: 500000,
  roomRentCapType: 'percentOfSI', // 'none' | 'percentOfSI' | 'perDay'
  roomRentCapPct: 1,
  roomRentCapPerDay: 5000,
  daysHospitalised: 6,
  subLimit: 0, // procedure cap; 0 means none
  deductible: 0,
  copayPct: 20,
  consumablesCovered: false,
};

const sum = (obj, keys) => keys.reduce((t, k) => t + (Number(obj[k]) || 0), 0);

const AME_KEYS = BILL_HEADS.filter((h) => h.ame).map((h) => h.key);
const NON_AME_PAYABLE_KEYS = BILL_HEADS.filter((h) => !h.ame && !h.nonPayable).map((h) => h.key);

/** Room rent you are entitled to per day, and whether a cap applies at all. */
export function roomEligibility(policy) {
  if (policy.roomRentCapType === 'none') return { capPerDay: null, basis: 'no room rent cap' };
  if (policy.roomRentCapType === 'perDay') {
    return {
      capPerDay: Math.max(0, policy.roomRentCapPerDay || 0),
      basis: 'fixed daily limit',
    };
  }
  const cap = (policy.sumInsured * (policy.roomRentCapPct || 0)) / 100;
  return { capPerDay: Math.max(0, cap), basis: `${policy.roomRentCapPct}% of sum insured per day` };
}

/**
 * Settle a claim.
 *
 * Order matters and is stated rather than assumed: non-payables come out first,
 * then the proportionate deduction on AME, then any procedure sub-limit, then
 * the deductible, then co-payment on what survives, and finally the sum insured
 * ceiling.
 */
export function settle(bill = DEFAULT_BILL, policy = DEFAULT_POLICY) {
  const totalBill = BILL_HEADS.reduce((t, h) => t + (Number(bill[h.key]) || 0), 0);

  const ame = sum(bill, AME_KEYS);
  const nonAmePayable = sum(bill, NON_AME_PAYABLE_KEYS);
  const consumables = Number(bill.consumables) || 0;

  // 1. Non-payable items never enter the claim unless a rider covers them.
  const consumablesAllowed = policy.consumablesCovered ? consumables : 0;
  const lossNonPayable = consumables - consumablesAllowed;

  // 2. Proportionate deduction — AME only.
  const days = Math.max(1, policy.daysHospitalised || 1);
  const { capPerDay, basis } = roomEligibility(policy);
  const actualRoomPerDay = (Number(bill.roomRent) || 0) / days;
  const exceedsCap = capPerDay != null && capPerDay > 0 && actualRoomPerDay > capPerDay;
  const ratio = exceedsCap ? capPerDay / actualRoomPerDay : 1;

  const ameAllowed = ame * ratio;
  const lossProportionate = ame - ameAllowed;

  // 3. Procedure sub-limit.
  const admissibleBeforeSubLimit = ameAllowed + nonAmePayable + consumablesAllowed;
  const admissible = policy.subLimit > 0
    ? Math.min(admissibleBeforeSubLimit, policy.subLimit)
    : admissibleBeforeSubLimit;
  const lossSubLimit = admissibleBeforeSubLimit - admissible;

  // 4. Deductible.
  const afterDeductible = Math.max(0, admissible - (policy.deductible || 0));
  const lossDeductible = admissible - afterDeductible;

  // 5. Co-payment on what is left.
  const lossCopay = afterDeductible * ((policy.copayPct || 0) / 100);
  const beforeSumInsuredCap = afterDeductible - lossCopay;

  // 6. Sum insured ceiling.
  const payable = Math.min(beforeSumInsuredCap, policy.sumInsured);
  const lossSumInsured = beforeSumInsuredCap - payable;

  const outOfPocket = totalBill - payable;

  const losses = [
    { key: 'nonPayable', label: 'Consumables & non-payable items', amount: lossNonPayable,
      because: 'On the standardised non-payable list, and no consumables rider is held.' },
    { key: 'proportionate', label: 'Proportionate deduction', amount: lossProportionate,
      because: exceedsCap
        ? `Room cost ₹${Math.round(actualRoomPerDay)}/day against an eligibility of ₹${Math.round(capPerDay)}/day (${basis}), so associated medical expenses are paid at ${(ratio * 100).toFixed(0)}%.`
        : 'Room was within eligibility, so nothing was deducted.' },
    { key: 'subLimit', label: 'Procedure sub-limit', amount: lossSubLimit,
      because: policy.subLimit > 0 ? `The claim was capped at the ₹${policy.subLimit.toLocaleString('en-IN')} sub-limit for this procedure.` : 'No sub-limit applies.' },
    { key: 'deductible', label: 'Deductible', amount: lossDeductible,
      because: 'Borne by you before the policy responds.' },
    { key: 'copay', label: 'Co-payment', amount: lossCopay,
      because: `${policy.copayPct || 0}% of the admissible amount is your share under the policy.` },
    { key: 'sumInsured', label: 'Above the sum insured', amount: lossSumInsured,
      because: 'The claim exceeded the cover you bought.' },
  ].filter((l) => l.amount > 0.005).sort((a, b) => b.amount - a.amount);

  return {
    bill,
    policy,
    totalBill,
    ame,
    nonAmePayable,
    consumables,
    capPerDay,
    capBasis: basis,
    actualRoomPerDay,
    exceedsCap,
    ratio,
    admissibleBeforeSubLimit,
    admissible,
    afterDeductible,
    beforeSumInsuredCap,
    payable,
    outOfPocket,
    // What fraction of the bill the policy actually met.
    settlementRatio: totalBill > 0 ? payable / totalBill : 0,
    losses,
    totalLoss: outOfPocket,
  };
}

/**
 * The honest question a policyholder wants answered: which single change to my
 * policy would have recovered the most money on this bill?
 *
 * Each candidate re-runs the whole waterfall with exactly one term neutralised,
 * so the figures are comparable and none of them double-count.
 */
export function improvements(bill = DEFAULT_BILL, policy = DEFAULT_POLICY) {
  const base = settle(bill, policy);

  const candidates = [
    { key: 'noRoomCap', label: 'A policy with no room rent cap',
      change: { roomRentCapType: 'none' },
      applicable: base.exceedsCap },
    { key: 'consumables', label: 'Adding a consumables rider',
      change: { consumablesCovered: true },
      applicable: !policy.consumablesCovered && (Number(bill.consumables) || 0) > 0 },
    { key: 'noCopay', label: 'A policy with no co-payment',
      change: { copayPct: 0 },
      applicable: (policy.copayPct || 0) > 0 },
    { key: 'noSubLimit', label: 'A policy with no procedure sub-limit',
      change: { subLimit: 0 },
      applicable: (policy.subLimit || 0) > 0 },
    { key: 'noDeductible', label: 'A policy with no deductible',
      change: { deductible: 0 },
      applicable: (policy.deductible || 0) > 0 },
    { key: 'biggerCover', label: 'A larger sum insured',
      change: { sumInsured: Math.max(policy.sumInsured, Math.ceil(base.totalBill / 100000) * 100000) },
      applicable: base.beforeSumInsuredCap > policy.sumInsured },
  ];

  const rows = candidates
    .filter((c) => c.applicable)
    .map((c) => {
      const improved = settle(bill, { ...policy, ...c.change });
      return {
        key: c.key,
        label: c.label,
        recovers: improved.payable - base.payable,
        newPayable: improved.payable,
        newSettlementRatio: improved.settlementRatio,
      };
    })
    .filter((r) => r.recovers > 0.005)
    .sort((a, b) => b.recovers - a.recovers);

  return { base, rows, best: rows[0] ?? null };
}

/**
 * The sentence people think they bought, against the one they did.
 * Returns the sum insured you would have needed for this bill to be met in full.
 */
export function coverGap(bill = DEFAULT_BILL, policy = DEFAULT_POLICY) {
  const base = settle(bill, policy);
  const perfect = settle(bill, {
    ...policy,
    roomRentCapType: 'none',
    copayPct: 0,
    deductible: 0,
    subLimit: 0,
    consumablesCovered: true,
    sumInsured: Math.max(policy.sumInsured, base.totalBill),
  });
  return {
    believedCover: policy.sumInsured,
    actualPayout: base.payable,
    fullCoverPayout: perfect.payable,
    // How much of the headline number survived contact with the clauses.
    effectiveCoverPct: policy.sumInsured > 0 ? (base.payable / policy.sumInsured) * 100 : 0,
  };
}
