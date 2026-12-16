# How it works

The scheme's rules as the code embodies them. Two obligations follow: **every rule names the instrument that makes it**, and **every departure names itself** — with what it costs and who it hits. A simplification a reader cannot see is indistinguishable from an error.

The instruments are inventoried, with links and archived copies, in [`source-archive.md`](source-archive.md). Where two documents disagree the one that ENACTS the figure wins and the other is kept as a check — which is why the Orders set the rate and the valuation report is read beside them rather than instead. A few are marked **not archived**: a gap recorded rather than papered over, since a rule whose instrument nobody kept is a rule on trust.

For what is exported and what each name means, see [`api.md`](api.md).

## Scope

**Covered.** The 2015 CARE section, for a member whose pension is built from pensionable pay: accrual at 1/54, revaluation in service and in deferment, early and late retirement factors, commutation with the HMRC cap, and the price of buying additional pension (`additional-pension.ts`). The 1995 and 2008 Sections on final salary, held one or both, with [gaps in service](#gaps-in-service) inside them or after them, and the McCloud remedy window valued on either basis, for a member drawing every section on one day or each on its own, or taking [partial retirement](#partial-retirement) ([`memberBenefits`](#a-members-benefits-across-sections)), and each tax year's [pension input](#a-years-pension-input) across them. The earliest age a member can draw ([minimum pension age](#minimum-pension-age)).

**Not covered.** Practitioner accrual, which is earnings-based rather than salary-based; additional pension held as part of a member's benefits, AVCs, ill health, death and survivor benefits; the annual allowance charge, its taper and carry forward, and lifetime-allowance tax. A figure that comes back doesn't flag any of these as missing, so a caller has to say so.

**Refused by name.** `memberBenefits` and its methods throw `BenefitNotModelled` for these rather than price them on an assumption. Beside each code, `NOT_MODELLED` in `src/errors.ts` names the issue tracking it or the condition that lifts it.

| `code` | What is refused |
| --- | --- |
| `final-pay-breaks` | [Two or more gaps of 12 months](#final-pay-across-a-gap) in a 2008 Section member's service |
| `two-2015-pots` | A statement or a partial retirement for a member with [two 2015 Section pots](#the-2015-section-across-a-gap) |
| `moved-to-2008-within-five-years` | [The 2008 Section joined](#gaps-in-service) less than five years after the 1995 |
| `remedy-after-legacy-draw` | [Coming back](#what-happens-next) inside the remedy period, after drawing the section the remedy years would go on |
| `rejoined-after-2015-draw` | [Coming back](#what-happens-next) after drawing the 2015 Section |
| `under-two-years-service` | [A pension that needs two years' qualifying service](#two-years-qualifying-service), for someone without it |
| `statement-before-rollback` | A statement from before 1 October 2023 for a member with a [remedy window](#a-members-benefits-across-sections) ([#20](https://github.com/casomoltd/nhs-pay/issues/20)) |
| `part-time-legacy-service` | [Part-time pay](#a-members-pay-in-every-scheme-year) with 1995 or 2008 Section service ([#26](https://github.com/casomoltd/nhs-pay/issues/26)) |

## Definitions and key dates

**The cycle is the scheme's own: 1 April to 31 March**, the same one an Annual Benefit Statement closes on. A row is named by the year it ENDS, so `schemeYearEnd: 2025` is the year running 1 April 2024 to 31 March 2025 — exactly the period a statement marked *Updated To 31/03/2025* reports. Seed a ledger with that statement and its figure lands on that row's close untouched.

| Helper | Answers |
| ------ | ------- |
| `schemeYearEndFor(date)` | which scheme year a date falls in |
| `schemeYearClosedBy(date)` | which scheme year had already ended |
| `schemeYearStartDate(n)` | 1 April opening scheme year `n` |
| `schemeYearEndDate(n)` | 31 March closing scheme year `n` |

**A scheme year is a `SchemeYearEnd`, not a bare number.** paye-calc names a tax year by the year its 5 April falls in, a `TaxYearEnd`: 2026 is a scheme year ending 31 March 2026 and a tax year ending 5 April 2026, and taking one for the other moves every date by five days. Each is branded, so passing one where the other is meant does not compile. `schemeYearEnd(n)` mints one from a number; the helpers above return one.

**The uplift is labelled by the year it follows, not the year it opens.** The Order labelled 2025 is applied on 6 April 2025 — the day after scheme year 2025 closed — so it opens scheme year **2026** and revalues everything banked up to 31 March 2025. That off-by-one is the scheme's naming, not the library's, and it is why a statement dated 31 March does NOT yet include that April's increase.

The application date moved: **1 April through 2022, 6 April from 2023**, which the NHS scheme did to manage the annual-allowance interaction. It is not the Order's commencement date and not the Pensions Increase date — three different dates, and the table records the one the member's pot actually moves on.

Each year is one row and the recurrence is uniform: `closing = [opening × (1 + uplift) + earned - withdrawn] × (1 + leaver adjustment)`. What a [partial retirement](#partial-retirement) withdrew is nought in any other year, and the adjustment is nought on every row but the one the member leaves in. The pot is revalued **first** and the year's slice added after, so a slice earns no revaluation in the year it is earned. Rows are frozen at construction: the ledger is a read model, rebuilt from source on every call.

Where a rate came from lives on the CPI table — `CpiEntry.si` is the Order that set it, or `null` where it is the caller's assumption — and nowhere else. On a row priced by `createPrices` it is always `null`; on one priced by `createPublishedPrices` it names the Order for every year the record covers.

Every figure the model turns on, with the name the code holds it under and the instrument it comes from.

| The rule | What it is | The instrument |
| --- | --- | --- |
| Accrual | 1/54 of pensionable pay — `ACCRUAL_RATE` | NHSBSA 2015 Members' Guide (V13) |
| Normal pension age | state pension age, with a floor of 65 | NHSBSA 2015 Members' Guide (V13) |
| In-service revaluation | CPI + 1.5 points — `ACTIVE_REVAL_BONUS_PCT` | NHS 2015 Scheme design document **(not archived)**; the +1.5 as an ADDITION to prices, SI 2015/94 Schedule 9 paragraph 3 |
| In-service revaluation date | **1 April** to 2022, **6 April** from 2023 | HM Treasury HCWS437, quoted below |
| Deferred, and in payment | CPI, floored at zero | NHS 2015 Scheme design document **(not archived)** |
| Pensions Increase date | 6 April — a different instrument, and a different date | Pensions Increase (Review) Orders under s.59 Social Security Pensions Act 1975, with HM Treasury's multiplier tables |
| The CPI figure, year by year | the rate as ACTUALLY applied, from April 2016 | HM Treasury Public Service Pensions Revaluation Orders under s.9(2) Public Service Pensions Act 2013, one SI a year **(not archived: an SI number resolves on legislation.gov.uk, the one link class that does not move)** — read beside the NHS Pension Scheme Valuation Report 2020, Appendix E |
| Retirement factors | by date, to the month | GAD's consolidated factor workbook; the rounding, ERF up and LRF down, from GAD's 2019 factors-and-guidance notes: the 1995 and 2008 Sections' is [SA-143](source-archive.md#sa-143), and the 2015 Section's is **not archived** |
| Commutation | £12 of lump sum per £1 given up — `COMMUTATION_FACTOR` | NHSBSA Key Notes, 2015 Scheme Estimates (V2) **(not archived)** |
| Permitted maximum tax-free lump sum | the LOWEST of the applicable amount, the lump sum allowance, and the lump sum and death benefit allowance | [Sch 29 FA 2004 para 2](https://www.legislation.gov.uk/ukpga/2004/12/schedule/29) ([SA-132](source-archive.md#sa-132)) |
| Applicable amount, defined benefits | `(A + (B × C)) / 4`: a quarter of the capital value including the lump sum, which is how `HMRC_LUMP_SUM_CAP_PCT` states it | [Sch 29 FA 2004 para 2C](https://www.legislation.gov.uk/ukpga/2004/12/schedule/29/paragraph/2C) ([SA-132](source-archive.md#sa-132)) |
| Relevant valuation factor | 20 — `VALUATION_FACTOR` | [FA 2004 s.276](https://www.legislation.gov.uk/ukpga/2004/12/section/276) **(not archived)** |
| Lump Sum Allowance | `LUMP_SUM_ALLOWANCE`, from 6 April 2024, **frozen** | [ITEPA 2003 s.637P](https://www.legislation.gov.uk/ukpga/2003/1/part/9/chapter/15A) ([SA-133](source-archive.md#sa-133)) |

The 6 April move is the scheme's, not the Order's. HCWS437: the effective date listed in the order is 1 April, "but some schemes have chosen to move their effective revaluation date to 6 April 2025 in order to manage interactions with the annual tax allowance". The Order's own commencement is a third date and is not used.

### A date names a calendar day

**Every date in this library is a calendar day with no time zone**, so the day a caller stores is the day it reads back. Three rules follow, and a caller building its own dates must keep them too, or the library measures a period the caller did not ask for:

- **Parse by parts.** `isoToDate` and `monthToDate` build a `Date` from year, month and day. `new Date('2025-04-01')` reads a bare ISO date as UTC midnight, which is the day before anywhere west of Greenwich.
- **Build and measure local.** Dates are constructed with `new Date(y, m, d)` and read with the local getters, and `isoDateOf` reads a `Date` back by parts rather than through `toISOString`, which names the day before for a local midnight east of Greenwich in summer time.
- **Compare dates as dates, never as text.** `'2015-04'` sorts before every `'2015-04-DD'` inside it, so a month would read as earlier than its own first day.

### Retirement does not land on a year end

The drawing date is used exactly as given, to the day. Retiring on a birthday, mid-month, or on a year end are three different questions and `projectPension` answers whichever it is asked: GAD's consolidated factor workbook prints by year AND month, and its rounding rules (ERF up §2.3, LRF down §3.4, from GAD's 2019 factors-and-guidance note) exist for the part-months a date-exact answer produces.

An exit is dated to the day too, but counted in months: it decides how much of the last year ACCRUES, and the scheme counts that year's service in complete months (see *Leaving is dated to the day*). A retirement date decides a FACTOR, and factors are published by month, so both round a day to the month the source publishes.

The factors are GAD's current issue, the 2026 factor review set, in use from 1 December 2026, and every drawing reads them whatever its date: a drawing dated before then is priced on this issue's factors, not on the issue in use that day. When GAD reissues the tables, the new issue replaces them.

A consumer may want less precision and it is theirs to give up — the calculator prices retirement in whole years from NPA and declares that cost in its own methods, worth 0.0% for a March birthday and 5.1% for an April one. The simplifying belongs there rather than here: a library that has thrown precision away cannot offer it back to the next caller.

## The model

### The 2015 Section's ledger

**One row per scheme year, walked forward from a seed.** Every figure reported — the headline, each chart point, each reconciliation row — is read off it, so they cannot disagree.

A row:

| Field | |
| --- | --- |
| `schemeYearEnd` | the key: 2026 is the year ending 31 March 2026 |
| `phase` | `active`, `deferred` or `inPayment` |
| `opening` | last year's closing |
| `uplift` | applied at the START, to the whole opening |
| `revalued` | `opening x (1 + uplift)` |
| `earned` | this year's slice: pay x `ACCRUAL_RATE` |
| `leaverAdjustment` | the in-service rate for the leaving year, on that row only |
| `withdrawn` | each [partial retirement](#partial-retirement) in the year: its share, and the amount that took out |
| `closing` | `(revalued + earned - withdrawn) x (1 + leaver adjustment)` |
| `accrued` | `closing` with what was withdrawn put back; the same figure in any other year |

##### What happens in a year

1. **Phase:** `active` up to and including the exit year, `deferred` until the drawing year, `inPayment` after. Read from two dates; never stored, so it cannot go stale. A member still building has no exit date and is `active` throughout, and so is a [gap they came back from](#the-2015-section-across-a-gap) inside five years.
2. **Rule:** the phase picks the rate. Active takes CPI + 1.5; after that, CPI floored at zero.
3. **Revalue:** the whole opening moves by that rate.
4. **Add:** this year's slice, `pay x 1/54`, for the months served in it. It earns no revaluation in the year it is earned. A partial retirement takes its share of the pot as it stands the day before, and the pay after it is added to the rest.
5. **Adjust:** leaving year only: the [leaver adjustment](#leaving-is-dated-to-the-day).
6. **Close:** the result is this row's `closing`, and next year's `opening`.

Steps 3 and 4 in that order are the core of the model:

```
closing(N) = closing(N-1) x (1 + uplift) + earned(N)
```

A partial retirement takes its share off that, and a leaving adjusts it.

Revalue first, add second. The other order overstates a real statement by 3.2% and no internal test catches it; the one that does is `golden-abs.test.ts`, which checks against a statement.

##### The shape of a run

```mermaid
graph TD
  SRC(["a stated balance at a year end,<br/>OR a join date"])
  DATES(["dateOfBirth, npa, service,<br/>exitDate, drawnInFull"])
  SEED["SEED opening balance, and the year it sits at"]
  SPAN["SPAN the year after the seed,<br/>to past NPA and retirement"]

  subgraph LOOP["for each scheme year"]
    Y["1 phase &rarr; 2 rule &rarr; 3 revalue<br/>&rarr; 4 add slice &rarr; 5 adjust &rarr; 6 close"]
  end

  ERR{{"a year inside membership<br/>with no CPI rate?"}}
  THROW["throw&nbsp;&mdash; never a silent zero"]
  OUT(["the ledger: one row per year"])

  SRC --> SEED --> SPAN --> Y
  DATES --> SPAN
  Y --> ERR
  ERR -->|yes| THROW
  ERR -->|no| OUT
```

Every decision sits before the loop and is a pure function of dates. The walk applies what it is handed.

**No early or late factor and no commutation is in it.** A draw applies its factor to what the walk holds that day, and the years after are the pot times the factor, since everything after a drawing is multiplication. Exchanging pension for cash comes after that, on the pension the draw has produced: see [*The two caps on tax-free cash*](#the-two-caps-on-tax-free-cash). `projectPension` still reports rows with its own factor on them.

**It is a read model.** `closingAt` takes a scheme year; `atDate` and `accruedAt` take a day and answer from the row that owns it. Nothing is stored between calls.

**Worked example.** A projection built by hand from the redacted Annual Benefit Statement before this code existed; [`tests/golden-abs.test.ts`](../tests/golden-abs.test.ts) reproduces every row to the penny. Linked from the `benefit-statements` row of [`source-archive.md`](source-archive.md#sa-19).

### Leaving is dated to the day

[SI 2015/94 Schedule 9](source-archive.md#sa-32) sets the year a member leaves in, and the library follows it:

- **The last year earns the pay for the months served in it**, from 1 April (or the join, if that falls in the same year) to the end of the last day of service. The scheme credits 1/54 of the pay actually earned in a part year (para 28(2)(b)); NHSBSA's [award notes](https://www.nhsbsa.nhs.uk/sites/default/files/2024-03/Key%20Notes-2015%20Scheme%20Awards%20%28web%29-20240312-%28V4%29.docx) put it as "one-fifty fourth of your pensionable earnings for each Scheme year or part year of membership". `monthsPaidIn` in `src/pension/served.ts` counts both ends of a membership the same way.
- **On the last day the whole pot takes the leaver index adjustment**: the in-service rate for the leaving year's Order, times the months of that year to the last day over 12, and never below zero (para 3, 3(2A)). In the year a member joined, the library counts from the join, which is its reading. A member who leaves on 31 March has served all twelve months and takes the full CPI + 1.5. The row carries it as `leaverAdjustment`.
- **The first increase after leaving is proportionate** to the months the pension has run by that April, which HM Treasury's [Pensions Increase tables](source-archive.md#sa-39) set out: in 2026 a preserved pension begun 22 April to 21 May 2025 took 1.0348, and one begun after 21 March 2026 took nothing. `firstIncreaseShare` in `src/pension/uplift.ts` says why the leaver adjustment needs it.

**The month count for pay is the library's reading, and it costs a part month.** Pay is held as a yearly figure, so the last year's pay is scaled by the months served, counted as para 3(3) counts them for the adjustment: a part month of 16 days or more as one. A leaver is credited up to half a month's slice more or less than the pay they were actually paid.

**NHSBSA adds the adjustment later than the library does.** It revalues the final year's earnings "from 6 April the following scheme year" and amends the benefits then ([NHSBSA FAQ](https://faq.nhsbsa.nhs.uk/knowledgebase/article/KA-29075/en-us)), because the leaving year's Order is not known until that April. A drawing and the ledger's `accruedAt` apply it on the last day, so a pension at drawing is the amended figure, not the first payment made. A tax year's pension input reads it from that April instead ([A year's pension input](#a-years-pension-input)).

A consumer that wants whole years passes a 31 March, the same way a consumer that wants whole-year retirement pricing passes two birthdays. [`tests/golden-abs.test.ts`](../tests/golden-abs.test.ts) holds a 31 March leaver to the hand-built sheet's "balance after reval" column, written before this rule was, and [`tests/ledger.test.ts`](../tests/ledger.test.ts) holds the first increase to the Treasury's printed multipliers.

### Two rulers, one model

`ProjectionMoney` carries `nominal` and `real`, and **neither is derived from the other**. They are two runs of the same model:

| Reading | The run behind it |
| --- | --- |
| **nominal**, cash | the caller's `assumedCpi`: the pot grows CPI + 1.5 points a year while accruing, and pay grows with CPI |
| **real**, today's money | the same model with `assumedCpi` **zero**: the pot grows 1.5% a year while accruing, nothing once deferred, and pay is held at the figure the caller gave |

So the today's-money reading does not move when `assumedCpi` does — it is the run in which that assumption is zero — and dividing one by the other does not give the assumption back.

Both readings hold on EVERY year of the walk, the first included. That takes a rule of its own, because a single nominal rate inside the zero run would break the second of them: see *A projection never applies a published Order*.

**Why not a deflator.** Dividing a CPI + 1.5 projection by CPI leaves `1.5 / (1 + cpi)` of real growth: 1.5% at a zero assumption, 1.47% at 2%, 1.36% at 10%. Defensible arithmetic, and not what anyone means by ignoring inflation — a member working it out by hand takes 1.5% a year on a flat salary and gets a different, simpler number. The tool's own two views are defined that way, so the library is too.

It also deletes a great deal. A deflated reading needed an anchor date, a face-value window, and an explicit rule that a member's stated balance must never be restated. At a zero assumption there is nothing to restate, so that property holds by construction.

**What follows, and is worth knowing:**

- A **deferred** pension is exactly flat in today's money, from its first row on. Deferred revaluation is CPI, and the today's-money run has none — not even the year the member's statement was drawn to.
- Two figures at the SAME date do not generally coincide. Over a decade of history already banked, today's money runs a shade ahead of cash — the 1.5-versus-1.47 residue above — so a past point can read slightly higher in today's money than in cash.
- The **curve is plotted on 31 March closes**, one point per scheme year, because that is the date a statement is drawn to. The x-axis stays an age: age *N* is plotted at the close of the scheme year *N*'s birthday falls in. Plotted at birthdays a point lands mid-year, between an April uplift and the year's slice, and matches no row of any statement.
- It runs to at least five years of age past the pension age, or past the drawing where that is later, and on to the close of the scheme year that age falls in. For a pot not drawn, the drawing's place is taken by the latest of today, the last day of service, the last return and the last partial retirement.
- Nothing is drawn before the ledger's own start. A member enters one figure, not their history, so anything earlier would be that figure run backwards through rates nobody checked.

### The two caps on tax-free cash

A member exchanging pension for cash meets **two** limits, and the lower one binds. They are limbs of one statutory test — Schedule 29 Finance Act 2004, paragraphs 2 and 2C — not two rules bolted together, so the model takes the `min` because that is the rule.

**Neither limb is an NHS rule.** Both bind every registered pension scheme in the UK. The scheme's only contribution to this swap is the 12:1 rate, so a surface that attributes the 25% to the scheme and the allowance to HMRC is telling a member something untrue. *Scheme limb* below is the name of the discriminant (`LUMP_SUM_CAPS.Scheme`), not an attribution. The statutory half of `src/commutation.ts`, that name with it, is the subject of [nhs-pay#15](https://github.com/casomoltd/nhs-pay/issues/15) and [paye-calc#30](https://github.com/casomoltd/paye-calc/issues/30), its move to the UK-tax library.

| Limb | What it is | How it behaves |
| --- | --- | --- |
| The scheme limb | 25% of the capital value of the benefits | **Scales** with the pension |
| The allowance | `LUMP_SUM_ALLOWANCE`, a flat cash amount | **Fixed**, whatever the pension |

**What paragraph 2C actually says.** The defined-benefits applicable amount is

```text
(A + (B × C)) / 4
```

where **A** is the amount of the lump sum, **B** is the relevant valuation factor — [FA 2004 s.276](https://www.legislation.gov.uk/ukpga/2004/12/section/276), which fixes it at 20 unless a scheme agrees a higher one with HMRC — and **C** is the pension payable in the 12 months beginning with the day the member becomes entitled to it. `A + (B × C)` *is* the capital value, so the applicable amount is a quarter of it, which is what `HMRC_LUMP_SUM_CAP_PCT` holds.

**C is the pension AFTER commutation**, and that is why the limb is a fixed point rather than a percentage of anything the caller holds: taking cash lowers the pension the capital value is measured from, which lowers the cap. For a pension `P` before commutation, taking `A` leaves `C = P − A/12` at a 12:1 rate, and `A = (A + 20C) / 4` then solves to `A = 30P/7`: the scheme limb's cap.

Guidance often states the same rule as *one third of the pension remaining*. That is paragraph 2C solved for A — `4A = A + (B × C)` gives `A = B × C / 3` — the same number by a different route, and not a reason to restate the constant as a third.

**Which one binds.** The two meet where `30P/7` equals `LUMP_SUM_ALLOWANCE`, at a pension of 7/30 of the allowance. Below that the scheme limb binds; above it the allowance does, and the maximum stops rising with the pension.

**The allowance is applied to the today's-money figure, and that is an assumption.** The allowance is frozen in law — it is not indexed, so a projection has to decide what it will be worth in thirty years, and *either* answer is a forecast. Holding it fixed in cash forecasts that the freeze survives three decades; treating it as a real-terms constant forecasts that it does not. The model takes the second, because it keeps the today's-money reading invariant to the CPI assumption — the property *Two rulers, one model* exists to protect — and because applying a cash figure inside the zero-inflation run would import an assumption that run is defined to exclude.

**The share stops being 25% once the allowance binds.** The applicable amount is a proportion of the capital value, so a control or a caption reading "up to 25%" is true only while that limb is the one that stops you. Above the crossing the maximum is a flat cash amount, and a flat amount is a *smaller* share of a bigger pension. Worked from the library's current values: the crossing is at a pension of £62,597.50, and at £79,665 the cap is 19.0% of the capital value, not 25%. `LumpSumLimit.sharePct` reports the share that actually applies, so a surface can label its ceiling honestly rather than restating the headline rate.

The consequence a consumer must carry: **the figures assume the allowance keeps pace with prices, and it is frozen today.** A surface showing them should say so, because a member who expects the freeze to hold should read a lower real cap than we print.

**What is not modelled.** The third limb of the same test — the Lump Sum and Death Benefit Allowance — cannot bind first for a member with nothing crystallised before, because the same lump sum is charged against both allowances and the smaller empties first. Nor are the Lifetime Allowance protections, which give some members a **higher** allowance than `LUMP_SUM_ALLOWANCE` — HMRC's [PTM174700](https://www.gov.uk/hmrc-internal-manuals/pensions-tax-manual/ptm174700) puts fixed protection 2016 at £312,500, 2014 at £375,000 and 2012 at £450,000, with the other classes worked out per member. The library models the standard allowance and cannot detect a protected member from what it is given.

### Where the 2015 Section's ledger starts

The walk begins at a **seed**: either a balance a member read off a statement, which sits at a scheme year end, or a join date with nothing banked.

**Nothing is read before a statement.** A member's statement is stated for a scheme year, since an Annual Benefit Statement is always as at 31 March, so its balance sits on that year's close and no mid-year date can be given. The walk seeded from it refuses every read on an earlier date with `BeforeStatement` rather than answer with the statement's own balance: holdings today, a draw, or a tax year's opening before it. The one estimate of those years illustrates them for the chart, since a statement states a balance and not a history. It is calibrated to land exactly on the stated figure, walks a ledger of its own, and is not an input to the projection. The reasoning, and why a walk at a pay of 1 does the calibration rather than a formula, is at the code: see `src/pension/history.ts`. `projectPension`'s figure stated on any day is a different question: see [*Reading a statement back*](#reading-a-statement-back-applies-the-same-rule).

**A member can have left before their statement.** Its balance holds what they left with, the [leaver adjustment](#leaving-is-dated-to-the-day) and each April's rise to then, so the walk builds nothing more and raises it with prices. That a leaver's 2015 Section balance is as at 31 March, before that April's rise, is our assumption, since we haven't seen a statement of one. Where they left in the statement's own year, the first rise after it is the share for the months since. The estimated years before the statement stop building at that leaving. A leaving after the statement builds to its day.

### A member's pay in every scheme year

**Pay is built once per member and every section reads the same path**, so a final-salary section and the career average ledger cannot measure two different careers. Each year's figure is in today's money and says which of four things it is:

| Basis | What it is |
| --- | --- |
| `declared` | The member's current pay, or a year they gave a figure for |
| `contractual` | An Agenda for Change step still owed on service |
| `projected` | After the last step, on GAD's curve from that step's pay |
| `reconstructed` | Before today, on the same curve run backwards |

**The curve** is GAD's promotional pay index from the 2020 valuation's assumptions summary ([SA-57](source-archive.md#sa-57)), page 3: growth from promotion and progression over and above general awards, 100 at age 25, linear between the five-year rows and flat beyond them. A year reads the index at the age whose birthday falls in it.

The index is the average of GAD's two non-manual columns: see [The pay path asks no member's sex](#the-pay-path-asks-no-members-sex).

**The ladder overrides the curve while contractual steps remain.** Every Agenda for Change point carries the years in band it is paid from, the figure its `Year N` label prints, so a step falls in the year the scale says. Steps are scaled by the member's own pay over the point's salary, so a part-time member's steps stay in proportion. A point that does not say when it is paid is not a rung, and does not compile as one.

**Part-time pay is priced in the 2015 Section alone.** Every caller says whether pay is part time (`pay.partTime`, required); part-time pay is actual pay for the hours worked. The 2015 Section accrues a slice of each year's actual pay, so it prices that pay as given. The 1995 and 2008 Sections pay a part-timer on whole-time-equivalent final pay with membership counted pro rata, which the library does not model, so `memberBenefits` refuses a part-time member who holds either ([#26](https://github.com/casomoltd/nhs-pay/issues/26)).

**Declared figures are taken in today's money**, and the fields say so (`todaysMoney`). A caller holding a figure from an old payslip brings it forward first; the path does not know what year's pounds it is in ([#22](https://github.com/casomoltd/nhs-pay/issues/22)).

**It refuses only what is not a pay figure** (a sacrifice has [refusals of its own](#a-salary-sacrifice-comes-off-pensionable-pay)), one test for every figure: negative or not finite. A current pay that fails it throws `PayPathUnavailable`, since every worked-out year scales from it and there is no path without it. A declared year that fails it throws `RangeError`, a caller's mistake in one year. Nought is a figure, now or in a past year: a year with no pensionable pay, such as unpaid leave, accrues nothing and is not a [gap in service](#gaps-in-service), which is declared by its dates. A current pay of nought makes every year of the path nought.

### A salary sacrifice comes off pensionable pay

**The whole amount sacrificed comes off pensionable pay, in the one pay path**, so the 2015 Section's ledger and a final-salary measure read the same reduced pay, until a partial retirement [cuts the member's hours](#fewer-hours) and final pay goes on reading whole-time pay. NHSBSA: "Pension contributions are paid on the remaining pay after the salary sacrifice amount has been deducted" ([SA-71](source-archive.md#sa-71)); the 2015 Members' Guide names lease cars among the arrangements that reduce the pension built up in a year ([SA-38](source-archive.md#sa-38), p. 8). The 2015 Section then earns 1/54 of each scheme year's reduced pay (SI 2015/94 Sch 9 para 13(3), [SA-136](source-archive.md#sa-136)), and a [final-salary section](#a-members-benefits-across-sections) measures the reduced years where its window reaches them. Ending a sacrifice restores pay from then on and rebuilds nothing.

**A sacrifice is dated by the month**: the first and the last month a deduction was taken in, both included, and the amount on each payslip (a `Sacrifice`, held in `MemberPay.sacrifices`, required, empty for a member with none). A scheme year takes the deductions of the months that fall in it. No national source says how payroll prorates a sacrifice that starts or ends inside a month, so the library is never asked: the caller says which months carried a deduction.

**The amount is fixed in cash.** A lease sets its deduction for its term, so the path, which is in today's money, brings each scheme year's deductions into today's money at that year's end by the inverse of the conversion that puts the year's pay into its cash (`Prices.todaysMoneyOf`). The cash run therefore takes off exactly the cash deducted, and in today's money a deduction is worth less each later year. So a path belongs to the cash series it was built on: `memberBenefits` builds one on its own, and `pensionInputPeriod`, which takes its own CPI, builds one for each series it walks. That the amount does not change during the arrangement is the library's assumption: no national rule fixes it, and a caller whose amount changed gives two sacrifices.

**A declared year is left as stated.** A year the member gave a figure for is pensionable pay as the scheme recorded it, already after any sacrifice. Current pay is taken before the sacrifice, and it and every worked-out year are reduced. A scenario that scales pay, such as fewer hours, gives its years in `MemberPay.statedBeforeSacrifice`, so the deductions stay in the months they fall in. A caller solving for the pensionable pay itself declares it, and ends any sacrifice before those years.

**A part year takes the deductions of the months served** (`PartYearPay`). The ledger scales a joining or leaving year's pay by the months served ([*The 2015 Section's ledger*](#the-2015-sections-ledger)), and a sacrifice is taken in those months and no others: they end with the last month counted, the leaving month where 16 days or more of it were served, and March for a member still serving at the year's end. That a deduction follows the months pay does is the library's assumption, since no source read says how payroll treats a part month. What a member still owes on a lease when they leave is not a sacrifice and takes nothing off pensionable pay.

**A final-salary year takes the deductions of its own twelve months.** A sacrifice is not even across a year, so it is not blended with the pay: each year measured back from leaving loses the deductions of the twelve months ending with the last month counted at leaving, and a deduction after leaving is never read. A declared year has its own deductions added back before the blend, so declaring the figure the path would give changes nothing. Where a [gap](#final-pay-across-a-gap) falls in the years looked back over, a year is 365 days served and a month's deduction falls on its 16th, so a year can hold 11 or 13 deductions as well as 12. That's the library's approximation. After a partial retirement each month's deduction is [scaled up by the hours kept](#fewer-hours), as the pay is.

**It refuses a sacrifice that cannot be true** with `RangeError`: when the path is built, an amount that is not positive, a last month before the first, or a year given in both `declared` and `statedBeforeSacrifice`; when the year is read, deductions larger than the pay of all the months it's paid for, with or without a [cut in hours](#fewer-hours) or a gap in it. Two rarer cases are refused too: a partial retirement in the year leaves too little in the pot to make up for deductions larger than the pay after it, and a final-salary year runs across two years of very uneven pay. On a published-history series, reading a deduction from before the first Revaluation Order throws an `Error`, since no Order prices that year's cash.

One year's take-home pay is out of scope here: `Post` prices it from its own `salarySacrifice`, the contribution tier included, which is set on pay after the sacrifice ([SA-72](source-archive.md#sa-72), p. 14).

### A member's benefits across sections

`memberBenefits` builds a member once from their record, and [what happens next](#what-happens-next) is a method on the result: leaving, opting out, coming back, drawing, [retiring partially](#partial-retirement). Each gives new benefits. Every section reads pay from the one pay path above.

**What a member holds.** A member declares each stretch of time in a section as a `Membership`: the section, and a `Span` of its first and last days. From those they hold one, two or all three sections, each with its own award, its own rules and its own line in `now()`. [Gaps in service](#gaps-in-service) says what a gap between two memberships does.

**The remedy window.** Where a member was in a legacy section on 31 March 2012 or any earlier day and is in service in the remedy period with no [gap that ends eligibility](#gaps-in-service) before it (PSPJOA 2022 s.1), their service from 1 April 2015 to 31 March 2022 is their **remedy window**. It's held in a legacy section whichever way they declared it: rollback on 1 October 2023 (SI 2023/985) put it there, and the service never moves (PSPJOA 2022 s.2(1)). That section is the **remedy section**, the legacy section they were last in (PSPJOA 2022 s.4(9)(a), applied to the NHS scheme by SI 2023/985 Sch 1 para 2(c)). A member who holds both legacy sections has their window in the 2008 Section, and the election doesn't touch their 1995 pension.

**A member can have no 2015 Section pension.** They left before it opened, or they're a McCloud member who left before 1 April 2022, so the remedy window holds all their 2015 Section service. `section2015` is null and there's no curve, and the rest works the same. On the 2015 rules they do have 2015 pension, the window and nothing else, and [`remedyWindow`](#the-mccloud-years-on-2015-rules) has its walk and curve. A record of legacy service alone can't come with a 2015 Section balance, and is refused with a RangeError if it does.

**Legacy service can't run past 31 March 2022,** with or without 2015 service after it, since nobody has built it since (SI 1995/300 reg B3(A1), [SA-134](source-archive.md#sa-134); SI 2008/653 reg 2.B.2(A1), [SA-135](source-archive.md#sa-135)). A record that does is refused with a RangeError.

**The legacy sections are final salary.** Membership in years and days, over the section's denominator, times final pay measured on the pay path at the end of the service [linked to it](#final-pay-across-a-gap), so frozen membership still reads today's pay. A "year" of final pay is the 12 months ending on the leaving date, or on an anniversary of it before, not a scheme year (SI 1995/300 reg C1(6), [SA-134](source-archive.md#sa-134); SI 2008/653 reg 2.A.10(5)-(6), [SA-135](source-archive.md#sa-135)). The path holds pay by scheme year, so a year that straddles two takes each one's pay in proportion to its days, pay being even across a scheme year. A leaving on 31 March reads whole scheme years. NHSBSA's worked example splits each reported year's pay by days across the reference years in the same way ([SA-73](source-archive.md#sa-73)). A [salary sacrifice](#a-salary-sacrifice-comes-off-pensionable-pay) is measured separately.

| | 1995 Section | 2008 Section |
| --- | --- | --- |
| Denominator | 80 | 60 |
| Final pay | Best single year of the last three | Best average of three consecutive years in the last ten |
| Automatic lump sum | Three times the pension | None |
| Pension age | 60 | 65 |
| Early factor | 1-401, and 1-407 for the lump sum | 1-402 |
| Late factor | None: no late uplift, ever | 2-416 |

The 1995 and 2008 tables are keyed by age "in complete years & months", as each prints in its own header, so the days beyond the last whole month are dropped; on either kind that reads the lower factor.

**A member who left first draws early on the same tables, from 55.** Their benefits were preserved, and GAD's guidance ([SA-143](source-archive.md#sa-143), pages 8 and 10) gives them the formula it gives a member retiring from service: 1-401 and 1-407 in the 1995 Section, 1-402 in the 2008. Its hub lists that guidance as current for its method, and the factors are the current workbook's ([SA-01](source-archive.md#sa-01)). The day that tells one from the other is the last day [their final pay follows](#final-pay-across-a-gap), so opting out counts as leaving first. Someone who left the 1995 Section on or before 30 March 2000 can't draw before 60: early drawing is for a member who "left pensionable employment after 30th March 2000" (SI 1995/300 reg L1(3)(d)(i), [SA-134](source-archive.md#sa-134)).

**The election** decides only how the remedy window is valued. On the legacy basis it is more final-salary membership. On the 2015 basis it is [2015 pension](#the-mccloud-years-on-2015-rules): its own career average ledger, on the same revaluation to the same drawing as the 2015 Section, with the 2015 Section's factor and no lump sum. Revaluation multiplies the pot, which is the same as multiplying each year's accrual and adding, so the 2015 Section's own award is identical under both elections and the election's whole effect is the window's own term.

**At a draw** each award takes its own factor and the results sum to one pension; the automatic lump sums sum the same way. Cash is then taken across that one total: £12 for each £1 of pension in every section, up to a quarter of the capital value. With an automatic lump sum A, that is a total of `(60P + 5A)/14` with A in it, the same solution as `30P/7` where there is none. So no section is the source of the cash.

- **Each draw has its own quarter,** of the pension that draw creates (Finance Act 2004 Sch 29 paras 1, 2 and 2C, [SA-132](source-archive.md#sa-132)).
- **The Lump Sum Allowance is whatever earlier draws left** (ITEPA 2003 s.637Q, [SA-133](source-archive.md#sa-133)), in today's money: `MemberBenefits.allowanceLeft`.
- **Some 1995 pension can't be swapped.** Where 1995 Section service ended before 1 April 2008, only its automatic lump sum is paid (SI 1995/300 reg E7(1), SA-134). It stays out of the maximum, and its lump sum uses up allowance first.

What a tax year puts into those benefits, for the annual allowance, is [*A year's pension input*](#a-years-pension-input).

### What happens next

The record is the past, and the future is events, in the order they happen. None can be dated before the last day recorded, so each is checked against everything before it.

| Event | What it needs | What it does |
| --- | --- | --- |
| `chooseMcCloud` | A remedy window, and no choice yet | Fixes the window and how it's valued. A leaving, an opt-out or a return before 1 April 2022 comes first |
| `leave` | Still working for the NHS | Ends service on that day |
| `optOut` | Building a pension | Ends service on that day, and they're still an NHS employee |
| `rejoin` | Not building, not over 75, a day from 1 April 2015 on, and the 2015 Section not drawn | Starts 2015 Section service. A return to a legacy section goes in the record. Nobody has built legacy service since 31 March 2022 (SI 1995/300 reg B3(A1); SI 2008/653 reg 2.B.2(A1)) |
| `draw` | Their [minimum pension age](#minimum-pension-age), and one draw a day | Pays everything held in the sections named |
| `retirePartially` | The same, and building a pension the day before | Pays [one share of everything](#partial-retirement), and they work on for fewer hours from that day |

A return is read as [a gap on the record](#gaps-in-service) is, by the same rules.

**A return after drawing a legacy section can be refused,** as `remedy-after-legacy-draw`. Coming back inside the remedy period makes [remedy service](#a-members-benefits-across-sections), which goes on the legacy section they were last in. Where that one is drawn already, nothing would pay the new years. No source read here says how a second pension from it is worked out.

**The library refuses a draw before 1 April 2022 for anyone with a remedy window,** whichever way they choose, with a RangeError. That's our limit and not the law's: their remedy works another way, which we haven't read.

**The 2015 Section waits until they leave,** except for the share a [partial retirement](#partial-retirement) takes while they work on. In full, it's paid to someone who has "left all NHS employment or reached age 75" (SI 2015/94 reg 73(1)(c), [SA-136](source-archive.md#sa-136)), and opting out isn't leaving. A draw on the last day counts as having left. Someone who draws it at 75 and works on gets it priced on that day, and nothing after is modelled: the pay they go on earning adds no more pension here.

**A legacy section can be drawn while they work on,** and the 2015 Section's pot goes on building. With the [final salary link](#final-pay-across-a-gap) the regulations have them leave first, and NHSBSA's guide ([SA-149](source-archive.md#sa-149)) has them do it for a day. We price it as if they had. Without the link they can draw at work: the 1995 Section from the minimum pension age, and the 2008 Section from 65 (SI 2008/653 reg 2.D.13) or, by NHSBSA's guides, from 55, which we follow. Sections can be drawn on different days ([SA-152](source-archive.md#sa-152)).

**The day that counts for a legacy pension** is its draw, or the last day its final pay reaches where that is sooner. It sets final pay, and once drawn it's fixed (SI 2015/95 reg 16, [SA-137](source-archive.md#sa-137)).

**We assume:**

- **A record that ends means they left.** For someone who opted out and still works for the NHS, leave the last span open and call `optOut`.
- **Two spells in one section are drawn together.** No rule read lets a member split them.
- **One McCloud choice covers every draw.**
- **Nobody took a refund of their contributions,** which "removes all pension rights the member accumulated in the NHS Pension Scheme during that period" (NHSBSA's refunds guide, [SA-167](source-archive.md#sa-167)).

`now()` counts events up to today and none after. It values a remedy window on the legacy rules until the first draw or partial retirement, which is where rollback put it, and on [the rules they chose](#the-mccloud-years-on-2015-rules) from then. So it can refuse someone who has chosen 2015 rules for want of [two years' service](#two-years-qualifying-service), where a draw on those rules would pay them.

### Two years' qualifying service

Someone without it has no pension to draw, unless one was transferred in, which a record doesn't say. So they're refused as `under-two-years-service`, and never priced at nothing.

| Section | What the law says | When two years isn't needed |
| --- | --- | --- |
| 1995 | "leaves with at least 2 years' qualifying service" (SI 1995/300 reg L1(1)(a), [SA-134](source-archive.md#sa-134)) | They left at 60 or over (reg E1(1)) |
| 2008 | "entitled to count at least 2 years of qualifying service" (SI 2008/653 reg 2.D.1(2)(a), [SA-135](source-archive.md#sa-135)) | They're 65 or over when they draw (reg 2.D.1(2)(d)) |
| 2015 | "at least 2 years' qualifying service" (SI 2015/94 reg 72(a), [SA-136](source-archive.md#sa-136)) | They stop building "after reaching normal pension age" (reg 73(1)(b)) |
| Partial retirement | "at least two years' qualifying service" (1995 reg E5A(1)(a)(ii)); "qualified for retirement benefits" (2015 reg 84(1)(c)) | Never |

**Which service counts:**

- **Linked to the 2015 Section, a legacy section shares its count** (SI 2015/95 reg 7(5), [SA-137](source-archive.md#sa-137)). So a year in each, with no more than five years between, qualifies both.
- **With no link, a legacy section does its own.** A break under 12 months joins the service either side, even for someone short of two years (1995 reg L4(4); 2008 regs 2.A.4(4) to (6) and 2.A.6(4) and (5), where "a deferred member" is anyone "who has accrued rights", Pensions Act 1995 s.124, [SA-176](source-archive.md#sa-176)).
- **A break of 12 months or more ends the count,** unless the service before it had already qualified (1995 reg C3(4); 2008 reg 2.A.6(8)). The sources differ on exactly 12, and we follow NHSBSA's guide, where "12 months or more" is too long (SA-167). In the 2015 Section the break is one of more than five years (reg 23).
- **A spell that hadn't qualified before such a break has no pension,** whatever follows it: "their only options for the period before the break are either a refund of contributions or to consider a transfer of pension rights" (SA-167). So a section holding one is refused too.
- **Earlier 1995 service counts towards the 2008** only where it had qualified, and they joined the 2008 from 1 October 2008 (reg 2.A.5(1)(i) to (k)).
- **The 2015 Section also counts** an unlinked section's service that had qualified (reg 22(1)(e) and (7)). One that hadn't adds nothing, by NHSBSA's guide.
- **Years are counted as membership is,** with part-time service at its full length.

**Where it's tested.** `draw` tests each section it names, so one that fails is refused and the others can still be drawn. `retirePartially` tests the 2015 Section's count, which is the linked section's too. It also refuses for an earlier spell of the linked section that never qualified, which the share would be taken of: our reading, to match a full draw. In the 2008 Section both stop refusing for such a spell at 65. The regulation tests a partial retirement at any age as if "the member had ... reached the age of 65" (2008 reg 2.D.5(1)(b)), so on its words someone younger could take a share of one. `now()`, `pensionInputPeriod` and `firstYearOver` refuse someone who fails in a section they haven't drawn, by the rule `draw` has, since the total would hold a pension they may not get. What they're still building is the exception: it may yet qualify, so it's priced, as what they have built so far, and isn't theirs to keep until two years. A return still to come on the record counts as building where the break before it is short enough to join. For `now()`, one made with `rejoin` counts only from its day, since nothing after today does. A year's input counts both. A spell short of two years that a break too long to join has cut off from it can't qualify any more, so someone holding one is refused while still building too. Building the benefits never tests it, so `rejoin` still works.

**We assume nobody had a longer break approved.** NHSBSA can approve one of 12 months or more, such as a course of study that would help the NHS, so that the service before it still counts (SA-167). A record doesn't say so, and they're refused.

### The McCloud years on 2015 rules

Once a member chooses 2015 rules, their remedy window is 2015 pension: worked out "treating that service as if for all purposes it were pensionable service under the 2015 scheme" (SI 2023/985 reg 12(5), [SA-140](source-archive.md#sa-140)). On legacy rules none of this applies, and the window is more legacy service.

- **It's drawn with the 2015 Section, and under its conditions.** Benefits that would need a condition met there are payable "only on the meeting of that condition" (PSPJOA 2022 s.34(3), [SA-130](source-archive.md#sa-130)). So the member has left all NHS work or reached 75, and the 2015 early and late factors apply.
- **Drawing a legacy section alone doesn't pay it.** That draw pays the service before 1 April 2015. The window goes on rising, and waits.
- **`sections` lists the 2015 Section** as soon as 2015 rules are chosen, even for someone who left before 1 April 2022 and has no other 2015 pension.
- **The window and the member's later 2015 service are one pot,** since 2015 service with no gap of more than five years in it is one account (SI 2015/94 Sch 9 para 18, [SA-136](source-archive.md#sa-136)). A longer gap after the window makes two.
- **It stays an award and a walk of its own,** so a caller can show what the McCloud years are worth. Its award says `section-2015`, and the award's periods say the legacy section and `remedy-window`. `section2015` keeps to the pot a statement covers, and `remedyWindow` is the window's walk. The whole curve is the two added up.

**The choice takes effect at the first draw,** "immediately before the deferred choice member becomes a pensioner member in respect of their remediable service" (SI 2023/985 reg 12(4)(a)(i)). So `now()` has the window in the legacy section's row before it and in the 2015 Section's from it. That a first draw of any kind counts is our reading: DHSC counts someone as a pensioner member whether their benefits are "being drawn down partially or in full" ([SA-161](source-archive.md#sa-161)), and nothing read here names someone who draws only the legacy years before 2015.

### Partial retirement

A member still building a pension can take a share of it, from 20% to all, and work on for less pay. The library models one way to do that, [fewer hours](#fewer-hours) in the same job. `retirePartially(on, {share, hoursKept, cash})` prices it, and `on` is the first day on the lower hours. One election covers every section (SI 2015/95 reg 31, [SA-137](source-archive.md#sa-137), as SI 2023/952, [SA-139](source-archive.md#sa-139), substituted it), under rules each section has of its own: SI 1995/300 regs E5A and E5B ([SA-134](source-archive.md#sa-134)), SI 2008/653 regs 2.D.5 and 2.D.6 ([SA-135](source-archive.md#sa-135)) and SI 2015/94 regs 84 to 86 ([SA-136](source-archive.md#sa-136)). They came in on 1 October 2023, so a day before that is refused.

**How the share falls.** Add up the yearly pensions, before any early or late factor, and take the share of the total. It comes from the legacy section [linked](#final-pay-across-a-gap) to their 2015 Section service first, and from the 2015 pot once that is used up (reg 31(2)): "You must exhaust benefits from each Section before taking a percentage from the next" (NHSBSA's form, [SA-150](source-archive.md#sa-150)). NHSBSA's factsheet ([SA-147](source-archive.md#sa-147)) and the Scottish agency's page ([SA-153](source-archive.md#sa-153)) both work 80% of a £10,000 1995 pension and a £2,000 2015 one: £9,600, all of it 1995, with a lump sum of £28,800.

- **It's taken before any factor:** "The reduction is applied after the application of the percentage the member has elected to take" (NHSBSA's employer factsheet, [SA-158](source-archive.md#sa-158)). We split it in cash, as the scheme would, and read the same shares in today's money.
- **A legacy pension with no link is left out,** of the share and of the 20%. It's "decoupled" (NHSBSA's linking guide, Examples 9 and 10, [SA-146](source-archive.md#sa-146)), and `draw` takes it.
- **A remedy window on the 2015 rules is 2015 pension,** so it's taken after the legacy pension, and gives up [the same share as the rest of the 2015 pot](#the-mccloud-years-on-2015-rules).
- **The Scottish page also takes a share of one section alone.** `share` is always of everything, so 80% of that £10,000 is given as 8,000 over 12,000.

**What each part is worth:**

| | Final pay, or the pot | What comes with it |
| --- | --- | --- |
| 1995 Section | One year's, "the year immediately preceding the day on which the reduction ... takes effect" (reg C1(6B)), not the best of three | Three times the part, each with its own early factor (reg E6(2) and (7)) |
| 2008 Section | Its usual measure, to the day before (reg 2.A.10(1)(b)(i) and (5)(a)(ii)) | No automatic lump sum |
| 2015 Section | The pot with pay to the day before (Sch 9 para 29(2)) | The [leaver adjustment](#leaving-is-dated-to-the-day) for the part taken, as a leaving that day would have (para 7) |

Where [service before a long gap](#final-pay-across-a-gap) is worth more apart, it keeps its own final pay, on the best of three, and the 1995 Section's one year prices the rest. Reg C1(6B) doesn't say, so that is our reading. Each run of an award names its own `payMeasure`.

**What is left goes on as before.** The link runs on, so the rest of the legacy pension is priced on final pay when it's drawn (reg E5A(11)(b); reg 2.D.5(9)(b)). The pot keeps the rest of its balance and builds on the lower pay. A second partial retirement takes its share of what is left then, with what was built since. After a share of 1, a later draw takes only what was built since, and is refused if that is nothing.

**What the scheme refuses:**

- **A third one** (reg E5A(10); reg 2.D.5(7); reg 84(7)).
- **A share under 20%** (SI 2015/95 reg 31(3)(a)), and anyone whose pensions come to less than 0.05% of the lump sum and death benefit allowance (reg 31(3)(b), as SI 2024/281 reg 33, [SA-141](source-archive.md#sa-141), amended it). `LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE` is that allowance, read in today's money as the Lump Sum Allowance is. The regulation counts "the aggregate" of their pensions, and we follow it. NHSBSA checks it "separately for each Section or Scheme they are claiming from" ([SA-158](source-archive.md#sa-158)), so it may refuse a small part that we price.
- **Pay above 90% of what it was in the 12 months before** (reg E5A(1)(c); reg 2.D.5(1)(d); reg 84(2)(a)), which we [test on hours](#fewer-hours).
- **Anyone short of [two years' qualifying service](#two-years-qualifying-service),** at any age.
- **Part of the 1995 Section, on a protected pension age.** It has to be all of it (reg E5A(8)). From 6 April 2028 that is anyone who [keeps 55](#minimum-pension-age) and is under 57.

The library itself refuses a member with [two 2015 Section pots](#the-2015-section-across-a-gap). A remedy window on the 2015 rules with a gap of more than five years after it counts as one of the two.

**The 1995 Section's one year is the regulation's.** Nothing found from NHSBSA says which final pay it uses in practice for a 1995 partial retirement. The Scottish agency publishes a best of three against the same words ([SA-163](source-archive.md#sa-163), A3).

#### Fewer hours

The member stays in the same job at the same rate of pay and works less. `hoursKept` is their hours from that day over their hours the day before. So on £40,000, going from five days to four is `0.8`, and pays £32,000.

- **The 2015 pot builds on the pay received,** £32,000.
- **Final pay for the legacy pension left behind is still whole-time pay,** £40,000: what "would have been paid in respect of a single comparable whole-time employment" (SI 1995/300 reg R5(4), [SA-134](source-archive.md#sa-134)), or for the job "if it had been a whole-time employment", at "the same rate of pay per hour" (SI 2008/653 reg 2.A.13(2) and (3), [SA-135](source-archive.md#sa-135)). NHSBSA says of someone who cuts their hours: "the pay you would receive if you were whole-time would remain the same" ([SA-147](source-archive.md#sa-147)).
- **A salary sacrifice does lower it a little.** NHSBSA works whole-time pay as the pay received times whole-time hours over the hours worked ([SA-168](source-archive.md#sa-168)), and the pay received already has the [sacrifice](#a-salary-sacrifice-comes-off-pensionable-pay) off it. With £600 a year given up, whole-time pay is £39,400 before the cut and £39,250 on four fifths of the hours: £31,400 over 0.8. No official example has both together, so that is our reading.
- **A second cut multiplies on:** four days, then half of those, is 0.4 of the hours they started with.
- **`MemberPay.partTime` is about the pay before any cut.** Cutting hours here doesn't set it, and part-time pay with legacy service stays [refused](#scope). Someone with 2015 service alone can be part-time already, and `hoursKept` is of the hours they had.

**The 10% test is on hours.** Hours after the cut have to be 90% or less of the average over the 12 months before, counted by the day. With one cut that is `hoursKept` of 0.9 or less. A second cut inside a year of the first is measured on hours from both sides of it, as NHSBSA's example does with pay (SA-158), so it can be a little higher and still pass.

The law's test is on pay received, so a pay rise in those 12 months makes it harder, and we ignore one. On £38,000 for six months and then £40,000, the average is £39,000, and 90% of that is 0.8775 of the £40,000. **Someone near 0.9 after a rise should check with their employer.** We can't test it: pay before is a yearly figure, and partly [our estimate](#a-members-pay-in-every-scheme-year).

**The reduced hours are taken to last** until the member retires partially again, and someone who leaves and comes back is still on them. Hours going back up aren't modelled, and someone whose hours do gets two wrong pensions:

- **The 2015 pot is too low,** since it misses the extra pay.
- **The legacy pension left behind is too high** if full-time pay is stated for a later year, since final pay scales it up by the reduced hours. £40,000 stated after a cut to 0.8 is read as £50,000.

**A lower band, less responsibility or restructured pay isn't modelled.** NHSBSA lets the 10% come from those too (SA-147, SA-158), and so does the Scottish agency (SA-163). A pay ratio passed as `hoursKept` would be priced as if the job's rate hadn't changed. We think leaving them out is fair:

- **It touches only the legacy pension left behind.** The part taken now is priced on pay before the cut, and the 2015 pot builds on the pay received, however it fell.
- **The old pay often still counts.** The 1995 Section looks back over three years and the 2008 over ten.
- **Protection of pay may keep that pension on the old pay** (SI 1995/300 reg R9; SI 2008/653 reg 2.D.12; NHSBSA, [SA-172](source-archive.md#sa-172) and [SA-173](source-archive.md#sa-173)), and the library can't say whether NHSBSA would grant it. It isn't for fewer hours.

**Pay after the cut:**

- **If a change of contract takes pay back above 90% within 12 months, the scheme stops the pension** (reg E5B; reg 2.D.6; reg 86(3)). Pay awards and moves up a scale don't count (SA-147). So we test only a year's pay the caller stated, in `declared` or `statedBeforeSacrifice`, where it starts inside the 12 months. Above 90% of what the path would have given is refused. Otherwise we assume no change of contract.
- **A stated year is what they were paid in it,** so no cut is taken off it, and final pay scales it up by the hours kept. One the cut falls in keeps its total, split between the two rates. That split is an estimate: NHSBSA uses the pay and hours "from 1 April up to the day before the payable date" ([SA-159](source-archive.md#sa-159)), and the two agree where pay was even on each side.
- **Current pay is pay on the day it's as at.** Where that is after the cut, pay before the cut, and whole-time pay, are worked back up from it.
- **The month of the cut is paid at the old rate** where 16 days or more of it were, as [service in a part month](#the-2015-section-across-a-gap) is counted.
- **The year of the cut is what was banked by then and what is built after.** The months to the cut are counted as a leaving the day before would be, since the pension taken is priced on them. Every other month the year is paid for comes after, so none is paid twice or left out. For someone who joined or came back part way through a month, that can come to a month more than one count of the whole year. Our reading.
- **A partial retirement on 1 April leaves the pot whole at the close of 31 March,** the day before. The year's row still has it in `withdrawn`.

### Gaps in service

A gap is the days between two memberships. It may be a break or an opt-out, and the record doesn't say which, because every rule below counts the two alike. The instruments are PSPJOA 2022 ([SA-130](source-archive.md#sa-130)), PSPA 2013 ([SA-131](source-archive.md#sa-131)), the 1995 Regulations (SI 1995/300, [SA-134](source-archive.md#sa-134)), the 2008 Regulations (SI 2008/653, [SA-135](source-archive.md#sa-135)), the 2015 Regulations (SI 2015/94, [SA-136](source-archive.md#sa-136)), the 2015 transitional regulations (SI 2015/95, [SA-137](source-archive.md#sa-137)) and NHSBSA's "Final salary linking", V3 ([SA-146](source-archive.md#sa-146)).

| The gap | What it does | Where it's set |
| --- | --- | --- |
| Less than 12 months | Nothing: the service is continuous | 1995 reg L4(2); 2008 reg 2.A.4(4) and (5) |
| 12 months or more | Final pay is [worked out two ways](#final-pay-across-a-gap) | 1995 reg L4; 2008 regs 2.G.2 and 2.G.3 |
| Five years or more | Bars a return to a legacy section, from the dates below, and ends remedy eligibility for the service after it | 1995 reg B2(1)(k), (m), (n); 2008 reg 2.B.2(1B) |
| More than five years | Ends the final salary link, and remedy eligibility on the Act's own gap test | PSPA 2013 Sch 7 para 3(1); PSPJOA 2022 s.1(7) |
| More than five years, after 2015 Section service | [Closes the pot](#the-2015-section-across-a-gap), and a return starts another | 2015 Regulations Sch 9 paras 18 and 19 |

**A return a section bars is refused** with a RangeError, since a record that shows one is wrong. The library refuses a return to the 1995 Section from 1 April 2010. Leavers were barred from 1 October 2008 and opt-outs from 1 April 2010, so an earlier return is taken as declared. It refuses 2008 Section service on or after 1 April 2015 where the break ended on or after 2 April 2012. We take a break to end on the day the member came back.

**The 2008 Section and then the 1995 is refused** with a RangeError too, after a gap of any length: "A person may not join this Section of the scheme if ... that person is a person who has been a member of the 2008 Section" (1995 reg B2(1)(i)).

**The 1995 Section and then the 2008 after less than five years is refused** as `moved-to-2008-within-five-years`. The one route to it found is someone whose 1995 pension was already in payment by 1 October 2009 (2008 reg 2.B.1A). So the record can be true, but the 1995 pension on it is already being paid, and we'd price it as one still to come.

**The remedy has two five-year tests,** and they differ only for a gap of exactly five years.

- **The Act's own:** "a period longer than 5 years" (s.1(7)), counted from the last legacy day on or before 31 March 2012. A gap of exactly five years passes it.
- **Our reading of s.1(4)(b):** the service has to be in the 2015 Section because of an age condition. Anyone away five years or more was barred from their legacy section at any age, so theirs isn't. A gap of exactly five years fails it, and leaves no remedy window. No source read here tests that day.

A gap inside the remedy window leaves it in two spans, and both count. Once a gap ends eligibility, the service after it is ordinary 2015 Section service, even before 1 April 2022.

### The 2015 Section across a gap

**Five years or less keeps one pot.** The scheme adjusts the account "as if the member had continued as an active member during the break in service but had received no pensionable earnings" (Sch 9 para 18(2)(b)). So the gap earns nothing, the pot takes the in-service rise, CPI + 1.5, every April of it, and the first leaving has no leaver adjustment.

**A longer gap closes the pot.** It takes its leaver adjustment and then the lower rise, for prices alone, and a return starts a second pot (para 19). A draw of the 2015 Section takes both, each an award of its own. `section2015` is the current pot's walk, the older one's is in its award's `ledgers`, and `now()` gives one figure for the section.

**A member who hasn't come back gets the lower rise.** The higher ones are put back only on the return.

**A year with a gap in it counts two numbers of months:**

- **For pay,** the calendar months with 16 days or more served in them, each once. This is our reading: pay is held as a yearly figure, and the scheme credits the pay actually earned.
- **For the leaver adjustment,** in the year they leave for good, the months from 1 April to the last day, the gap among them. Para 3(1) counts from "the beginning of the leaving year", and para 2 takes someone who came back "to be in pensionable service during the break".

**A statement taken during a gap they came back from is restated.** It was drawn up for a leaver, so the library takes the leaver adjustment out and swaps each lower rise for that year's higher one, from the published Orders. That such a statement holds both is our reading; we haven't seen one.

**Two things are refused for a member with two pots,** as `two-2015-pots`. One is a statement, since no source read here says which pot it covers. The other is a [partial retirement](#partial-retirement), since the regulations and NHSBSA's form ([SA-150](source-archive.md#sa-150)) differ on which pot the share comes from.

### Final pay across a gap

A legacy section's final pay follows its own service, then the 2015 Section service **linked** to it: every spell before the first gap of more than five years, opted-out time included. A longer gap stops the link there and doesn't undo it. Linked service sets final pay and earns the legacy pension no membership.

Where that service has a gap of 12 months or more, the pension is worked out two ways and the member gets the better:

- **Apart:** the membership each side of the gap, on final pay at the end of that side, with price rises since. In today's money the price rises don't show.
- **Joined up:** all the membership on final pay at the end of the last side.

`Award.provenance.runs` gives the membership and final pay the better one used, and how that pay was measured (`payMeasure`): one entry joined up, or one for each side apart.

**Final pay for a member who wasn't in the scheme throughout** the years it looks back over reads only the years they were. The 2008 Regulations set it: three years "disregarding any breaks" (reg 2.A.10(8)) inside ten calendar years, and an average over the days served where there are fewer than 1,095 (2.A.10(7)). In the 1995 Section, less than 12 months' service is raised to a year (reg C1(6)(b)).

These points are our reading:

- **A gap in linked 2015 Section service splits final pay** as one in the legacy section does. That rests on NHSBSA's worked examples ([SA-146](source-archive.md#sa-146), Examples 3 and 4) and not on words in the regulations.
- **Two or more long gaps in the 1995 Section are one comparison,** all apart or all joined up (reg L4(3)(a)). The 2008 Section compares pairs of periods, in an order reg 2.G.1(8) doesn't give, so a member with two there is refused as `final-pay-breaks`. One already drawn is never worked out again (SI 2015/95 reg 16), so it stops nothing but a year's pension input that would need its final pay.
- **The 1995 Section's last three years skip a gap.** Reg C1(6)(a) says "consecutive" and nothing about one.
- **Only the legacy section a member was last in is linked.** It takes five years or more away to go from the 1995 Section to the 2008, and more than five to break the link. After exactly five years, the words of PSPA 2013 Sch 7 para 3(1) would link the 1995 Section as well, and no source read here says whether the scheme does.

### A year's pension input

`pensionInputPeriod(taxYearEnd, assumedCpi)` answers a different question from a draw: not what it pays, but what one tax year put into the member's rights, in the shape paye-calc's `definedBenefitInput` reads (HMRC PTM053301). paye-calc works the input from those values ([*A defined benefit input is worked in one place*](https://github.com/casomoltd/paye-calc/blob/main/docs/how-it-works.md#a-defined-benefit-input-is-worked-in-one-place)); this section is what nhs-pay hands it. Pension input periods are tax years from 2016-17 (Finance Act 2004 s.238ZA(3)), so an earlier year is refused. An arrangement begun after 8 July 2015 has a first period from its start to the next 5 April (s.238ZB), holding nothing at its start, so its tax year opens at nil. A tax year opening before the member's statement is [refused](#where-the-2015-sections-ledger-starts).

**An arrangement per scheme that pays.** Each legacy section is one, the remedy section's window included on either election; the 2015 Section is another, its pots added up where there are two. This is our reading: Finance Act 2004 s.152 defines an arrangement only as "an arrangement relating to the member under the pension scheme", and no source read here splits the NHS scheme.

- **A remedy window on the 2015 rules stays in the legacy section's arrangement,** though it's [drawn with the 2015 Section](#the-mccloud-years-on-2015-rules). Its benefits are "payable under the Chapter 1 legacy scheme" (PSPJOA 2022 s.34(3), [SA-130](source-archive.md#sa-130)), and DHSC says they "will be payable from the legacy scheme" ([SA-161](source-archive.md#sa-161)).
- **The window is on the rules the caller picked,** so the two can be compared. The scheme's own figure for those years is the legacy one until the first draw, when the choice takes effect. [#28](https://github.com/casomoltd/nhs-pay/issues/28) tracks it.

**Each value is held as if at the pension age**, before any early or late factor (PTM053301 step 1): the pension and the automatic lump sum, at the close of 5 April before the year and of 5 April ending it. The revaluation falls in the year its date does: the scheme applies it on 6 April, so it falls in the year it opens; where an Order was applied on 1 April, before 2023, it falls in the year before (`revaluation.ts` carries each Order's date). A career average pot is its ledger on each date. A final-salary pension is membership to that date times [final pay measured back from it](#a-members-benefits-across-sections), as a leaving on that date is measured.

**In service or a leaver.** The leaving is the record's, or the `leave` or `optOut` since, and with none they're read as serving on. A year before the leaving is served whole, with no leaver adjustment. Every year closes on its 5 April, the year the member leaves in included: Finance Act 2004 [s.234(5)](https://www.legislation.gov.uk/ukpga/2004/12/section/234) values the pension as payable "if the individual became entitled to payment of it at the end of the pension input period". That year holds its part pay, and a final-salary pension is measured at leaving.

**The leaver adjustment counts from the April it is applied in.** In a year's pension input, the year a member leaves in gets only the ordinary uplift, from the April that opened it. The [leaver adjustment](#leaving-is-dated-to-the-day) arrives the next April, with the uplift that opens the following scheme year, on that Order's date. From 2023 that date is 6 April, in the tax year after the one they leave in. Before 2023 it was 1 April, still inside the tax year they leave in, so that year's input carries it.

The evidence is when the scheme applies it: NHSBSA's FAQ, quoted under [Leaving is dated to the day](#leaving-is-dated-to-the-day), and DHSC's [2023 consultation response](https://www.gov.uk/government/consultations/nhs-pension-scheme-proposed-amendments-to-scheme-regulations/outcome/nhs-pension-scheme-proposed-amendments-to-scheme-regulations-consultation-response), which has retiring members receive it "on 6 April".

This is our reading, and one point under it is open. No source read here says whether the closing value of the tax year a member retires in already includes the adjustment: that value adds back "the annual rate of the pension to which the individual became entitled" (Finance Act 2004 [s.236(8B)](https://www.legislation.gov.uk/ukpga/2004/12/section/236)), and the retirement pension includes the adjustment by definition (Schedule 9 paragraph 5). We leave it out of that year. A member who leaves without drawing has it read in the tax year after the one they leave in, where paye-calc counts it as growth like any other.

**A tax year inside a gap they came back from reads high.** It grows at the in-service rate, as [the pot does now](#the-2015-section-across-a-gap). Until they came back it had only the lower rise, so the input worked out at the time was smaller, and the difference arrived on the return.

**In cash at `assumedCpi`**, on the member's own reading of the past years (`Assumptions.pastYears`), whatever CPI the member was built at, so a today's-money valuation can still ask for a year's cash. The period's `cpi` is the September CPI before the year from that series: the Order's figure where the series reads published ones.

### The annual allowance, an estimate

[`firstYearOver`](api.md#member-benefits-memberbenefitsts) reads a member's pension input tax year by tax year, from the year today falls in to the year they leave or opt out in, and reports the first that runs over the standard Annual Allowance on any McCloud option compared. Each year's input is the defined benefit input of that year's arrangements, from [A year's pension input](#a-years-pension-input), plus the money purchase contributions the caller states. Only an input over the allowance is charged, so one at the allowance itself is clear. The leaving year is read as a leaver's part year, closing on the leaving date, and the first year is skipped where it opens before the member's statement, because a statement gives no balance before its 31 March. A member still building has no last year to read, so they're refused.

**Two things make a year rough, and neither is refused:**

- **Building after a draw.** A year is worked as if nothing had been drawn, so one in which they build after a draw is rough, and so are the years after it. A [partial retirement](#partial-retirement) marks the tax year of its first day, though each year is worked on the pay they then have.
- **A [gap they came back from](#the-2015-section-across-a-gap) inside five years,** where a rise fell in it: on 1 April until 2022, and on 6 April since. Its higher rises were put back only on the return, so the years from its first are rough.

`MemberBenefits.inputRoughFrom` names the first such year, and `firstYearOver` returns the earliest across the options, over or not.

**It's an estimate: carry forward, the taper, the charge and Scheme Pays are out of scope**, and [#28](https://github.com/casomoltd/nhs-pay/issues/28) tracks what it leaves out. Every year is read in today's money at no future inflation, against the standard allowance of the tax year today falls in, which paye-calc holds. The allowance is a fixed sum of cash (Finance Act 2004 s.228), so its real value falls as prices rise, and in later years the real limit is lower than the one read here. The same assumption reads a 2015 Section leaving year low: with no inflation the leaver's part-year revaluation is the revaluation bonus alone, so a member over only in the year they leave can pass.

### Minimum pension age

`memberMinimumPensionAge(history, drawing)` is the earliest age a member can choose to draw, other than through ill health, and `mayDrawOn(history, drawing)` whether they may draw on a day: on or after the birthday at which they reach it. Both take a `JoiningHistory`, the member's birth and first joining dates. A member who first joined after 3 November 2021 takes the minimum the law sets on the drawing date: 55 until 5 April 2028, then 57. Anyone earlier keeps a protected pension age of 55. `MemberBenefits.minimumPensionAgeOn(drawing)` and `MemberBenefits.mayDrawOn(drawing)` answer both for the member, and `draw` and `retirePartially` refuse a day `mayDrawOn` refuses.

**The law is paye-calc's.** The Finance Act 2004 sets the minimum age for every registered scheme: s.279(1)(a) its rise, and Sch 36 para 23ZB ([SA-60](source-archive.md#sa-60)), added by the Finance Act 2022, the protected age kept through it. A member keeps a lower minimum age if, just before 4 November 2021, they had a right to draw before 57, under scheme rules that gave that right on 11 February 2021 (para 23ZB(3)). The age they keep is 55, or the age of that right if it is higher (para 23ZB(7)). paye-calc's `minimumPensionAgeFor` applies both, given the right's age and whether the member held it before the cut-off, which this library tests by comparing the first joining with paye-calc's `protectedPensionAgeCutoff()`. `MPA_RISE_JOINED_AFTER`, the day before it, is for a caller to show.

**The NHS fact is this library's.** The scheme gave every member a right from 55 (`MPA_KEPT_AGE`), so the test is simply whether they were in the scheme by 3 November 2021.

**The scheme's statements.** Whether a member has that right is a question of the scheme's own rules, and the 2015 Scheme's rules name the statutory minimum age rather than a fixed 55. Two statements answer it. DHSC's response to petition 779519 ([SA-59](source-archive.md#sa-59)) is for the NHS Pension Scheme, which covers England and Wales: the rise reaches "members who joined the scheme after 3 November 2021". SPPA's NHS Circular 2025/09 ([SA-61](source-archive.md#sa-61)) is Scotland's: members of the 1995 Section, 2008 Section or 2015 Scheme immediately before 4 November 2021, active, pensioner, deferred or pension credit, keep 55, "or their PPA from 2010" (para 7), and keep it if they opt out and rejoin (Annex A Q9). Northern Ireland is read the same way. `Member` has no nation, so the one rule is applied to every member.

**What it leaves out.** Nothing is priced as drawn before 55. That is our limit: the law lets some members with a protected pension age draw earlier. DHSC puts the minimum for the 1995 and 2008 Sections "between 50 and 55", depending on when the member joined ([SA-59](source-archive.md#sa-59)), and SPPA's "PPA from 2010" above is the same protection. `draw`, `retirePartially`, `projectPension` and `factor2015` each raise a `RangeError` for it, whichever the section and whether the member is in service or has left. `retirementFactor` and `erf2015For` aren't given an age, so they can't. A [gap in service](#gaps-in-service) changes nothing here: the age is read from the first joining, and SPPA says a break doesn't lose the protection.

### Pay above the scale salary

**Only the pay elements a member's scheme counts are pensionable; every element is taxed.** `grossPay` is the pro-rated salary and every element; `pensionablePay` is the pro-rated salary and the elements its scheme counts, less any [salary sacrifice](#a-salary-sacrifice-comes-off-pensionable-pay). Tax and NI are assessed on gross less the sacrifice, and the contribution is taken on pensionable pay, which `nhsTakeHome` takes beside taxable pay in its `NhsPay` and passes to paye-calc as a fixed sum, rounded to the pound as paye-calc rounds a percentage contribution. With no elements, `grossPay` is the pro-rated salary alone, and `pensionablePay` is that less any sacrifice.

A `Post`'s `adjustments.elements` are its pay above the scale salary, one `PayElement` per kind of payslip line: a recruitment and retention premium (a percentage of the pro-rated salary or a fixed sum, long-term or short-term), an on-call availability supplement (a percentage), a per-session allowance priced from its published rate for the post's pay year, and unsocial hours, additional hours and overtime as pounds a year (`pounds`). `post.elementLines` prices each one and says whether it counts, the one place either is worked out ([Pay elements](api.md#pay-elements-pay-elementsts)).

**Which elements are pensionable** is each scheme's rule, read from its own source:

- A long-term recruitment and retention premium is pensionable and a short-term one isn't, whether a percentage or a fixed sum: the UK-wide handbook's paragraphs 5.10 and 5.11 ([SA-41](source-archive.md#sa-41)), and SPPA's list for Scotland ([SA-122](source-archive.md#sa-122)).
- An on-call availability supplement is pensionable where it pays for a rota commitment, the case it's entered for: [SA-119](source-archive.md#sa-119), [SA-122](source-archive.md#sa-122), [SA-123](source-archive.md#sa-123).
- Unsocial hours are pensionable, except on hours above whole-time, which belong in overtime: [SA-120](source-archive.md#sa-120) paragraphs 2.1.9 to 2.1.11, [SA-122](source-archive.md#sa-122), and Northern Ireland's special duty payments ([SA-123](source-archive.md#sa-123)).
- A part-timer's additional hours up to whole-time are pensionable, and overtime never is, even at plain time above whole-time: SI 2015/94 reg 27 and Sch 15 ([SA-124](source-archive.md#sa-124), [SA-125](source-archive.md#sa-125)), [SA-122](source-archive.md#sa-122), [SA-123](source-archive.md#sa-123).
- Scotland's on-call availability allowance and Northern Ireland's sleep-in and on-call allowances are pensionable ([SA-122](source-archive.md#sa-122), [SA-123](source-archive.md#sa-123)), and so are Wales's on-call allowances, on the rota-commitment rule ([SA-119](source-archive.md#sa-119)).

**Wales's sleeping-in allowance is unsourced**, so `post.elementLines` throws `RuleUnsourced` for it rather than answer from another nation's rule.

### The contracted week

[`standardWeek(on, nation, family)`](api.md#working-week-working-weekts) is a contract family's full-time week in force on a date, in the unit its contract counts: hours for Agenda for Change, resident doctors, salaried GPs and salaried dentists; programmed activities for consultants and SAS doctors; sessions for a Welsh consultant and Welsh SAS doctors. The figures, each with its source, are the table in [`src/published/contract-weeks.ts`](../src/published/contract-weeks.ts), and the AfC week is `afcWeekInForce`'s.

`fteOf` divides a contracted week by it and stops at 1, because a resident doctor's hours above full-time are additional hours, not a larger post. A week in a unit the contract doesn't count in is refused, since a programmed activity's length varies with when it's worked.

That table holds each week in its unit and in hours, and `contractWeekInForce` reads the same table, so the contracted week and the hourly divisor can't disagree. A year it doesn't hold throws `RangeError`.

## Assumptions

Each is a place the model is simpler than the instrument behind it. Each says what it costs.

### A gap is a gap in NHS service

A member declares NHS service alone. PSPJOA 2022 s.1(6) and PSPA 2013 Sch 7 para 3(1) both look for a gap in pensionable **public** service, so someone who spent the time in another public service scheme may have no gap at all. The library reads one, and a gap of more than five years then costs them the final salary link, the remedy window and the in-service rises on their first pot in the figures.

### The pay path asks no member's sex

GAD splits its promotional index by sex; the library does not ask a member's sex and does not infer it, so it averages the two non-manual columns, the one version that encodes no guess. Its cost is a bias, not noise: it overstates progression for women and understates it for men, so it suits a stated per-member illustration and would not suit an aggregate.

### `projectPension`'s member gets no REAL pay rise

This is `projectPension`'s assumption. `memberBenefits` reads a pay path instead, on GAD's promotional curve — see [A member's pay in every scheme year](#a-members-pay-in-every-scheme-year).

The assumption is about pay growth, not about pay. Pensionable pay keeps pace with CPI and no more: no promotion, no band progression, no award above inflation. On this route that is a deliberate simplification, and [issue #11](https://github.com/casomoltd/nhs-pay/issues/11) carries what it costs; the pay path is the route that models progression.

That reads differently in each ruler, from the same `assumedCpi`, which is why this and the cash/today's-money switch are one assumption in two controls rather than two:

| | year 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| cash, CPI 2% | 55,080 | 56,182 | 57,305 | 58,451 |
| today's money | 54,000 | 54,000 | 54,000 | 54,000 |

So "pay held flat" is true of today's money and false of cash, where pay rises at exactly the CPI assumption. Every year's slice is `pay / 54` **in today's money**; only its expression in each year's own pounds varies.

Anything that makes a slice differ from that is the unbuilt feature arriving by accident: quote the figure at the statement date and hold it flat in *real* terms from there, and the member collects a 5.6% real pay rise. Two tests in `ledger.test.ts` hold the line — the slice is identical every year, and does not move with the CPI assumption.

**No projected row is the scheme's own record.** Two fields answer two different questions, and a consumer reading either as the other will overstate what it has:

| | `CpiEntry.si` | `LedgerYear.earningsBasis` |
| --- | --- | --- |
| answers | where the RATE came from | where the PAY came from |
| on a projected row | always `null` — the assumption | `assumed` on `projectPension`'s, the pay path's basis on `memberBenefits`' |

So `earningsBasis` is the only knownness a row carries. On `projectPension`'s rows it is never `given`: that route has no member's actual year-by-year pay. A `memberBenefits` row carries its pay path's basis instead, `declared` where the member gave the figure. The last figure that IS the scheme's own is the seed, and the library hands that back untouched.

### Which series applies a published Order

**There is one rate after the seed, and the price series fixes it.** `createPrices` gives the caller's assumption for every year: for a year the Revaluation Orders plainly cover as readily as one they do not. `createPublishedPrices` gives the Order for every year one covers, SI and all, and the assumption beyond — and carries past pay into its own year's cash by those same Orders' CPI, so the Order meets a balance in the money it was made for. That is the ledger an Annual Benefit Statement prints. `memberBenefits` uses it for the cash ruler when asked (`Assumptions.pastYears`); the today's-money ruler never does, for the reason below.

**An Order is a NOMINAL rate**, and today's money is this same model at an assumption of zero (see *Two rulers, one model*), so an Order applied inside that run puts a whole year of CPI into a reading defined to contain none. Measured on one member and one £10,000 figure, varying only the statement they type in:

| Statement entered | The first uplift it would take |
| --- | --- |
| 31 Mar 2024 | 8.20% — SI 2024/290 |
| 31 Mar 2025 | 3.20% — SI 2025/252 |
| 31 Mar 2026 | 5.30% — SI 2026/254 |

Nothing about the member selects that. It is whichever September CPI attaches to the piece of paper they happen to hold, and the member with the older statement would read better for a reason they could never discover.

**The published series is a reconstruction, not the statement.** Its Orders are exact, but each year's pay is still this library's estimate — the promotional curve, not the member's payslips, carried into cash as if pay kept pace with prices — so its balances are what a statement would print for that pay, and a member's real statement is the check. Either series leaves a stated figure exactly as stated.

What the assumed series costs. A member's **cash** projection on `createPrices` does not track the Order the scheme actually applied in the one year where it could: the year opening straight after their statement, before any guessed pay is in the balance. That row takes 3.5% at a 2% assumption where the scheme applied 8.2% to a 2024 statement and 3.2% to a 2025 one — once, on the whole balance, and never again, since no statement covers any later year. A member who gave no statement has no such year and pays nothing. In **today's money** the same row moves by the same amount, and there the movement is the error leaving rather than a price.

`revaluation.ts` holds every published scheme year with its September CPI and the SI that made it. The rates the scheme applied are a test fixture, [`revaluation-applied.csv`](../tests/fixtures/revaluation-applied.csv), each row citing the document in the [source archive](source-archive.md) it was read from; they are the oracle for the additive `rate = CPI + 1.5` rule. Two readers use the table: `revaluationFor`, for a caller asking what the record says, and `createPublishedPrices`, for a cash run that prices the past on it. A today's-money run never does. Why an Order stays out of today's money is argued in [issue #13](https://github.com/casomoltd/nhs-pay/issues/13).

### Reading a statement back applies the same rule

A stated balance arrives with an uplift already inside it: a member reading their statement in August has had that April's revaluation applied to the figure they are looking at. To place that figure on a year-end row the library divides the uplift back out; the walk then multiplies it on again.

**One function produces that uplift — `openingUpliftFor` — and both halves call it.** It asks `phaseAt` about the year the uplift OPENS, not the year that just closed, and reads the rate from the series's `cpiFor`. Neither caller spells any of that out, and that is the point: a rule two sites obey is a rule either one can break alone.

The trap it forecloses is the year. Asked about the year that just closed instead, the same question gives a different answer for exactly one exit date — 31 March of the last closed scheme year, which is the day an Annual Benefit Statement is drawn to. The seed would divide out CPI + 1.5 while the walk multiplied back CPI, and the member's own stated figure would come back 1.5 points light with nothing in the output to show it. The sweep in [`tests/pension-projection.test.ts`](../tests/pension-projection.test.ts) walks every exit date across each year-end boundary against four clock dates and requires the figure to survive the round trip exactly.

**So a model simplification governs how history is READ, not only how the future is projected**, and that is a design limitation worth stating on its own: the rate undone is the caller's assumption, where the scheme applied that April's Order. So when a member still in service enters a balance **stated at the day they read it** ("this is what I have now"), the year-end figure the library RECONSTRUCTS behind their statement does not land on the one their statement actually printed. A consumer showing a year-by-year reconciliation is showing that reconstructed row, so the two can be compared side by side and disagree.

Worked. A member whose statement said £3,417.21 at 31 March 2026, still in service, holds £3,598.32 by that August: the 5.3% the April 2026 Order applied, 3.8% CPI and the 1.5 for serving. Hand the library that August figure dated that August, at a 2% assumption, and it reconstructs the March row as £3,476.64, being the August figure with the assumed 3.5% divided back out.

**Its size depends on the assumption**, which is the part worth carrying: the same August figure reconstructs as £3,545.14 at a zero assumption and £3,378.70 at 5%. Nothing about a member selects it, so no consumer should present the reconstructed row as theirs.

A member who left on that 31 March is not affected. Their pension took its leaver adjustment on the day and nothing that April, so there is no rate to undo, and the reconstruction is £3,598.32 at any assumption: the statement's figure with the full adjustment in it.

The stated figure itself is never wrong: the same rate is undone and redone, so it round-trips exactly, and every year after it follows the model consistently. The gap is confined to reconstructing what came BEFORE a figure the library was given.

**Dating the figure to the statement avoids it entirely.** With `statementDate` set to the year end the statement names, the April uplift has not yet been applied at that date, nothing is divided out, and the figure lands on its own row untouched. The field is required for exactly this reason: which year the balance seeds is the caller's to state, and the two readings above are different answers to different questions rather than one answer with a default.

## Checking it

### Checking the 2015 Section's ledger

The balance is a geometric series, so with flat pay `W`, a constant rate `r` and `n` whole years:

```
P = (W / 54) x (r^n - 1) / (r - 1)      W = 54 P (r - 1) / (r^n - 1)
```

In today's money `r` is 1 + the in-service bonus above, so 1.015; in cash it is 1 + CPI + that bonus. It agrees with the walk to the last decimal — twenty years at £30,825 of flat pay gives £13,199.76 either way — so a reader can check this document with a calculator. Those figures are pinned by *the closed form the docs quote* in [`tests/pension-projection.test.ts`](../tests/pension-projection.test.ts), which derives its rate from the constants rather than repeating them, so the model cannot move without this failing.

The code does not use it. A part-year join, a start clamped to April 2015, an Order that changes `r` mid-career, and a phase change are each a special case in the formula and none in a walk. It also answers what you BUILT UP, never what you are drawn: check it against a member who retires early and it reads 10.3% low, because an ERF of 0.897 (table 0-420, 2 years 0 months early) sits in the drawing row.

It earns its keep as an independent oracle in [`tests/golden-abs.test.ts`](../tests/golden-abs.test.ts), and the ledger being linear in pay is what lets `estimateHistory` calibrate with one walk at a pay of 1. If pay grew at its own rate `g` the closed form would be `W0 (r^n - g^n) / (r - g)`; `projectPension` holds pay flat instead, which is [issue #11](https://github.com/casomoltd/nhs-pay/issues/11).

That the model reproduces a real member's statement to the penny is checked in the same file, against a redacted Annual Benefit Statement and the [worked example](source-archive.md#sa-19) built by hand from it.

### Checking a payslip

**A dummy ESR payslip** ([SA-129](source-archive.md#sa-129)). It's illustrative: its basic pay, totals and net don't reconcile, so [`tests/fixtures/payslip-sa129.ts`](../tests/fixtures/payslip-sa129.ts) transcribes only its basic monthly hours, and [`tests/payslip-golden.test.ts`](../tests/payslip-golden.test.ts) holds them to the AfC full-time week ([`afcWeekInForce`](api.md#working-week-working-weekts)).

### Checking a member's benefits

**An invented member, worked by hand elsewhere.** [`tests/fixtures/invented-member.json`](../tests/fixtures/invented-member.json) is the working for a member who holds the 1995 Section, a remedy window and the 2015 Section, drawing on four dates — two on a 31 March and two mid-year, one before the 1995 Section's pension age — under both elections. It comes from an independent implementation that does not import this library: its own pay path and its own ledger, with factors read from the mirror CSVs, which are taken from the text of the NHSBSA extract. [`tests/member-benefits.test.ts`](../tests/member-benefits.test.ts) holds every award, the automatic lump sum, the maximum cash and the residual pension to it, to the penny. The member is invented, so the figures belong to nobody.

**A 2008 Section member, worked in the test.** [`tests/section-2008.test.ts`](../tests/section-2008.test.ts) declares ten years of pay for an invented 2008 Section member with a remedy window, so reckonable pay is worked by hand, and holds a late drawing to thirteen years of sixtieths of it times the published 2-416 factor. It also holds the reckonable-pay measure to hand-built pay paths at its boundaries: the best window rather than the latest, and none from outside the last ten years.

**Final pay blends across scheme years**, as [the legacy sections](#a-members-benefits-across-sections) measure it. [`tests/final-pay.test.ts`](../tests/final-pay.test.ts) holds the 1995 and 2008 measures to pay blended by hand, for a leaving on 31 March, early in a scheme year and mid-year, and the 2008 measure's ten-year boundary for a mid-year leaving.

**NHSBSA's worked examples of the final salary link.** [`tests/final-salary-link.test.ts`](../tests/final-salary-link.test.ts) holds [final pay across a gap](#final-pay-across-a-gap) to Examples 1 to 10 of "Final salary linking", V3 ([SA-146](source-archive.md#sa-146)): each legacy pension and lump sum, the printed totals, and the pensions worked out apart where the guide prints them. The guide's 2015 Section pensions and its price rises are taken as given. [`tests/member-gaps.test.ts`](../tests/member-gaps.test.ts) tests both sides of each date and length in [Gaps in service](#gaps-in-service), and that the election moves nothing but the 2008 Section for a member of all three.

**A 2015 Section pot across a gap, worked in the test.** With flat prices a year in service rises 1.5% and a year after leaving not at all, so [`tests/ledger-gaps.test.ts`](../tests/ledger-gaps.test.ts) works each [balance across a gap](#the-2015-section-across-a-gap) by hand: a return after exactly five years, a leave and a return inside one scheme year, and the months each counts. `member-gaps.test.ts` holds a return a day later to two pots, and a restated statement to the walk of a member who gave none.

**Events, worked in the test.** [`tests/member-events.test.ts`](../tests/member-events.test.ts) puts an invented member on flat pay and no inflation through [what happens next](#what-happens-next): retiring and returning, each section at its own age, opting out and coming back, and what each event refuses, on both sides of its line. [`tests/coming-back.test.ts`](../tests/coming-back.test.ts) does the same for a return after drawing a legacy section, and [`tests/sacrifice-gaps.test.ts`](../tests/sacrifice-gaps.test.ts) for a salary sacrifice on each side of a gap.

**Two documents printed for real 1995 Section members, redacted.** [`tests/statements.test.ts`](../tests/statements.test.ts) checks each figure on them or says why it can't, and prints the ones it skips.

- **A statement for a member who had left** ([SA-154](source-archive.md#sa-154)) confirms a pension age of 60 and a lump sum of three times the pension. Its pension holds increases to a date it doesn't give, so the library can't rebuild it.
- **An estimate of a preserved pension paid early** ([SA-155](source-archive.md#sa-155)) is for a member who left on 31 March 2000, the first day that gives the right. Its two reductions are both in tables 1-401 and 1-407, as issued on 30 June 2023, at one and the same age. So the scheme reads the tables we do for a member who left first. That issue's two tables are kept beside the fixture for that check alone, from GAD's workbook, version 2023-04 ([SA-156](source-archive.md#sa-156)). The amounts can't be rebuilt, since the printed pay and membership don't explain them.

**Preserved pensions drawn early.** [`tests/preserved-early.test.ts`](../tests/preserved-early.test.ts) holds each section's factor for a member who left first to the printed cell of the table GAD's guidance names, and tests both sides of 55, of 60 and of 30 March 2000.

**A leaving either side of a statement, worked in the test.** [`tests/leaving-and-statement.test.ts`](../tests/leaving-and-statement.test.ts) holds one before it flat from its balance, and one after it to pay and rises worked by hand, with the [estimated years](#where-the-2015-sections-ledger-starts) on each side.

**Members with no 2015 Section pension, worked in the test.** [`tests/no-2015-service.test.ts`](../tests/no-2015-service.test.ts) takes one who left before the section opened and a McCloud member who left inside the remedy window through what they hold, each draw on either choice, and a year's pension input.

**Two years' service, worked in the test.** [`tests/qualifying-service.test.ts`](../tests/qualifying-service.test.ts) tests each rule of [the count](#two-years-qualifying-service) and each exemption on both sides of its line.

**NHSBSA's and the Scottish agency's partial retirement examples.** [`tests/partial-retirement.test.ts`](../tests/partial-retirement.test.ts) holds [partial retirement](#partial-retirement) to both printed ones ([SA-147](source-archive.md#sa-147), [SA-153](source-archive.md#sa-153)), on a member built to hold £10,000 and £2,000. Every other rule is worked by hand in the test that names its source, and what is taken and what is left add up to the whole. [`tests/pay-cuts.test.ts`](../tests/pay-cuts.test.ts) does the same for the cut in hours and the 12 months it has to last.

**The government's calculator, on how a share falls.** [`tests/partial-split.test.ts`](../tests/partial-split.test.ts) puts in the two pensions GAD's calculator started from for a member we made up, and holds the shares of each to the ones it gave, in five runs on each McCloud choice. The runs are our own record ([SA-166](source-archive.md#sa-166)), and back the test alone: the rule's sources are SI 2015/95 reg 31(2), NHSBSA's form ([SA-150](source-archive.md#sa-150)) and the calculator's own help text ([SA-175](source-archive.md#sa-175)). They test the order, and not what either pension is worth.

**A salary sacrifice, counted from its payslips.** [`tests/member-sacrifice.test.ts`](../tests/member-sacrifice.test.ts) and [`tests/ledger-sacrifice.test.ts`](../tests/ledger-sacrifice.test.ts) hold every route that reads pay to deductions counted by hand from the payslips each test declares: both cash series, a tax year's input, a final-salary year at a leaving date, and a part year.

**A pay path moves a pension only within its pay ratios.** A career average pension is a sum of each year's pay with positive weights, and the drawing's factor is the same either way, so the pension on a pay path over the pension on flat pay must lie between the smallest and largest ratio of the two pays over the years that accrued. [`tests/pay-growth-bounds.test.ts`](../tests/pay-growth-bounds.test.ts) asserts that bound; a figure outside it is the model wrong, not the assumption moving it.

**The election moves only the remedy window.** Revaluation multiplies each year's accrual and adds, so the 2015 Section's own award is identical under both elections; the test asserts it, and a difference there would mean the window leaked into the section's own years.

**Every printed factor.** Each GAD table and the promotional scale has a mirror CSV taken from the published PDF's text in a separate pass from the transcription, and [`tests/factor-table.test.ts`](../tests/factor-table.test.ts) and [`tests/pay-path.test.ts`](../tests/pay-path.test.ts) assert every cell. Which table each section reads is pinned by name in [`tests/section-factors.test.ts`](../tests/section-factors.test.ts), because the factor key is the pension age, not the section, and a section reading another's table would otherwise fail only by value.

