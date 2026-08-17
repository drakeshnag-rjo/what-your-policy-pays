// The clauses that actually decide claims, in the language they are written in
// and the language they mean.
//
// This is deliberately a short list. A policy wording runs to forty pages, but
// the overwhelming majority of Indian indemnity claims are shaped by these ten
// terms. Each one is tied to a figure the settlement engine computes, so the
// explanation carries a rupee amount from the reader's own numbers rather than
// a worked example about somebody else.

export const CLAUSES = [
  {
    key: 'proportionate',
    term: 'Proportionate deduction',
    lossKey: 'proportionate',
    saysWhat:
      '"If the Insured Person is admitted in a room category higher than the eligible category, the Associated Medical Expenses shall be payable in the same proportion as the eligible room rent bears to the actual room rent."',
    meansWhat:
      'Take a room dearer than your entitlement and the insurer does not merely cap the room — it pays the same reduced percentage of the nursing, theatre and doctors’ fees as well.',
    watchFor:
      'It cannot touch pharmacy, implants, medical devices or diagnostics: IRDAI bars those from the definition of Associated Medical Expenses. Anyone telling you the whole bill is cut proportionately is wrong.',
  },
  {
    key: 'roomCap',
    term: 'Room rent limit / eligibility',
    lossKey: null,
    saysWhat:
      '"Room rent up to 1% of the Sum Insured per day, and ICU charges up to 2% of the Sum Insured per day."',
    meansWhat:
      'On a ₹5 lakh policy that is ₹5,000 a day. A private room in a metro hospital routinely costs more, and the moment it does, the clause above engages.',
    watchFor:
      'This single line does more damage to Indian claims than any exclusion. It is the first thing to check, and the first thing worth paying more premium to remove.',
  },
  {
    key: 'copay',
    term: 'Co-payment',
    lossKey: 'copay',
    saysWhat:
      '"The Insured Person shall bear a co-payment of 20% of each and every admissible claim."',
    meansWhat:
      'A fixed share of every claim is yours, forever, no matter how large the claim or how long you have held the policy.',
    watchFor:
      'It is applied after the deductions above, not to the original bill — which makes it easy to underestimate. Zone-based and senior-citizen co-pays often stack on top.',
  },
  {
    key: 'subLimit',
    term: 'Sub-limit',
    lossKey: 'subLimit',
    saysWhat:
      '"Payment for the listed procedure shall not exceed the limit specified in the Schedule, irrespective of the Sum Insured."',
    meansWhat:
      'Certain procedures — cataract, knee replacement, and similar — carry their own ceiling. Your ₹10 lakh cover is irrelevant if the procedure is capped at ₹1.5 lakh.',
    watchFor:
      'Sub-limits are listed in the Schedule, not the wording, so they are easy to miss when comparing quotes.',
  },
  {
    key: 'nonPayable',
    term: 'Non-payable items / consumables',
    lossKey: 'nonPayable',
    saysWhat:
      '"Expenses on items listed in the Annexure of Non-Medical Items are not payable."',
    meansWhat:
      'Gloves, syringes, masks, PPE, cotton, and a long standardised list are excluded. On a large surgery this is commonly 5–15% of the bill.',
    watchFor:
      'A consumables rider typically adds around 8–10% to the premium and removes what is often the single largest deduction in a claim.',
  },
  {
    key: 'deductible',
    term: 'Deductible',
    lossKey: 'deductible',
    saysWhat:
      '"The Company shall not be liable for the amount of the Deductible stated in the Schedule in respect of each claim."',
    meansWhat: 'A fixed first slice of every claim is yours before the policy responds at all.',
    watchFor:
      'Common in top-up and super top-up plans, where a low premium is bought with a high deductible. That is a fair trade only if you know it is there.',
  },
  {
    key: 'sumInsured',
    term: 'Sum insured',
    lossKey: 'sumInsured',
    saysWhat: '"The maximum liability of the Company in respect of the Policy Period."',
    meansWhat:
      'The ceiling — not the payout. The number on the certificate is what the policy will never exceed, not what it will pay.',
    watchFor:
      'Restore or refill benefits usually apply only to a different illness, or only once the sum insured is fully exhausted. Read which.',
  },
  {
    key: 'ped',
    term: 'Pre-existing disease',
    lossKey: null,
    saysWhat:
      '"Expenses related to the treatment of a Pre-Existing Disease and its direct complications shall be excluded until the expiry of the stated months of continuous coverage."',
    meansWhat:
      'Anything you had, or were treated for, before the policy started is excluded until that clock runs out.',
    watchFor:
      'Since 1 April 2024 this cannot exceed 36 months. A wording still saying 48 months is worth raising with your insurer.',
  },
  {
    key: 'specific',
    term: 'Specific illness waiting period',
    lossKey: null,
    saysWhat:
      '"Expenses related to the treatment of the listed conditions shall be excluded until the expiry of 24 months of continuous coverage."',
    meansWhat:
      'A named list — cataract, hernia, piles, knee replacement, and others — is excluded for the first two years even if you have never had the condition.',
    watchFor:
      'This applies to healthy buyers too. It is not the same clause as pre-existing disease, and the two run separately.',
  },
  {
    key: 'moratorium',
    term: 'Moratorium period',
    lossKey: null,
    saysWhat:
      '"After sixty months of continuous coverage, no policy shall be contestable on grounds of non-disclosure or misrepresentation, except on grounds of established fraud."',
    meansWhat:
      'Once five years are up, the insurer can no longer reject a claim by arguing you failed to mention something when you bought the policy.',
    watchFor:
      'It is not blanket cover. Exclusions still apply, and an unexpired waiting period still runs. This is the most misread of the 2024 changes.',
  },
];

/**
 * Bind the clause list to a settled claim, so each explanation carries the
 * reader's own number and the list can be ordered by what actually cost them.
 */
export function decode(settlement) {
  const byKey = Object.fromEntries((settlement?.losses ?? []).map((l) => [l.key, l.amount]));
  return CLAUSES.map((clause) => ({
    ...clause,
    costYou: clause.lossKey ? byKey[clause.lossKey] ?? 0 : null,
    bit: clause.lossKey ? (byKey[clause.lossKey] ?? 0) > 0 : false,
  })).sort((a, b) => (b.costYou ?? -1) - (a.costYou ?? -1));
}
