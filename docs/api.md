# @casomoltd/nhs-pay — API reference

Every export by domain, one line each. `npm run check` fails if these tables and `src/index.ts` disagree, in either direction. For signatures and full doc comments, read the module source or the shipped `dist/*.d.ts`.

## Scales (`scales.ts`)

The tax year is always the caller's: this library reads no clock, so every function that compares a pay round with the tax year in force takes that tax year as an argument.

| Export                   | Description                          |
| ------------------------ | ------------------------------------ |
| `afcPayYears`            | Pay years one nation publishes AfC scales for |
| `afcPayYearFor`          | The AfC pay year a nation holds for a scheme year (`held`), or why none: `notHeld`, before the held years; `awaited`, after them, up to the round after the tax year given |
| `AFC_PAY_YEAR_KINDS`     | The kinds `afcPayYearFor` returns    |
| `afcScaleSource`         | The document publishing a nation's AfC scales for a year |
| `latestAfcYear`          | The most recent AfC year a nation has published |
| `payRoundLag`            | Rounds a pay year sits behind a tax year (negative if ahead) |
| `isPayRoundInReach`      | True where a pay year is at most one round from a tax year, the one rule for pricing a round under a tax year |
| `latestRoundLag`         | Rounds a nation's newest scale sits behind a given tax year |
| `isAwaitingPayAward`     | True while a nation still pays an older round than a given tax year |
| `assertLatestRoundsInReach` | Fails if any nation's newest scale is out of reach of a given tax year |
| `getAfcScales`           | Bands for a pay year and nation, each with its ladder, salary range and source |
| `afcPointOf`             | One AfC point by band and label, with its band's points, as a `PayLadder`; throws if absent or ambiguous |
| `AFC_CURRENT_YEAR`       | England's latest AfC pay year, read from its table |
| `AFC_PREVIOUS_YEAR`      | The pay year before it               |

**Types:** `AfcPayYearLookup`, `AfcBandMeta`, `ScalePoint`, `PayLadder` (a scale's points and the member's own)

## AfC band IDs (`afc-band.ts`)

| Export         | Description                   |
| -------------- | ----------------------------- |
| `AFC_BANDS`    | Band key-to-ID mapping        |
| `AFC_BAND_IDS` | Ordered array of all band IDs |

**Types:** `AfcBandId`

## Welsh living wage (`published/wales-living-wage.ts`)

| Export              | Description |
| ------------------- | ----------- |
| `WALES_LIVING_WAGE` | Welsh living-wage floor: the annual figure and the LWF hourly rate it is set against, as one published pair |

**Types:** `WalesLivingWage`

## Pay year (`pay-year.ts`)

| Export                | Description                                  |
| --------------------- | -------------------------------------------- |
| `schemeYearOfPayYear` | The scheme year a pay year's round runs over |
| `payYearStartDate`    | The day a pay year starts: 1 April of the year it opens in |
| `paidInArrears`       | Whether a document issued on a date landed after its pay year began, so the year's first months are owed as arrears |

## Band 1 (`scales.ts`)

| Export     | Description |
| ---------- | ----------- |
| `afcBand1` | Band 1 for a nation and year; throws `ScaleUnavailable` for a year the nation has not published |

**Types:** `AfcBand1`, `AfcBand1Published`

Band 1 is **not** in `AFC_BANDS` and is not a rung of the ladder, because adding it shifts every index that reads the band list by position. `afcBand1(year, nation)` is a lookup beside the ladder instead.

It answers for all four nations: Scotland, Wales and Northern Ireland read off each nation's own circular, England off the NHS Employers pay-scales page. Where the publisher says the band is closed to new entrants, `note` carries that wording — so a consumer reads the closure status rather than typing the list of which nations closed it. Scotland has no note, because its circular states no closure and gives Band 1 a full pay journey.

## ISO dates (`iso-date.ts`)

The two date precisions this library holds, kept apart by the compiler. Both are ISO text at runtime and stay JSON-safe; the brand exists because handing one reader the other's precision fails OPEN — it builds an Invalid Date, every comparison against one is false, and the value then passes every date rule downstream. How a `Date` is built and read back is the model's rule: [*A date names a calendar day*](how-it-works.md#a-date-names-a-calendar-day).

| Export         | Description                                      |
| -------------- | ------------------------------------------------ |
| `isoDate`      | The only way to mint a `YYYY-MM-DD` (shape check) |
| `isoMonth`     | The only way to mint a `YYYY-MM` (shape, and a   |
|                | month from 01 to 12)                             |
| `monthOf`      | The month a date falls in — the one place a day  |
|                | is deliberately dropped                          |
| `firstOfMonth` | A month read as its first day — the one          |
|                | sanctioned widening to date precision            |
| `monthToDate`  | A `YYYY-MM` as a `Date`, on the 1st              |
| `isoToDate`    | A `YYYY-MM-DD` as a `Date`, parsed by parts      |
| `isoDateOf`    | A `Date` as its `YYYY-MM-DD`, read by parts      |

**Types:** `IsoDate`, `IsoMonth`

## Cited documents (`document-source.ts`, `sources.ts`)

Every published document a figure is read from, as one record each. A consumer citing "where these figures come from" reads the record rather than keeping its own copy of the url.

| Export                    | Description                             |
| ------------------------- | --------------------------------------- |
| `DocumentSource`          | A cited document, and the accessor that |
|                           | answers whether it is still the newest  |
|                           | one expected to exist (`currencyAt`)    |
| `SOURCE_CURRENCIES`       | What `currencyAt` answers: `current`, `lapsed`, or `unknown` where no successor date is recorded |
| `AFC_ENGLAND_SCALES_2025` / `AFC_ENGLAND_SCALES_2026` | NHS Employers' AfC pay-scale pages, one per year |
| `AFC_NI_2025`             | NI AfC pay arrangements circular        |
| `AFC_SCOTLAND`            | Scottish AfC pay circular, both years   |
| `AFC_SCOTLAND_36_HOUR_WEEK` | The circular setting Scotland's       |
|                           | full-time week to 36 hours (conditions, |
|                           | not scales — it moves no salary)        |
| `AFC_W_01_2026`                   | Welsh pay letter: the living-wage floor |
| `AFC_W_02_2025` / `AFC_W_02_2026` | Welsh AfC pay circulars         |
| `PC_MD_1_2026_R2`         | England's medical & dental circular     |
| `PCS_DD_2025_01`          | Scotland's 2025/26 M&D circular         |
| `PCS_DD_2025_01_ADDENDUM` | Its Residents Addendum — a separate document carrying the training grades at a different uplift |
| `PCS_DD_2026_01` / `PCS_DD_2026_02` | Scotland's 2026/27 round, split across training and non-training grades |
| `MD_W_01_2025` / `MD_W_01_2026` | Welsh M&D circulars               |
| `HSC_TC8_05_2025`         | NI's medical & dental circular          |
| `AP_FACTSHEET_2026`       | NHSBSA's additional pension factsheet: the purchase limit and unit |
| `NHSBSA_STATEMENT_GUIDE` / `NHSBSA_ESTIMATE_GUIDE` | NHSBSA's two pages saying a statement is as at 31 March: what a member reads off it, and what an estimate is based on. Each a `PageSource`: the pages print no date, so each carries the day it was read, never an issue date |
| `DHSC_PETITION_779519`    | DHSC's response to petition 779519 on who the 2028 rise reaches |
| `FA2004_SCH36_PARA_23ZB`  | The Act paragraph that keeps a protected pension age through the 2028 rise; paye-calc models it, and holds no source records |
| `SPPA_NHS_CIRCULAR_2025_09` | SPPA's statement of who keeps 55 in the Scottish scheme |

**Types:** `DocumentSourceFields`, `SourceCurrency`, `PageSource` (an undated publisher page and the day it was read)

Five kinds of document live here and the difference is load-bearing: the instrument that ENACTED an award, the circular that PUBLISHES a pay scale, the letter that sets an allowance, a scheme statement (a factsheet or a government response), and legislation. Each is a `DocumentSource`, except a publisher page that prints no issue date, which is a `PageSource`. They diverge in every nation — England's 2026-27 medical award was enacted by a written ministerial statement while its salaries are printed in a Pay & Conditions circular — so a pay table must cite the scale circular, not the award's source. Reach one by navigation: `post.scaleSource`, a `GradeMeta`'s `source`, an `AfcBandMeta`'s `source`, or `afcScaleSource(year, nation)`.

`url` is always the publisher's own link. Archived copies are inventoried in `docs/source-archive.md`, which is their one home.

## Pay awards (`award.ts`)

| Export           | Description                                     |
| ---------------- | ----------------------------------------------- |
| `afcAward`       | The AfC award for a year/nation (throws if none)|
| `anyNationSettled` | Whether any nation settled a family's round that year |
| `awardFamilyFor` | Which family's award covers a pay scale          |
| `awardsFor`      | Awards touching a pay scale, newest year first  |
| `backdatedMonths`| Whole months of back pay a late award's first payslip carries; undefined where no landing month was published |
| `changesFor`     | Awards AND agreed-but-unstated changes, newest  |
| `AWARD_FAMILIES` | The staff groups an award is announced for      |

**Types:** `AwardFamily`, `ForthcomingChange`, `PayAward`, `PayChange`, `PayScaleId`

An award record is self-describing — it carries its nation, year and family, the instrument that enacted it, and the scales it covers — so a consumer cites provenance rather than hand-typing it. A `Post` reaches its own award with `post.award`, which needs no argument.

A `ForthcomingChange` is a change agreed but not yet expressible as a percentage — an accepted offer, a contract replacement. It carries no `pct` by design, so a consumer cannot render a figure the source never stated; the magnitude stays prose beside the cited instrument until a circular makes it a `PayAward`.

## Pay rounds (`pay-round.ts`)

| Export     | Description                                           |
| ---------- | ----------------------------------------------------- |
| `payRound` | Where a nation's round has got to, as at a given time  |

**Types:** `PayRound`, `RoundStatus`

A derived view over the award table and the published scales, so a page asks one question instead of assembling the answer from the award's `kind`, its dates and a document's currency. The status is a closed union — `overdue`, `forthcoming`, `pending`, `unconfirmed`, `inPayment` — and `pending` expires to `unconfirmed`, never to `inPayment`: nothing here observes whether money arrived, and only `confirmedInPay` on the award records that it did. `paymentCheckedOn` on the award is the day somebody last looked for an official statement that it did and found none; it never changes the status, and separates a checked `unconfirmed` round from one nobody has looked at. `SourceCurrency` answers a different question, document shelf-life, and is not a pay state.

## AfC allowances (`allowances.ts`)

| Export                            | Description                        |
| --------------------------------- | ---------------------------------- |
| `sessionAllowance`                | One named per-session allowance    |
|                                   | for a tax year                     |
| `afcSessionAllowances`            | Every per-session allowance for a  |
|                                   | nation and year                    |
| `SESSION_ALLOWANCES`              | Per-session allowance identifiers  |

**Types:** `SessionAllowance`, `SessionAllowanceId`

A flat cash payment per on-call session, uplifted by the same award as the scales but published as a rounded cash figure, so it is transcribed rather than derived. The lookup returns `undefined` where no AfC instrument setting one has been transcribed — which is not the same as none being payable: the medical & dental circulars set an allowance of the same name, annual by nodal point, which this AfC lookup does not answer for. Sleep-in payments are not modelled — Scotland's circular is silent on them.

## Revaluation (`revaluation.ts`)

| Export                   | Description                          |
| ------------------------ | ------------------------------------ |
| `IN_SERVICE_REVALUATION` | Published rates by scheme year       |
| `revaluationFor`         | Published rate for a scheme year     |
| `ACTIVE_REVAL_BONUS_PCT` | The 1.5 points added to CPI          |
| `activeRatePct`          | CPI + 1.5, a negative CPI carried through |
| `RevaluationYear`        | One Order: CPI, date applied, SI, derived active rate |

These are the scheme's published record. Which projection reads them — a cash run on `createPublishedPrices`, never today's money — is [*Which series applies a published Order*](how-it-works.md#which-series-applies-a-published-order).

## Pension (`pension.ts`)

| Export                   | Description                          |
| ------------------------ | ------------------------------------ |
| `getPensionTiers`        | Member tiers for a tax year/nation   |
| `pensionTierRate`        | Contribution rate (%) for a salary   |
| `lookupPensionTier`      | Full tier info for a salary          |
| `getPensionTiersVO`      | Tiers as a `PensionTiers` lookup VO  |
| `PensionTiers`           | Value object over one year's tiers   |
| `getEmployerPensionRate` | Employer rate + levy for a nation    |
| `getPensionScheme`       | Nation's scheme + its member-rate    |
|                          | citation for a year                  |

**Types:** `PensionTier`, `EmployerPensionRate`, `NhsPensionScheme`

## Member benefits (`member/benefits.ts`)

A member's benefits across every section they hold (the 1995, 2008 and 2015 Sections), with the McCloud remedy window where they have one. Built once from what the member told us, then given what happens next, one event at a time. The sections themselves are internal; how each values its service, and the rules over the whole set, are in [`how-it-works.md`](how-it-works.md#a-members-benefits-across-sections).

| Export               | Description                                    |
| -------------------- | ---------------------------------------------- |
| `memberBenefits`     | Build a member's benefits: what they hold, and |
|                      | methods for what happens next                  |
| `between`            | A `Span` from one day to another, or to null   |
|                      | while it's still going                         |
| `SECTIONS`           | The three section ids                          |
| `REMEDY_BASES`       | The remedy elections: none, legacy, 2015 basis |
| `PAST_YEARS`         | The cash ruler's past years: assumed, or the   |
|                      | published Orders                               |
| `REMEDY`             | The remedy's eligibility date, window, rollback|
| `SECTION_OPENED`     | The day the 2008 and 2015 Sections opened      |
| `PERIOD_KINDS`       | A period's kind: ordinary, or the remedy window|
| `PAY_MEASURES`       | How a final-salary section measures final pay  |
| `ACCRUALS`           | How a section accrues: final salary or career  |
|                      | average                                        |
| `CASH_CHOICES`       | The cash a drawing takes: automatic, maximum,  |
|                      | or a stated amount                             |
| `FACTOR_SOURCES`     | Where a factor came from: a table, or why none |
| `FACTOR_APPLIES`     | Which benefit a factor applies to: pension,    |
|                      | lump sum, or 2015 additional pension           |
| `factor2015`         | The 2015 Section factor for a benefit drawn on |
|                      | a date, early or late                          |
| `firstYearOver`      | An `AllowanceOutlook`, an [estimate](how-it-works.md#the-annual-allowance-an-estimate). `firstOver` is the first tax year a member's input runs over the standard Annual Allowance of the tax year today falls in, on any option compared, or null. `roughFrom` is the first year whose input is rough, or null |
| `ALLOWANCE_STATUS`   | A reading's status: over or clear |

**What a member does next** is a method on `MemberBenefits`, and each gives new benefits and changes nothing it was called on. Which can follow which is in [`how-it-works.md`](how-it-works.md#what-happens-next).

| Method | What it does |
| --- | --- |
| `chooseMcCloud(basis)` | Says which rules the remedy window counts on, once, before a draw or a pension input. Anything that happens before 1 April 2022 has to come first |
| `leave(on)` | Leaves all NHS work; `on` is the last day |
| `optOut(on)` | Stops building and keeps working; `on` is the last day |
| `rejoin(on)` | Starts building again, in the 2015 Section; `on` is the first day, from 1 April 2015 on |
| `draw(on, {sections, cash})` | Takes everything held in the sections named, and returns a `Drawn` |
| `retirePartially(on, {share, hoursKept, cash})` | Takes a share of everything, legacy first, and works on for fewer hours from that day, which are [taken to last](how-it-works.md#fewer-hours); returns a `Drawn` ([the rules](how-it-works.md#partial-retirement)) |

`now()` is what they hold today. `pensionInputPeriod(taxYearEnd, assumedCpi)` gives one tax year's input as paye-calc's `PensionInputPeriod`, and the year is paye-calc's `TaxYearEnd`, from its `taxYearEndFor(date)`; how each arrangement is valued is in [`how-it-works.md`](how-it-works.md#a-years-pension-input).

**Types:** `AllowanceInput`, `AllowanceOutlook` (what `firstYearOver` returns), `AllowanceReading`, `AllowanceStatus`, `AllowanceYear`, `Member`, `StatementBalance` (a 2015 Section balance off an Annual Benefit Statement, at a scheme year's 31 March), `Membership` (time in one section, as the member declares it: the section and a `Span`; [what a gap between two does](how-it-works.md#gaps-in-service)), `Span` (a run of days, both ends included, its end null while it's still going), `ClosedSpan` (one that has ended), `FinalSalaryRun` (membership, the final pay it was priced on and how that was measured; [why an award can have several](how-it-works.md#final-pay-across-a-gap)), `DeclaredPay`, `MemberPay`, `Sacrifice` (a salary sacrifice, dated by the month; [the rule](how-it-works.md#a-salary-sacrifice-comes-off-pensionable-pay)), `Assumptions`, `CashChoice`, `MemberBenefits`, `McCloudBasis` (a `RemedyBasis` a remedy member chooses between), `Taking` (what a draw takes: the sections, and the cash), `PartialTaking` (what a partial retirement takes: the share of everything, the hours kept and the cash), `Drawn` (one draw: the pension, the cash, the benefits after it and the working), `PastYears`, `LegacyRules`, `Section2015Walk`, `RulerLedgers`, `Award`, `Factored`, `Holdings`, `ServicePeriod`, `SectionId`, `LegacySectionId`, `FactorOutcome`, `Applies2015`, `PayMeasure`, `RemedyBasis`

An `Award` carries its pension and its automatic lump sum each as a `Factored`: the figure before its own factor (`beforeFactor`), after it (`after`), and the factor itself (`factor`, null on a lump sum the rules do not pay); the factors are in [`how-it-works.md`](how-it-works.md#a-members-benefits-across-sections). A `Drawn` carries the 2015 Section's own walk, a `Section2015Walk`, under `section2015` where the draw took it in full, and `MemberBenefits` carries it until then, less what a partial retirement took; it's the current pot's where a member has [two](how-it-works.md#the-2015-section-across-a-gap), and null where they have none. A `Section2015Walk` holds `ledgers` (a `RulerLedgers`: the walk in cash and in today's money, the same objects as the award's own `ledgers`), `estimatedHistory` (the years before a statement) and `curve`; each type is in [*Pension ledger*](#pension-ledger-pension).

`remedyWindow`, beside `section2015` on both, is the [McCloud years on 2015 rules](how-it-works.md#the-mccloud-years-on-2015-rules), a `Section2015Walk` too. Add it to `section2015` for the whole 2015 pension of a member on those rules.

A `MemberBenefits` also says:

- `legacy`: the rules of each legacy section the member holds, a `LegacyRules` each, and empty for a 2015 Section member.
- `elections`: the McCloud options there are to choose between, and empty where there's no choice or it's made.
- `allowanceLeft`: the Lump Sum Allowance no draw has used.
- `inputRoughFrom`: the first tax year whose pension input is [rough](how-it-works.md#the-annual-allowance-an-estimate), or null.

## Pay path (`pay-path.ts`)

GAD's promotional pay index from the 2020 valuation, which builds a member's pay in the years they did not declare. How a pay path is put together, and why one curve serves the past and the future, is in [`how-it-works.md`](how-it-works.md#a-members-pay-in-every-scheme-year).

| Export               | Description                                    |
| -------------------- | ---------------------------------------------- |
| `promotionalIndex`   | GAD's index at an age: 100 at 25, the two      |
|                      | non-manual columns averaged                    |
| `PAY_BASES`          | What a year's pay rests on: the four bases     |
| `buildPayPath`       | A member's pay in every scheme year, declared  |
|                      | or built on the index, on one cash series      |

**Types:** `PayPath`, `YearPay` (a year's pay after any salary sacrifice, and what came off it), `PayBasis`, `PaidMonths` (a run of calendar months a member is paid for, from an `IsoMonth`), `PartYearPay` (a part year's pay before sacrifice and the sacrifice taken in its months; [the rule](how-it-works.md#a-salary-sacrifice-comes-off-pensionable-pay))

A path belongs to the cash series it is built on, the third argument to `buildPayPath`: a salary sacrifice is fixed in cash, so its value in today's money depends on that series. Besides a year's pay, a path answers for a part year, for a year's pay before any sacrifice, and for the sacrifice in a run of months ([the rule](how-it-works.md#a-salary-sacrifice-comes-off-pensionable-pay)). `wholeTimePay` answers for what a final-salary section reads, which a partial retirement's [cut in hours](how-it-works.md#fewer-hours) doesn't lower.

## Retirement factors (`factor-basis.ts`)

Every early or late factor is read through one door, verbatim from GAD's current issue of the consolidated workbook's tables. How a factor is chosen and rounded is in [`how-it-works.md`](how-it-works.md).

| Export               | Description                                    |
| -------------------- | ---------------------------------------------- |
| `factorProvenance`   | Citation facts for the 2015 Section main       |
|                      | pension's ERF or LRF table (0-420 or 0-421):   |
|                      | ref, issue and in-use dates, source workbook   |
| `erf2015For`         | 2015 Section ERF for a whole period before NPA |

The additional-pension late table, 0-422, has no citation accessor: a drawing that read it carries its provenance on its `FactorOutcome`.

**Types:** `FactorTableKind`, `FactorProvenance`, `GadTableProvenance` (the citation every GAD table carries)

## Pension projection (`pension-projection.ts`)

2015 CARE scheme: accrual → revaluation → ERF/LRF, its factors read through [the factor door](#retirement-factors-factor-basists). The rounding rules, and the order the steps apply in, are in [`how-it-works.md`](how-it-works.md). Commutation is **not** a stage of the projection — it has its own section below.

| Export               | Description                                    |
| -------------------- | ---------------------------------------------- |
| `projectPension`     | **Deprecated.** The 2015 Section on flat pay,  |
|                      | kept for that question until                   |
|                      | [#21](https://github.com/casomoltd/nhs-pay/issues/21); |
|                      | use `memberBenefits` for a member              |
| `retirementFactor`   | ERF/LRF factor and its table, vs NPA date     |
| `yearlyAccrual`      | One year's pension accrual (pay × 1/54)        |
| `ACCRUAL_RATE`       | 1/54 CARE accrual rate                         |

**Types:** `PensionProjectionInput` (`PensionStatementInput` | `PensionEstimationInput`, discriminated on kind), `PensionProjectionResult`, `ProjectionPoint`, `ProjectionMoney`, `RetirementFactor` (what `retirementFactor` returns)

The result carries the `Prices` the run used. Convert an EXTERNAL figure into these rulers through it — `prices.valueAt` — so the conversion uses the assumption the pension was actually projected at. Do not pass a figure the projection already reports through it: those arrive in both rulers already.

## Commutation (`commutation.ts`)

Exchanging annual pension for a tax-free lump sum, and the caps on it. A choice taken AT retirement, on a pension the projection has already produced — nothing in the projection calls into it.

The law takes the lowest of three limits, and the library applies two: the 25%-of-capital-value rule, and the Lump Sum Allowance. The third, the lump sum and death benefit allowance, is larger than the Lump Sum Allowance and never binds on what is modelled here. The scheme's only contribution here is the 12:1 rate. Which one binds, and why the allowance is applied to the today's-money figure, is in [`how-it-works.md`](how-it-works.md#the-two-caps-on-tax-free-cash).

| Export               | Description                                    |
| -------------------- | ---------------------------------------------- |
| `commute`            | Commutation at a fraction of the permitted     |
|                      | maximum, reported in both rulers, with each    |
|                      | ruler's limit and which limb set it            |
| `COMMUTATION_FACTOR` | £12 lump sum per £1 pension — the **only** NHS |
|                      | rule here; the rest are statutory              |
| `HMRC_LUMP_SUM_CAP_PCT` | 25 — the share of benefits HMRC lets you    |
|                      | take tax free                                  |
| `VALUATION_FACTOR`   | 20 — capital value is 20 × annual pension      |
| `LUMP_SUM_ALLOWANCE` | 268275 — the absolute cap, frozen in law       |
| `LUMP_SUM_AND_DEATH_BENEFIT_ALLOWANCE` | 1073100. It caps no lump sum here: 0.05% of it is the least pension a partial retirement can take from |
| `LUMP_SUM_CAPS`      | The two limbs, as typed keys                   |
| `nhsCommutationLimits` | The NHS binding of `CommutationLimits`: the  |
|                      | scheme's rate with the allowance left          |
| `standardLumpSumAllowance` | The whole Lump Sum Allowance, dated at   |
|                      | the run's own anchor                           |

**Types:** `CommutationResult`, `CommutationLimits`, `LumpSumLimit`, `LumpSumLimits`, `LumpSumCap`, `DatedAmount`

`CommutationLimits.prices` is the `Prices` the projection hands back on its result — not a loose rate. A bare number would be a second producer of the run's assumption, so nothing would stop a caller projecting at 2% and commuting at 3%.

`commute` takes a `ProjectionMoney`, not a bare number, so the ruler travels with the money: the allowance is a cash amount tested on a date, and a dateless figure cannot say which ruler it is in. Every field of `CommutationLimits` is **required** — each selects which answer you get, so a default would return a plausible-but-wrong figure to a caller who omitted it.

An NHS caller should not assemble that record by hand. Call `nhsCommutationLimits(result.prices, standardLumpSumAllowance(result.prices))`, or pass `MemberBenefits.allowanceLeft` where an earlier draw used some: required fields stop one being omitted, but nothing stops several call sites each pairing the constants their own way, and the allowance has to be dated at the anchor of the very prices that will convert it.

The result carries **two** `LumpSumLimit`s, one per ruler, not a single "which cap bound" flag. The rulers can genuinely disagree: `real` is the model run at zero CPI while the allowance is carried forward at CPI, so around the crossover the allowance binds in today's money while the scheme limb still binds in cash. Show the limit belonging to the ruler on screen.

The solver itself is not exported. It works in one ruler at a time, so its money arguments are bare numbers — putting that on the public API would reintroduce the ruler-less figure that `DatedAmount` exists to prevent.

Every reported figure is a pair: `ProjectionMoney` is `{nominal, real, asAt}`, cash and today's money at the date the figure falls on. The two come from **two runs of the model**, neither derived from the other — see [*Two rulers, one model*](how-it-works.md#two-rulers-one-model). `accruedNow` is the balance in force at the run date, and `todaysMoneyLedger` is the zero-inflation walk behind every `real` reading, so a consumer showing its working in today's money reads those rows rather than recomputing.

## Pension ledger (`pension/`)

The workings behind `projectPension`. Additive: nothing above changes, and a consumer reads these only when it wants to show the year-by-year record rather than the headline.

| Export               | Purpose                                        |
| -------------------- | ---------------------------------------------- |
| `buildLedger`        | Walk the scheme years into a `MemberLedger`    |
| `createPrices`       | The assumed rate + the pay conversion, one run |
| `createPublishedPrices` | The same, reading each year's Revaluation    |
|                      | Order where one exists                         |
| `inflationFactor`    | How much more a pound of one date's money is   |
|                      | than another's, in annual steps                |
| `TODAYS_MONEY_CPI`   | The CPI a today's-money run assumes: none      |
| `upliftsFor`         | The uplift rule for a phase — one operation    |
| `MEMBER_PHASES`      | The three phases a member passes through, in order: `active`, `deferred`, `inPayment` |
| `deferredRatePct`    | CPI, floored at zero (Pensions Increase)       |
| `seedFromStatement`  | Seed from a balance at a scheme year end       |
| `seedFromJoinDate`   | Seed from nothing banked, at a join date       |
| `SEED_BASES`         | The two bases a seed's opening figure can have: `given` (stated) or `derived` (from the join date) |
| `schemeYearEnd`      | Read a number as a `SchemeYearEnd`, the only   |
|                      | mint; a whole four-digit year                  |
| `schemeYearAfter` / `schemeYearBefore` | The scheme year after, or before, one |
| `schemeYearEndFor`   | The scheme year a date falls in                |
| `schemeYearClosedBy` | The scheme year already CLOSED by a date       |
| `schemeYearStartDate`| 1 April opening a scheme year                  |
| `schemeYearEndDate`  | 31 March closing a scheme year                 |
| `isSchemeYearEnd`    | Whether a date is a 31 March, the close of a scheme year |

**Types:** `MemberLedger`, `LedgerYear`, `LedgerRequest` (it takes each spell of service, and the last day of the last one, or null while the member is still building; [what a gap does](how-it-works.md#the-2015-section-across-a-gap)), `Withdrawal` (a share of the pot a [partial retirement](how-it-works.md#partial-retirement) takes, and the day it counts pay to), `AppliedWithdrawal` (the same on a year's row, with the amount it took), `LedgerSeed`, `SeedBasis`, `SchemeYearEnd` (a scheme year by the year its 31 March falls in; [why branded](how-it-works.md#definitions-and-key-dates)), `AppliedUplift`, `AppliedDrawing`, `AppliedLeaverAdjustment` (the leaver index adjustment on a leaving row, or on a withdrawal), `UpliftSource`, `MemberPhase`, `Prices`, `CpiEntry`, `CpiSource`, `EstimatedHistory`

The rules this walk implements — what a scheme year is, how the leaving year is counted, why there are two runs rather than a deflator, and which assumptions are declared — are in [`how-it-works.md`](how-it-works.md). This file stays the reference: names, and what each one means.

## Pension ages (`pension/ages.ts`)

What the minimum age means and what it leaves out is in [`how-it-works.md`](how-it-works.md#minimum-pension-age).

| Export                    | Description                               |
| ------------------------- | ----------------------------------------- |
| `normalPensionAge`        | 2015 Section NPA from date of birth: SPA  |
|                           | (legislated timetable), floor 65, whole   |
|                           | years (transitional cohorts round up)     |
| `LEGACY_PENSION_AGES`     | The 1995 and 2008 Sections' pension ages, |
|                           | which their factors are measured from     |
| `memberMinimumPensionAge` | Earliest age to draw on a day, from a     |
|                           | `JoiningHistory`                          |
| `mayDrawOn`               | Whether a member, by their                |
|                           | `JoiningHistory`, may draw on a day       |
| `firstJoinedOf`           | A member's first joining date             |
| `MPA_KEPT_AGE`            | The age the scheme gave every member a    |
|                           | right from, which earlier joiners keep    |
| `MPA_RISE_JOINED_AFTER`   | Last joining date the 2028 rise misses:   |
|                           | the day before paye-calc's cut-off        |

**Types:** `JoiningHistory`

## Take-home (`take-home.ts`)

| Export               | Description                                                     |
| -------------------- | --------------------------------------------------------------- |
| `nhsTakeHome`        | An NHS post's take-home, as a read-only `NhsTakeHomePay`        |

**Types:** `NhsPay` (taxable pay, pensionable pay and the member rate), `NhsTakeHomeOptions` (student loans and a tax code, both optional), `NhsTakeHomePay` (paye-calc's `TakeHomePay` without its setters, since the contribution is fixed for the pay given)

Both pays in `NhsPay` are required: a caller with no pay above the scale salary passes the salary as each.

## Working week (`working-week.ts`)

| Export           | Description                                         |
| ---------------- | --------------------------------------------------- |
| `afcWeeklyHours` | The full-time AfC week a pay round is built on      |
| `afcWeekInForce` | The full-time AfC week in force on a date (it turns on 1 April) |
| `hoursPerYear`   | Hours in a year at a given week (365/7 weeks)       |
| `annualiseHourly` | Convert an hourly rate to an annual salary at a given week |
| `contractWeekInForce` | The full-time week of the national contract a doctor's or salaried dentist's grade is employed on, in force on a date |
| `longestContractWeekInForce` | The longest full-time week any national contract held sets, in any nation, in force on a date |
| `CONTRACT_FAMILIES` | The contract families a week is counted for: Agenda for Change and the national medical and dental contracts |
| `standardWeek` | A contract family's full-time week in force on a date, in the unit the contract counts it in |
| `fteOf` | FTE for a contracted week, capped at 1; throws `RangeError` for a week in a unit the contract doesn't count in |
| `WEEK_UNITS` | The units a contract counts its week in: hours, programmed activities or sessions |

**Types:** `ContractFamily`, `ContractedWeek` (a count in a `WeekUnit`), `WeekUnit`

The documents each week comes from (the AfC circulars and handbook, and each doctor's and salaried dentist's terms and conditions) are in [`source-archive.md`](source-archive.md). The AfC week is held for 2025-26 and 2026-27 only, in every nation, so both AfC functions throw `RangeError` for a year no source sets. A contract week is held by nation for the scheme years `src/published/contract-weeks.ts` keys; `contractWeekInForce`, `longestContractWeekInForce`, `standardWeek` and `fteOf` throw `RangeError` for another year, and the first for a grade with no national contract. How a contracted week is counted is in [The contracted week](how-it-works.md#the-contracted-week).

## Medical and dental contracts (`medical-dental-contracts.ts`)

| Export | Description |
| ------ | ----------- |
| `MEDICAL_DENTAL_CONTRACTS` | The national contracts a doctor's or salaried dentist's full-time week is read from |
| `contractOfGrade` | The contract a grade is employed on; throws `RangeError` for a grade no national contract is read for |
| `MEDICAL_DENTAL_GRADE_IDS` | Every doctor's and salaried dentist's grade id, doctors first |

A grade's week is read through its contract by `contractWeekInForce`, under [Working week](#working-week-working-weekts).

**Types:** `MedicalDentalContractId`, `MedicalDentalGradeId`

## Pay elements (`pay-elements.ts`)

| Export              | Description                                              |
| ------------------- | -------------------------------------------------------- |
| `PAY_ELEMENT_KINDS` | The kinds of pay above the scale salary, one per kind of payslip line |
| `RRP_BASES`         | How a recruitment and retention premium is stated: a percentage or a fixed sum |
| `RRP_TERMS`         | A premium's term: long or short                          |

A `Post` prices each element and judges its pensionability in one place, `post.elementLines`, a `PayElementLine` per element (`element`, `pay`, `pensionable`); `grossPay` and `pensionablePay` sum it. Each rule and its source is in [Pay above the scale salary](how-it-works.md#pay-above-the-scale-salary).

**Types:** `PayElement`, `PayElementKind`, `PayElementLine`, `RrpBasis`, `RrpTerm`

## Posts & resolvers (`post.ts`, `role.ts`, `resolver.ts`)

The types below are the surface of a domain model set out in [`pay-frameworks.md`](pay-frameworks.md): what a framework is, why `Role` is discriminated by it, and where the library stops and the consumer begins. This section lists the exports; that one says why they are shaped this way.

| Export           | Description                              |
| ---------------- | ---------------------------------------- |
| `Post`           | Immutable salaried post; derives         |
|                  | take-home, pension tier and tax          |
| `NO_ADJUSTMENTS` | Empty `PostAdjustments` for a plain post, with no pay elements |
| `afcResolver`    | Build a `Post` from an AfC band + point  |

All resolvers implement `PayScaleResolver` (`availableGrades` / `fromSalary` / `latestYearFor`) and fail loud (`ScaleUnavailable`) for unpublished data. A resolver's `fromSalary(salary, identity)` builds an off-scale (`vsm`) `Post` from a salary and a `PostIdentity` (nation, pay year, tax year); `Post.fromSalary(salary, identity, role)` requires the `role`, so a post is never quietly off-scale. `fromPoint` and `fromScalePoint` take one query object naming the point and both years (`ScaleYears`, the pay year and tax year of a `PostIdentity`); the medical and dental queries carry the whole identity.

**Types:** `PostIdentity`, `PostAdjustments`, `Role`, `RoleKind`, `AfcRole`, `VsmRole`, `MedicalRole`, `DentalRole`, `AfcResolver`, `MedicalResolver`, `DentalResolver`, `NationScaleResolver`, `PayScaleResolver`, `ScaleYears`, `AfcPointQuery`, `AfcLabelQuery`, `GradePointQuery`, `GradeLabelQuery`, `SalaryRange`

## Medical & dental (`medical-grades.ts`, `medical-scales.ts`, `dental-grades.ts`, `dental-scales.ts`)

| Export                                   | Description                     |
| ---------------------------------------- | ------------------------------- |
| `getMedicalScales`                       | Doctor grades for a nation/year |
| `latestMedicalSource`                    | Newest medical (doctors') document a nation has published |
| `getDentalScales`                        | Dental grades for a nation/year |
| `medicalResolver` / `dentalResolver`     | Build a `Post` from grade+point |
| `MEDICAL_GRADES` / `DENTAL_GRADES`       | Grade key → grade id            |
| `MEDICAL_GRADE_IDS` / `DENTAL_GRADE_IDS` | Ordered grade id arrays         |
| `MEDICAL_PAY_YEARS` / `DENTAL_PAY_YEARS` | Years with published data       |
| `MEDICAL_FAMILY` / `DENTAL_FAMILY`       | Every read over a family's tables: years, scales, a grade's points and source, the newest year and the newest document |

**Types:** `MedicalGradeId`, `DentalGradeId`, `MedicalGradeMeta`, `DentalGradeMeta`, `GradeFamily`

`MEDICAL_FAMILY` and `DENTAL_FAMILY` are the full read surface over each family's tables. `getMedicalScales`, `getDentalScales`, `MEDICAL_PAY_YEARS`, `DENTAL_PAY_YEARS` and `latestMedicalSource` are their most-used reads, kept by name: each is the family's own method (`scalesFor`, `years`, `latestSource`), so the two cannot disagree.

## HCAS (`hcas-zone.ts`, `hcas.ts`)

| Export                    | Description                 |
| ------------------------- | --------------------------- |
| `HCAS_ZONE_IDS`           | Zone key-to-ID mapping      |
| `calculateHcasSupplement` | HCAS amount for base + zone |
| `grossSalary`             | Base + England's HCAS supplement for a region's zone in a pay year |
| `englandHcasZones`        | England's HCAS zones for a pay year |
| `hcasRateBand`            | The basic salaries between which a zone pays its percentage (below them its floor, above them its cap) |
| `isHcasZoneId`            | Type guard for zone IDs     |

**Types:** `HcasZoneId`, `HcasZone`, `HcasZones` (keyed by `HcasZoneId`: `englandHcasZones(year)['inner-london']`)

## HCAS PCTs (`hcas-pcts.ts`)

| Export        | Description                  |
| ------------- | ---------------------------- |
| `getHcasZone` | PCT → HCAS zone lookup       |
| `getHcasPcts` | All PCTs with zone, in order |

**Types:** `HcasPct`

## Regions (`regions.ts`)

| Export                | Description                          |
| --------------------- | ------------------------------------ |
| `AFC_REGIONS`         | Region key-to-ID mapping             |
| `ZONE_TO_REGION`      | HCAS zone → AFC region mapping       |
| `resolveRegion`       | Resolve region to its tax region and HCAS zone |
| `afcRegionToNation`   | Map region to paye-calc Nation       |
| `baseAfcRegion`       | A nation's region with no HCAS zone  |
| `afcRegionOf`         | The region for a nation and, in England, an HCAS zone; refuses a zone elsewhere |
| `afcRegionToHcasZone` | Map region to its HCAS zone (if any) |
| `isAfcRegionId`       | Type guard for region IDs            |

**Types:** `AfcRegionId`, `ResolvedRegion`

## Year labels (`year-label.ts`)

| Export      | Description                                   |
| ----------- | --------------------------------------------- |
| `yearLabel` | A pay or tax year as its sources print it: '2025/26' |

`yearLabel` is the only formatting export; how a page prints money and percentages is its own.

## Additional pension (`additional-pension.ts`)

Buying extra 2015 Scheme pension: how much to buy now for a pension wanted at drawing, and its price as a lump sum or monthly instalments, from GAD's purchase tables (0-703, 0-712 to 0-719) and, for the growth to drawing, its own late factor table (0-422). The member's Normal Pension Age comes from their date of birth, as it does everywhere else.

The purchase tables are GAD's current issue and price an election on any date. The only dates refused are the limit's: an election before `ADDITIONAL_PENSION_LIMIT.from` or on or after its `until` throws `AdditionalPensionUnavailable` with code `outside-dates`, as no limit is held for it.

| Export                      | Purpose                                 |
| --------------------------- | --------------------------------------- |
| `additionalPensionToBuy`    | The £250 units to buy now for a pension wanted at drawing, in today's money |
| `additionalPensionCost`     | A purchase's lump sum or monthly cost   |
| `ADDITIONAL_PENSION_UNIT`   | The £250 unit it is bought in           |
| `ADDITIONAL_PENSION_LIMIT`  | The most a member may buy, with its source |
| `ADDITIONAL_PENSION_COVERS` | Personal cover, or with dependants'     |
| `ADDITIONAL_PENSION_PAYMENTS` | A lump sum, or monthly instalments    |

**Types:** `AdditionalPensionPayment`, `AdditionalPensionPurchase`, `AdditionalPensionCover`

## Errors (`errors.ts`)

All data lookups fail loud rather than defaulting:

| Export                       | Thrown when                            |
| ---------------------------- | -------------------------------------- |
| `AmbiguousScalePoint` | A point label matched more than one point |
| `ScaleUnavailable`           | Unpublished nation/year/grade queried  |
| `PensionTiersUnavailable`    | No pension tiers for a year/nation     |
| `AwardUnavailable`           | No pay award for a year/nation         |
| `RetirementFactorOutOfRange` | Retirement period beyond the GAD table |
| `RuleUnsourced`              | A rule the library hasn't read: a payment's pensionability or rate with no source |
| `PayPathUnavailable`         | No current pay to build a pay path from |
| `AdditionalPensionUnavailable` | An additional pension purchase the tables do not price or the rules forbid; `code` says which |
| `ADDITIONAL_PENSION_REFUSALS` | The codes `AdditionalPensionUnavailable` carries |
| `BenefitNotModelled`         | Service or a drawing the library names but has not modelled; `code` says which, one of `NOT_MODELLED` |
| `BeforeStatement`            | A read [before a member's statement](how-it-works.md#where-the-2015-sections-ledger-starts), where no balance exists |
| `isBeforeStatement`          | Whether a date falls before the first one a statement answers (`statementAnswersFrom`), so a caller checks its dates by the library's own boundary |
| `STATEMENT_READS`            | The reads `BeforeStatement` refuses: a balance, a year's close |
| `NOT_MODELLED`               | The codes `BenefitNotModelled` carries, each with what it refuses in [how-it-works.md](how-it-works.md#scope) |

**Types:** `NotModelled`, `StatementRead`, `AdditionalPensionRefusal`

## Re-exports from paye-calc

| Export | Description |
| ------ | ----------- |
| `TAX_REGIONS`, `TAX_YEARS`, `YEAR_LABELS`, `NATIONS`, `NATION_KEYS` | Tax/nation registries; `YEAR_LABELS` is the neutral year labels |
| `TakeHomePay`, `GrossAnnual` | Take-home calculator core |
| `PensionBasis`, `PensionPercent`, `StudentLoanPlan` | Deduction enums |
| `nationToTaxRegion`, `getTaxYearConfig` | Helpers |

**Types:** `Nation`, `TaxRegion`, `TaxYear`, `PayYear`, `YearLabel`

`TaxYear` and `PayYear` are the same four labels carrying different meanings — the year whose tax rules apply, and the year whose pay scale a salary was published on. They are separate types because a nation whose award is not yet in payment is on one year for pay and another for tax, and one value used for both misprices the deductions. `YearLabel` is the unbranded union that keys lookup tables; the two branded types are for signatures and fields.
