# LADWP residential rates and solar net metering (for a Powerwall 3 retrofit estimate)

Method note: every page fetch failed from the research sandbox (ladwp.com, acquia.ladwp.com, energysage.com, openei.org all blocked by network policy). Everything below comes from web-search result summaries/snippets, mostly secondary sources (installer and rate-aggregator blogs). Nothing below was read directly off an LADWP rate schedule PDF. Treat every number as "needs confirmation against LADWP's current Schedule R-1 and NEM guidelines" before quoting it to a customer.

## 1. R-1A (tiered) vs R-1B (time-of-use): prices, seasons, periods, charges, and whether the TOU spread supports battery shifting

### Takeaway
R-1B has three periods (High Peak weekdays 1–5 pm, Low Peak weekdays 10 am–1 pm and 5–8 pm, Base all other hours incl. weekends/holidays). The High Peak premium only exists in the high season (June–September); in Oct–May High and Low Peak appear priced the same. Reported summer 2026 spread is ~35.1¢ High Peak vs ~26.5¢ Base (≈8.6¢/kWh); outside summer the spread is ~2–2.5¢/kWh. That is a small differential for battery arbitrage.

### Cited Findings
- Seasons: high season June–September, low season October–May; applies to both standard and R-1B; billing periods crossing a season boundary are prorated by billing days. Older LADWP docs phrase summer as June 1–September 30. — [LADWP residential rates (snippet)](https://ladwp.com/account/customer-service/electric-rates/residential-rates); [LADWP Electric Rate Summary 7/1/2019](https://webprod.ladwp.com/sites/default/files/documents/Electric_Rate_Summary_effective_7_1_2019_with_factors_referenced_rev1.pdf)
- R-1B periods: High Peak 1:00–4:59 pm weekdays; Low Peak 10:00 am–12:59 pm and 5:00–7:59 pm weekdays; Base = all other hours; weekends and holidays are Base all day. — [solar.com](https://www.solar.com/learn/understanding-ladwp-electric-rates/); [heliosenergyglobal](https://heliosenergyglobal.com/guides/ladwp-rates-explained); [North Hollywood Toyota](https://www.northhollywoodtoyota.com/blog/ladwp-time-of-use-ev-charging-rates). One source ([NRG Clean Power](https://nrgcleanpower.com/learning-center/peak-hours-california/)) lists Low Peak only as 10 am–1 pm, conflicting on the evening block.
- R-1B service charge: $12.00/month (appears on LADWP's own R-1B table snippet; also NRG). — [LADWP residential rates (snippet)](https://ladwp.com/account/customer-service/electric-rates/residential-rates); [NRG Clean Power](https://nrgcleanpower.com/learning-center/peak-hours-california/)
- R-1B Jan–Mar 2026 (low season), all-in consumption charges: High Peak $0.27647, Low Peak $0.27647, Base $0.25293/kWh (vs Jan–Mar 2025: $0.25172 / $0.25172 / $0.22818). → low-season spread ≈ 2.35¢/kWh, and High = Low Peak. — [NRG Clean Power 2026 guide](https://nrgcleanpower.com/learning-center/preparing-for-ladwp-utility-rate-increase/)
- R-1B Jul–Sep 2026 (high season): High Peak ~35.12¢/kWh (up from ~33.02¢ in 2025), Base ~26.54¢/kWh. → high-season spread ≈ 8.6¢/kWh. — [heliosenergyglobal rate changes 2026](https://heliosenergyglobal.com/guides/ladwp-rate-changes-2026); [cali-energy](https://cali-energy.com/blog/ladwp-electric-rates-explained-2026); [greencalculus](https://greencalculus.com/data/ladwp-electricity-rates/)
- Another aggregator shows summer High Peak ~36.01¢, Low Peak ~30.17¢, Base ~27.42¢ (and an inconsistent winter Base of 27.81¢); it labels these estimates. — [callmepower](https://callmepower.com/ca/utility/ladwp)
- R-1A (standard tiered) is BIMONTHLY: Zone 1 Tier 1 = first 700 kWh, Tier 2 = next 1,400 kWh, Tier 3 above; Zone 2 Tier 1 = first 1,000 kWh, Tier 2 = next 2,000 kWh, Tier 3 above. (Older 350/700 and 500/1,000 figures are the old monthly allotments, superseded.) — [LADWP residential rates (snippet)](https://ladwp.com/account/customer-service/electric-rates/residential-rates); [solar.com](https://www.solar.com/learn/understanding-ladwp-electric-rates/)
- R-1A prices: June 2025 Tier 1/2/3 ≈ 22.8 / 28.6 / 37.3¢ (solar.com, from LADWP postings May 2025); Jul–Sep 2026 ≈ 26.41 / 32.27 / 40.97¢ (electricchoice, unverified); "Tier 1 27.29¢" 2026 headline (cali-energy). — [solar.com](https://www.solar.com/learn/understanding-ladwp-electric-rates/); [electricchoice](https://www.electricchoice.com/electricity-prices-by-state/california/los-angeles/); [cali-energy](https://cali-energy.com/blog/ladwp-electric-rates-explained-2026)
- Standard residential minimum charge: $10/month plus adjustment factors. — [energysage (snippet)](https://www.energysage.com/solar/net-metering/ladwp/)
- LADWP rates change quarterly via pass-through adjustment factors (Energy Cost Adjustment filings for periods starting Oct 1 2025 and Apr 1 2026; a resolution effective Jan 1 2026); current structure has "capped" and incremental rate ordinances. — [LADWP ECA filing Apr 1 2026](https://webprod.ladwp.com/sites/default/files/2026-04/Energy%20Cost%20Adjustment%20Expenditures%20for%20the%2012-Month%20Period%20Commencing%20April%201%2C%202026.pdf); [LADWP ECA filing Oct 1 2025](https://webprod.ladwp.com/sites/default/files/2025-10/Energy%20Cost%20Adjustment%20Expenditures%20for%20the%2012-Month%20Period%20Commencing%20October%201%2C%202025.pdf); [LADWP pass-through factors page](https://www.ladwp.com/account/understanding-your-rates/approved-expenditures-water-and-power-pass-through-adjustment-factors)

### Inferences
- Pure TOU arbitrage value of a Powerwall 3 on LADWP R-1B is small: ~8.6¢/kWh only on summer weekday afternoons (1–5 pm), ~2–2.5¢ otherwise, and $0 on weekends. Example: shifting ~10 kWh/weekday × ~87 summer weekdays × $0.086 ≈ $75; plus ~10 kWh × ~174 other weekdays × ~$0.024 ≈ $42 → order of $100–150/yr before round-trip losses (~10%). For a ~17,000 kWh/$5,300 household that is roughly 2–3% of the bill.
- Note the High Peak window (1–5 pm) is mid-afternoon, when an existing solar array is still producing, so the battery's main peak job may be covering 4–5 pm and Low Peak 5–8 pm, reducing even this small value.
- For a customer on R-1A (tiered), a battery does not reduce tier consumption at all if exports are netted 1:1; arbitrage value ≈ $0.
- The customer's ~$5,300/yr on ~17,000 kWh implies ~31¢/kWh average, consistent with heavy Tier 2/3 or summer peak usage.

### Gaps
- Exact current (Q4 2026) R-1B per-period $/kWh from LADWP's own schedule; whether R-1B has its own tiers; Zone of this customer; exact Low Peak summer price. Could not open ladwp.com.
- Whether a 2026 LADWP rate ordinance was adopted: search found no confirmed 2026 Council approval of a new electric rate ordinance (only 2016 five-year action and quarterly factor changes).

## 2. Billing cycle

### Takeaway
LADWP bills residential customers every two months (bimonthly), and the R-1A tier allotments are stated per bimonthly period.

### Cited Findings
- Bimonthly billing with bimonthly tier breakpoints (700/1,400 Zone 1; 1,000/2,000 Zone 2). — [LADWP residential rates (snippet)](https://ladwp.com/account/customer-service/electric-rates/residential-rates); [solar.com](https://www.solar.com/learn/understanding-ladwp-electric-rates/)
- Bills spanning June 1 or Oct 1 are prorated between seasons by billing days. — [LADWP residential rates (snippet)](https://ladwp.com/account/customer-service/electric-rates/residential-rates)

### Inferences
- When reading the customer's bills, each bill is ~60 days; a "summer ~69 kWh/day" figure ≈ 4,100 kWh per bill.

### Gaps
- None material beyond confirming the customer's zone.

## 3. LADWP Net Energy Metering: credit value, TOU crediting, true-up, cap, 2025–2026 changes

### Takeaway
LADWP is a municipal utility not bound by CPUC NEM 3.0; secondary sources consistently say it still offers retail 1:1 net metering in 2026, with no adopted change found. On R-1B, sources say exports are credited at the price of the TOU period in which they occur; on R-1A, a kWh exported offsets a kWh bought regardless of hour. Excess credits roll forward; how a leftover annual surplus is treated is disputed (no expiry/no payout vs a reduced rate at 12 months).

### Cited Findings
- LADWP still offers 1:1 (retail) net metering and is not governed by CPUC's NEM 3.0 decision. — [energysage](https://www.energysage.com/solar/net-metering/ladwp/); [solar.com LA 2026](https://www.solar.com/ca/los-angeles/); [greenenergycalc](https://greenenergycalc.com/guides/solar-panels-los-angeles-ladwp-net-metering-2026/)
- On R-1B, each export is credited at the price of its time block; exports during 1–5 pm earn the High Peak price. — [heliosenergyglobal](https://heliosenergyglobal.com/guides/ladwp-rates-explained); [cali-energy](https://cali-energy.com/blog/ladwp-electric-rates-explained-2026); [qcellsnearme](https://qcellsnearme.com/ladwp-solar-net-metering/). One source loosely says "exported power is credited at your rate plan's energy price" and another cites "~$0.22/kWh" export credit — conflicting/less specific.
- On R-1A, net is kWh-for-kWh regardless of time (total output decides). — [heliosenergyglobal](https://heliosenergyglobal.com/guides/ladwp-rates-explained)
- Credits: never expire / roll forward indefinitely; can't offset taxes or non-energy charges; balance on account closure goes to zero with no further compensation (stated in LADWP's NEM Guidelines). — [energysage](https://www.energysage.com/solar/net-metering/ladwp/); [LADWP NEM Guidelines (Apr 2021 technical mod.)](https://www.ladwp.com/sites/default/files/2023-09/NEM%20Guidelines%20%28with%20April%202021%20technical%20modification%29%20%281%29.pdf)
- Conflict: an installer blog says remaining excess at the end of a 12-month cycle "is typically compensated at a reduced rate." — [ohmsnap](https://www.ohmsnap.com/blog/ladwp-solar-guide-2026). Not verified; contradicts the "banked, never paid out, never expire" description.
- LADWP has discontinued its Solar Incentive Program (per its NEM guidelines); NEM application goes through the Solar Automated Meter Spot website. — [LADWP Amended NEM Guidelines Jan 2021](https://www.ladwp.com/sites/default/files/documents/LADWP_Amended_Net_Energy_Metering_Guidelines_Document_January_2021_.pdf); one 2026 blog claims SIP still offers an upfront rebate ([search snippet, energysage/other](https://www.energysage.com/solar/net-metering/ladwp/)) — contradicted by LADWP's own guideline doc.
- LADWP's VNEM (virtual NEM, multifamily) pilot had changes proposed July 2025 (City Clerk file 25-0936); outcome not found and it is not the single-family NEM tariff. — [City Clerk 25-0936](https://cityclerk.lacity.org/onlinedocs/2025/25-0936_misc_2_08-14-25.pdf)

### Inferences
- Because LADWP NEM is retail 1:1 with (on R-1B) TOU-period crediting, a kWh exported at noon (Low Peak) and imported at 6 pm (Low Peak) is a wash; only the shift from Base/Low Peak into High Peak (summer weekdays) has value — and that is the ~8.6¢ spread above. Battery bill savings for an existing NEM customer here are therefore minimal; the case is backup/resilience, not savings.
- If the customer is on R-1A, battery bill savings are essentially zero under 1:1 netting.

### Gaps
- LADWP's official annual true-up/net surplus compensation rate (if any) and any system-size cap (historically NEM was limited to system ≤ 1 MW and sized to load) — not confirmed.
- Whether LADWP has adopted or proposed a successor tariff in 2026 — no evidence found either way.

## 4. Does adding a battery change NEM status; interconnection requirements for storage

### Takeaway
Adding a battery to an existing LADWP NEM system requires a new interconnection application (same small-system form, reporting existing and added capacity). No source found says storage alone changes the NEM status; no LADWP-specific "charge-from-solar-only" rule was found.

### Cited Findings
- LADWP small-system interconnection application asks for battery kW AC and kWh, and total ESS nameplate kWh including existing; upgrades list prior size, added capacity and total. — [LADWP Small System IA Tip Sheet 03/21/24](https://www.ladwp.com/sites/default/files/2024-04/Small%20System%20IA%20Tip%20Sheet%2003.21.24_v5_rae.pdf)
- LADWP interconnection page covers NEM, BESS and cogeneration requests; process changes "undergoing implementation." — [LADWP interconnection requests](https://www.ladwp.com/ladwp/faces/wcnav_externalId/c-gg-csp-interconnectreq)
- LADWP Electric Service Requirements Section 8i (design guide for energy storage) exists and is being updated for battery safety. — [LADWP Design Guide ESR 8i (2024)](https://webprod.ladwp.com/sites/default/files/2024-05/Design%20Guide-ESR%20Section%208i.pdf); [LADWP news on permitting storage](https://ladwpnews.com/update-on-status-of-ladwp-permitting-customer-energy-storagebattery-systems/)
- Interconnection questions: SolarCoordinator@ladwp.com. — [LADWP interconnection requests](https://www.ladwp.com/ladwp/faces/wcnav_externalId/c-gg-csp-interconnectreq)

### Inferences
- Because LADWP's NEM is still retail 1:1 for everyone, there is no "grandfathered tier" to lose the way CPUC NEM 1.0/2.0 customers can; the risk of losing NEM status by adding storage appears low, but confirm with the Solar Coordinator.
- City of LA (LADBS) building/electrical permit plus LADWP inspection/meter work is expected, but no source here specified the steps.

### Gaps
- Whether LADWP requires non-export or solar-only charging for NEM-paired storage; whether increasing PV at the same time changes anything; LADBS permit specifics. Not found.

## 5. LADWP battery / storage incentives and VPP programs (2026)

### Takeaway
No general residential battery rebate from LADWP was found. The only LADWP storage incentive is the state-funded SGIP Residential Solar & Storage Equity program for low-income (≤80% AMI) households (~$1,100/kWh storage). A $5,000 whole-home battery incentive exists only in the HOME LA pilot for Palisades fire rebuilds. DSGS is an aggregator-run VPP pilot; no direct homeowner payment amounts found.

### Cited Findings
- LADWP participates only in AB 209-funded SGIP Residential Solar and Storage Equity, for low-income single-/multi-family; single-family eligibility ≤80% AMI (e.g., family of four ≤ $121,150); battery-only or solar+battery allowed; $280M statewide, >$32M allotted to LADWP; possible waitlist. — [LADWP SGIP FAQ (snippet)](https://acquia.ladwp.com/residential-services/solar-programs/self-generation-incentive-program/self-generation-incentive-program-sgip-frequently-asked-questions-faqs); [LAist via now.solar, Jan 2026](https://now.solar/2026/01/19/some-ladwp-customers-can-get-free-solar-panels-and-battery-storage-heres-how-laist/)
- Incentive levels: $1,100/kWh storage, $3,100/kW solar; intended with the federal credit to cover full cost. — [CPUC SGIP equity fact sheet](https://webproda.cpuc.ca.gov/-/media/cpuc-website/divisions/energy-division/documents/self-generation-incentive-program/sgip-fact-sheet---residential-solar-and-storage-equity_ver2.pdf)
- CPUC said LADWP would open applications before end of 2025; 2026 open/closed status not confirmed. — [CPUC SGIP](https://www.cpuc.ca.gov/sgip)
- HOME LA pilot: $5,000 whole-home battery incentive for projects affected by January 2025 wildfires; new construction/major renovation; first come, first served. — [LADWP news, HOME LA](https://ladwpnews.com/resilient-rebuilding-city-launches-new-home-la-pilot-program-to-help-palisades-residents-rebuild-more-resilient-sustainable-homes/)
- DSGS pilot: LADWP invites behind-the-meter VPP aggregators (Incentive Option 3); application dated Sept 2024; no homeowner payout figures found. — [LADWP DSGS application Option 3](https://acquia.ladwp.com/sites/default/files/2024-09/LADWP%20DSGS%20Program%20Application%20-%20Option%203%20%289.20.24%29.pdf); [LADWP DSGS page](https://ladwp.com/commercial-services/programs-and-rebates-commercial/demand-side-grid-support-dsgs-program)
- LADWP's broader Demand Response program is aimed at businesses. — [DOE Better Buildings](https://betterbuildingssolutioncenter.energy.gov/implementation-models/ladwp-using-demand-response-support-los-angeles-grid-and-reduce-emissions)
- Federal residential (25D) credit reportedly ended after 2025. — [solar.com LA 2026](https://www.solar.com/ca/los-angeles/) (verify; CLAUDE.md's own notes treat federal credit amounts as unconfirmed)

### Inferences
- For a typical (non-low-income) LA homeowner, the realistic incentive stack for a Powerwall 3 in 2026 is $0 from LADWP; possible VPP revenue only through a Tesla/aggregator DSGS enrollment if available in LADWP territory (unconfirmed amounts).
- If the household qualifies by income, SGIP equity at $1,100/kWh × 13.5 kWh ≈ $14,850 could cover most of a PW3.

### Gaps
- Current SGIP equity application status/waitlist in LADWP territory; whether Tesla Virtual Power Plant / DSGS is open to LADWP residential customers in 2026 and what it pays. Not found.
- No "Customer-Sited Battery" or standalone LADWP battery rebate found in any source.
