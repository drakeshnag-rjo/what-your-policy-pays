// Waiting periods and the moratorium.
//
// Verified 2026-08:
//  - IRDAI (Insurance Products) Regulations 2024, in force 1 April 2024, cap the
//    pre-existing disease waiting period at 36 months, down from 48.
//  - The Master Circular of 29 May 2024 cut the moratorium from 96 months to 60.
//    After 60 months of continuous cover an insurer cannot repudiate a claim for
//    non-disclosure or misrepresentation, except on proven fraud.
//  - Those are two different protections. The moratorium does NOT shorten a
//    waiting period that has not yet run, and it does not override an exclusion.
//    Conflating them is the single most common misreading of the 2024 rules.

export const IRDAI_LIMITS = {
  initialWaitingDays: 30,
  pedMaxMonths: 36,
  moratoriumMonths: 60,
  effectiveFrom: '2024-04-01',
};

export function toDate(value) {
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function isoDate(date) {
  return toDate(date).toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86400000);
}

export function addDays(date, days) {
  const out = new Date(toDate(date).getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

/** Month arithmetic that does not overflow: 31 Jan + 1 month is 28/29 Feb. */
export function addMonths(date, months) {
  const d = toDate(date);
  const day = d.getUTCDate();
  const anchor = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDayOfTarget = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0),
  ).getUTCDate();
  anchor.setUTCDate(Math.min(day, lastDayOfTarget));
  return anchor;
}

/**
 * When each waiting period actually ends.
 *
 * A PED waiting period longer than 36 months is flagged rather than silently
 * accepted — since 1 April 2024 it cannot lawfully be imposed, and a policy
 * document still stating 48 months is worth querying with the insurer.
 */
export function waitingTimeline({
  policyStartDate,
  asOfDate,
  initialWaitingDays = IRDAI_LIMITS.initialWaitingDays,
  specificDiseaseMonths = 24,
  pedMonths = 36,
  maternityMonths = 24,
  hasMaternityCover = false,
}) {
  const cappedPed = Math.min(pedMonths, IRDAI_LIMITS.pedMaxMonths);
  const pedExceedsCap = pedMonths > IRDAI_LIMITS.pedMaxMonths;

  const entries = [
    {
      key: 'initial',
      label: 'Initial waiting period',
      detail: 'Nothing but accidental injury is covered.',
      availableFrom: addDays(policyStartDate, initialWaitingDays),
      term: `${initialWaitingDays} days`,
    },
    {
      key: 'specific',
      label: 'Specific illnesses',
      detail: 'Cataract, hernia, piles, knee replacement and similar listed conditions.',
      availableFrom: addMonths(policyStartDate, specificDiseaseMonths),
      term: `${specificDiseaseMonths} months`,
    },
    {
      key: 'ped',
      label: 'Pre-existing diseases',
      detail: 'Anything you had, or were treated for, before the policy began.',
      availableFrom: addMonths(policyStartDate, cappedPed),
      term: `${cappedPed} months`,
      flag: pedExceedsCap
        ? `Your policy states ${pedMonths} months. Since 1 April 2024 the cap is ${IRDAI_LIMITS.pedMaxMonths} months — worth querying with your insurer.`
        : null,
    },
  ];

  if (hasMaternityCover) {
    entries.push({
      key: 'maternity',
      label: 'Maternity',
      detail: 'Childbirth and related claims.',
      availableFrom: addMonths(policyStartDate, maternityMonths),
      term: `${maternityMonths} months`,
    });
  }

  return entries.map((e) => {
    const daysRemaining = daysBetween(asOfDate, e.availableFrom);
    return {
      ...e,
      availableFromIso: isoDate(e.availableFrom),
      cleared: daysRemaining <= 0,
      daysRemaining: Math.max(0, daysRemaining),
    };
  });
}

/**
 * The moratorium, and what it does not do.
 *
 * After 60 months of continuous cover the insurer loses the right to contest a
 * claim on grounds of non-disclosure or misrepresentation. It does not turn an
 * excluded treatment into a covered one, and it does not end an unexpired
 * waiting period.
 */
export function moratoriumStatus({ policyStartDate, asOfDate }) {
  const availableFrom = addMonths(policyStartDate, IRDAI_LIMITS.moratoriumMonths);
  const daysRemaining = daysBetween(asOfDate, availableFrom);
  return {
    months: IRDAI_LIMITS.moratoriumMonths,
    availableFrom,
    availableFromIso: isoDate(availableFrom),
    cleared: daysRemaining <= 0,
    daysRemaining: Math.max(0, daysRemaining),
    protects: 'The insurer can no longer reject a claim by arguing you failed to disclose something, unless it proves fraud.',
    doesNotProtect: 'It does not cover an excluded treatment, and it does not end a waiting period that is still running.',
  };
}

/** Would a claim for this kind of condition be paid today? */
export function claimOutlook({ conditionType = 'illness', policyStartDate, asOfDate, ...rest }) {
  const timeline = waitingTimeline({ policyStartDate, asOfDate, ...rest });
  const byKey = Object.fromEntries(timeline.map((t) => [t.key, t]));

  const gates = { accident: [], illness: ['initial'], specific: ['initial', 'specific'], ped: ['initial', 'ped'], maternity: ['initial', 'maternity'] };
  const relevant = (gates[conditionType] || ['initial']).map((k) => byKey[k]).filter(Boolean);
  const blocking = relevant.filter((t) => !t.cleared);

  return {
    conditionType,
    covered: blocking.length === 0,
    blocking,
    clearsOn: blocking.length
      ? blocking.reduce((latest, t) => (t.daysRemaining > latest.daysRemaining ? t : latest)).availableFromIso
      : null,
    timeline,
  };
}
