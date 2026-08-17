# What Your Policy Actually Pays

The number on your health insurance certificate is a ceiling, not a payout. This works
out the difference.

**→ [Use it live](https://drakeshnag-rjo.github.io/what-your-policy-pays/)** &nbsp;·&nbsp;
no install, no sign-up, nothing leaves your browser.

Built against a problem listed on
[Razorpay's Fix My Itch](https://razorpay.com/m/fix-my-itch/):

> **"Why don't people understand the insurance policies they buy?"** — FinTech, Itch Score **82**
>
> *Policyholders make uninformed decisions because insurance documents are written in
> legal and technical language, obscuring exclusions and conditions that directly affect
> claim outcomes.*

## What this deliberately is not

The obvious build is "paste your policy and an AI explains it." This is not that, on
purpose. A static page has no model at runtime, and a confident guess about somebody's
actual coverage is the kind of wrong that costs a family a hospital bill.

The honest version turns out to be more useful anyway. Indian claim outcomes are decided
by a handful of **structural clauses that are pure arithmetic**. You supply the terms
from your own schedule; this computes exactly what they imply, and traces every missing
rupee to the clause that took it.

## The finding

A ₹5,00,000 policy against a ₹5,00,000 hospital bill, on terms that are entirely
ordinary — 1% room rent limit, 20% co-payment, no consumables rider:

| | |
|---|---|
| You believe you are covered for | **₹5,00,000** |
| The insurer pays | **₹2,24,000** |
| You pay | **₹2,76,000** |
| Share of the bill met | **44.8%** |

Where the other ₹2.76 lakh went:

| Clause | Took |
|---|---|
| Proportionate deduction | ₹1,80,000 |
| Co-payment | ₹56,000 |
| Consumables & non-payable items | ₹40,000 |

**The proportionate deduction is the one nobody sees coming.** A ₹15,000 room against a
₹5,000 entitlement does not merely cap the room — the insurer pays that same 33% of the
nursing, theatre and doctors' fees as well.

**And the correction most explainers get wrong:** it cannot touch everything. IRDAI bars
pharmacy, implants, medical devices and diagnostics from the definition of *Associated
Medical Expenses*, so ₹1,90,000 of that bill is paid in full whatever room you took.
Sources that slash the entire bill proportionately are overstating the damage.

## What it does

- Settles a claim through the real waterfall: non-payables, then proportionate deduction
  on Associated Medical Expenses only, then any procedure sub-limit, then the deductible,
  then co-payment, then the sum insured ceiling.
- Attributes every rupee of the shortfall to the clause that took it — and those
  attributions sum **exactly** to the difference between the bill and the payout.
- Ranks what one change to your policy would have recovered the most, each figure
  computed by re-running the whole settlement with exactly one term altered.
- Maps waiting periods to real dates, and **flags a wording that is no longer lawful** —
  a pre-existing disease period above 36 months cannot be imposed since 1 April 2024.
- Separates the moratorium from the waiting periods, which is the most misread part of
  the 2024 rules.
- Decodes the ten clauses that actually decide claims, each quoted in the language it is
  written in, then translated, then priced against your own numbers.

## Layout

```
src/claim.js       The settlement waterfall and loss attribution. No dependencies.
src/waiting.js     Waiting periods, the 36-month PED cap, the 60-month moratorium.
src/clauses.js     The ten clauses that decide claims, bound to your figures.
web/index.html     The app. Reads the engine from the same scope.
build.js           Inlines src/ into a single self-contained docs/index.html.
docs/index.html    The built app — one file, no dependencies. Served by Pages.
test/              45 tests, node:test, no dependencies.
scripts/demo.js    Prints a worked scenario to the terminal.
```

## Running it

```sh
node --test "test/*.test.js"   # 45 tests
node build.js                  # -> docs/index.html
node scripts/demo.js           # worked example
```

## How the tests are written

Nothing asserts against the engine's own output:

- **An exact identity, swept randomly.** The payout plus every attributed loss must equal
  the total bill to the paisa. That is checked on the worked example and then across 600
  deterministically generated bill-and-policy combinations, so no ordering of clauses can
  silently lose or double-count money.
- **Hand-computed values.** ₹2,70,000 of associated expenses at a one-third room ratio is
  ₹90,000; plus ₹1,90,000 of untouchable non-AME is ₹2,80,000 admissible; less 20%
  co-payment is ₹2,24,000. Every figure in the worked example is derived in the test
  comments before the engine is asked.
- **Boundaries and orderings.** That a sub-limit overrides the sum insured, that the
  deductible is taken before co-payment and not after, and that the proportionate
  deduction leaves pharmacy and diagnostics untouched however severe the room overage.
- **The page is executed.** `test/ui.test.js` builds the bundle, runs the page's script
  against a minimal DOM, and asserts the cells are populated, that no colour is defined
  only inside a media query, and that nothing external is referenced.

## Sources

Verified August 2026: IRDAI's 2020 guidelines on room rent and the definition of
Associated Medical Expenses, which exclude pharmacy, implants, medical devices and
diagnostics; the IRDAI (Insurance Products) Regulations 2024, in force 1 April 2024,
capping the pre-existing disease waiting period at 36 months; the Master Circular of
29 May 2024 reducing the moratorium from 96 months to 60; and IRDAI's standardised
annexure of non-payable items, which commonly runs to 5–15% of a hospital bill.

## Limits

Wordings vary. Some insurers apply co-payment before the deductible, and some exclude ICU
charges from Associated Medical Expenses; either changes the result. Restore and
no-claim-bonus benefits are not modelled. This is a calculator, not insurance advice —
check the figures against your own schedule before relying on them.
