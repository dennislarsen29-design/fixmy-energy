# Tesla Powerwall 3 as a retrofit on an existing solar system with a failed string inverter (as of Nov 2026)

Method note: energylibrary.tesla.com could not be fetched from the research sandbox (DNS blocked), so Tesla figures below come from search-result extracts of Tesla's own datasheets/manuals, not a full read of each page. Treat exact numbers as "per Tesla docs, confirm against the current NA datasheet before quoting."

## 1. Official Powerwall 3 specs

### Takeaway
One Powerwall 3 = 13.5 kWh usable, 11.5 kW AC continuous (NA), a built-in solar inverter with 6 MPPTs and up to 20 kW DC of solar, 89% round-trip (solar→battery→home), 10-yr warranty at 70% retained energy (US). Up to 3 Expansion units (13.5 kWh each) per system.

### Cited Findings
- Usable energy 13.5 kWh per unit; warranty retention is "expressed as a % of 13.5 kWh rated capacity" — [Tesla Powerwall Warranty US](https://digitalassets.tesla.com/tesla-contents/image/upload/Powerwall_Warranty_US-EN.pdf)
- NA datasheet: maximum continuous discharge 11.5 kW AC, 48 A max continuous current; configurable off-grid PV-only continuous up to 15.4 kW (−20 °C to 25 °C) — [Powerwall 3 Datasheet NA](https://digitalassets.tesla.com/tesla-contents/image/upload/powerwall-3-datasheet-na-en.pdf)
- Integrated inverter: 6 MPPTs, maximum solar system size 20 kW DC (STC) — [Powerwall 3 DC System Sizing](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-E43D0BF8-6B91-469A-813A-C3EFC27D87DB.html); [Tesla Powerwall 3 Specifications](https://service.tesla.com/docs/Public/Energy/Powerwall/Powerwall-3-with-Gateway-3-Installation-Manual-NA-EN/GUID-EC527BC7-4750-4425-BBC4-DB8C000339B3.html)
- DC charging: up to 5 kW DC continuously from solar into the battery while inverting up to 11.5 kW AC (≈16.5 kW total); with Expansion units, 8 kW DC charging (≈19.5 kW total) — [Powerwall 3 DC System Sizing](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-E43D0BF8-6B91-469A-813A-C3EFC27D87DB.html)
- Per-MPPT: MPPT voltage range 60–480 V DC; max continuous current 13 A (Imp) per MPPT (some sheets list 15 A); MPPT 1↔2 and 5↔6 can be jumpered to 26 A for higher-current strings — [Powerwall 3 Datasheet NA](https://digitalassets.tesla.com/tesla-contents/image/upload/powerwall-3-datasheet-na-en.pdf); [PW3 Integrated Inverter Architecture White Paper](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/WhitePaper/InverterArchitecture/en-gb/Powerwall-3-Integrated-Inverter-Architecture-White-Paper.pdf)
- CONFLICT: the white paper states DC input range 60–550 V DC (nominal 450 V) — vs 60–480 V MPPT range on the datasheet. Likely 480 V = MPPT tracking window, 550 V = absolute max input. Design to cold Voc ≤ 550 V and operating Vmp inside 60–480 V. — [White Paper](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/WhitePaper/InverterArchitecture/en-gb/Powerwall-3-Integrated-Inverter-Architecture-White-Paper.pdf)
- Efficiency: 97.5% solar→home/grid (CEC weighted); 89% solar→battery→home/grid — [Powerwall 3 Datasheet NA](https://digitalassets.tesla.com/tesla-contents/image/upload/powerwall-3-datasheet-na-en.pdf)
- Motor start: 185 A LRA per unit appears in Tesla's PW3 design guide and EU/UK datasheets; Tesla's "How Powerwall Works" page lists a 106 A LRA motor-start figure (CONFLICT — possibly older/other product wording) — [Backup Loads Supported per Powerwall Quantity](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-981C7C77-F13D-4ECC-9A25-A8211957A4B9.html); [How Powerwall Works](https://tesla.com/support/energy/powerwall/learn/how-powerwall-works)
- Warranty (US): 10 years, 70% energy retention, unlimited cycles for self-consumption / time-based control / backup; requires reliable internet connection, otherwise coverage may drop to as little as 4 years. UK/NL/CH and fr-CA warranties say 80%. — [Powerwall Warranty US](https://digitalassets.tesla.com/tesla-contents/image/upload/Powerwall_Warranty_US-EN.pdf); [EnergySage warranty overview](https://energysage.com/energy-storage/battery-warranties-overview/tesla-powerwall-warranty)
- Expansion: maximum system (7) units — up to (4) Powerwall 3 with up to (3) Expansion units; expansions floor-stacked behind a PW3; expansions on a Follower PW3 (not the Leader) will not function — [Powerwall 3 Expansion Units](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-2F106183-5E3F-4B53-B407-F0BA7DD06211.html); [Powerwall 3 Datasheet AU](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/Datasheet/en-au/Powerwall-3-Datasheet-AU-EN.pdf)
- An Expansion unit adds energy (13.5 kWh) but no additional inverter power (the Leader PW3's 11.5 kW is the ceiling) — consistent with reseller listings "up to 3 per Powerwall 3 (40.5 kWh additional)" — [Solar Electric Supply](https://www.solarelectricsupply.com/tesla-power-wall-3-expansion)

### Inferences
- With one PW3 + up to 3 Expansions you get 13.5–54 kWh but still only 11.5 kW of output; a second PW3 (not an Expansion) is what adds power and LRA headroom.
- Round-trip loss ~11% means every kWh shifted to the evening costs ~1.12 kWh of solar.

### Gaps
- Could not read the current NA datasheet revision in full (fetch blocked); peak/10-second power rating for NA not confirmed in results.
- Operating temperature range not captured.

## 2. Landing existing strings on PW3 to replace a dead string inverter

### Takeaway
Yes for plain string systems (e.g. SMA, Fronius, older string inverters): strings land directly on the PW3's MPPT inputs, but every string must get Tesla Mid-Circuit Interrupters (MCIs) on the roof. No for SolarEdge-with-optimizers unless the optimizers are removed. Microinverter systems (Enphase) are AC-coupled, not landed on PW3, and AC coupling has restrictions with the newer gateways.

### Cited Findings
- "Third party MLPE solutions, such as optimizers, are not compatible with Powerwall 3" — [PW3 Design Considerations](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-3E19662A-E501-47DB-81AE-E9EC19735B8B.html); [SolarQuotes support](https://support.solarquotes.com.au/hc/en-us/articles/13622321554575-Can-I-use-a-Tesla-Powerwall-3-to-add-a-battery-to-my-existing-Enphase-SolarEdge-or-other-solar)
- PW3 meets NEC 2017/2020/2023 690.12(B)(1)/(B)(2) rapid shutdown only with Tesla MCIs installed within PV strings — [Meeting Rapid Shutdown Requirements](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-2FA56577-85F2-4569-8D5A-3DCC1D46B6FD.html)
- "MCI(s) are required for each PV string connected to Powerwall 3, even on systems where Rapid Shutdown (RSD) requirements do not apply" (incl. ground mounts/carports) — [Install Mid-Circuit Interrupters](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/InstallManual/BackupSwitch/en-us/GUID-625E7988-04F4-4E73-8D8A-EB02A3A1A7DF.html)
- MCI quantity/placement is governed by the UL 3741 PVHCS listing for the module/racking combination (e.g. one racking system needs MCIs at string ends and where strings span mounting planes); a "generic PV array" listing exists for retrofits — [MCI UL 3741 Addendum](https://energylibrary.tesla.com/docs/Public/Solar/General/Datasheet/PhotovoltaicHazardControlSystem/en-us/Addendum-MCI-Powerwall-PV-Inverter-UL-3741-Compliance-EN.pdf); [Solar Retrofit PVHCS Generic Array datasheet](https://energylibrary.tesla.com/docs/Public/Solar/Retrofit/Datasheet/PhotovoltaicHazardControlSystem/GenericPhotovoltaicArray/en-us/SolarRetrofit-Datasheet-PhotovoltaicHazardControlSystem-GenericPhotovoltaicArray.pdf)
- PW3 On/Off switch is UL 1741 certified as the RSD initiator (labelled per NEC 690.56(C)); a remote System Shutdown Switch can be added where required — [Appendix D: Solar Rapid Shutdown](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/InstallManual/BackupSwitch/en-us/GUID-B7166E35-0EA0-43E8-9997-9654D8A5C2E3.html)
- Wiring: each string to its own MPPT (String 1 → MPPT 1+/1−); verify each string's Voc against the planset; Tesla troubleshooting for a low-voltage string = move it to another MPPT to see if the fault follows the string — [Make PV Power Connections](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/InstallManual/BackupSwitch/en-us/GUID-2F9B249F-50C2-4EDE-972B-271F0A3ECD8B.html); [Powerwall 3 is Under Producing](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/DeviceSetupGuide/en-us/GUID-07092079-CB35-4906-9055-187A86DFCF6B.html)
- Tesla's FAQ claims PW3 is "compatible with all major solar inverter brands" (meaning AC-coupled existing inverters), and the design guide references AC-coupled solar sizing — [What to expect with Powerwall 3](https://tesla.com/support/energy/powerwall/learn/what-expect-powerwall-3)
- CONFLICT on AC coupling: a PW3 design guide (distributor copy) says PW3 is "not yet compatible" with AC-coupled solar when paired with Backup Switch or Gateway 3; only Backup Gateway 2 supports AC-coupled in that version — [PW3 Design Guide (Solar Electric Supply copy)](https://solarelectricsupply.com/media/sparsh/product_attachment/PW3_Design_Guide.pdf); Tesla's current system-design page references AC-coupled sizing — [Design Considerations](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-3E19662A-E501-47DB-81AE-E9EC19735B8B.html)
- SolarEdge's own alternative is a SolarEdge home-battery/hybrid inverter that keeps optimizers; SMA's own alternative for legacy string inverters is Sunny Boy Smart Energy — [SolarEdge retrofit](https://solaredge.com/uk/solutions/retrofit); [SMA replacement manuals](https://manuals.sma.de/STPSxx-20/en-US/11276749451.html)

### Inferences
- SMA / Fronius / other plain string arrays: strong PW3 candidates (removes the dead inverter purchase; MCIs + roof work become the main added labor). Check each string: Vmp inside 60–480 V, cold Voc ≤ 550 V, Imp ≤ 13 A (or jumper MPPTs).
- SolarEdge: PW3 only if every optimizer is removed (full roof labor, possibly re-stringing because optimized strings are often long, then MCIs). Often cheaper to stay on SolarEdge or use a different battery; quote both.
- Old systems with failed DC conductors/connectors or ground faults will throw PW3 isolation/MCI self-test alerts — the array should be tested (IR/Voc) before committing.

### Gaps
- No primary Tesla statement found on whether AHJs require full 690.12 compliance on an existing array when only the inverter is replaced; Tesla requires MCIs regardless, so this is moot for PW3.
- No reliable real-world retrofit labor/MCI cost data found.

## 3. Backup: whole-home vs partial, central A/C, unit count for a ~69 kWh/day LA home

### Takeaway
Whole-home backup uses the Backup Switch (meter-collar style, up to 200 A service with Form 2S meter) or Gateway 3. Each PW3 can start loads up to 185 A LRA; a typical central A/C compressor's nameplate LRA decides 1 vs 2 units or a soft starter. A 69 kWh/day home cannot be fully covered by one unit.

### Cited Findings
- Inrush limited to 185 A LRA per PW3; use the A/C nameplate LRA; example: 200 A LRA motor needs (2) PW3 (370 A); if LRA exceeds units × 185 A, add Powerwalls, move the A/C off backup, or use low-voltage load shedding — [Backup Loads Supported per Powerwall Quantity](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/SystemDesign/en-us/GUID-981C7C77-F13D-4ECC-9A25-A8211957A4B9.html)
- PW3 supports a load-shedding feature to keep large loads (e.g. HVAC) from overloading the system off-grid — [Load Shedding Feature](https://energylibrary.tesla.com/docs/Public/EnergyStorage/Powerwall/3/InstallManual/BackupSwitch/en-us/GUID-570320A6-25C3-48F1-B96D-7CFB4E1FF573.html)
- Soft starters: owner anecdotes mixed (some report Tesla rejecting them; one failure after a year); vendor claims most central A/C don't need one with PW3's 185 A — anecdotal/marketing — [Tesla Motors Club thread](https://teslamotorsclub.com/tmc/threads/2xpowerwall-whole-house-backup-hvac-sure-start-problem.180361/page-2); [Boston Solar](https://www.bostonsolar.us/?p=7766)
- Backup Switch installs whole-home; up to 200 A service with Form 2S meter socket; Gateway 3 supports whole-home with PW3 (a Tesla manual note says partial-home is not possible on PW3 with Gateway 3) — [PW3 Design Guide](https://solarelectricsupply.com/media/sparsh/product_attachment/PW3_Design_Guide.pdf); [Supported Configurations](https://service.tesla.com/docs/Public/Energy/Powerwall/Powerwall-3-with-Gateway-3-Installation-Manual-NA-EN/GUID-79918FB9-3068-4E1D-9599-A26D7AEAD331.html)
- Off-grid with PV, a PW3 can be configured up to 15.4 kW continuous (cool temps) — [Datasheet NA](https://digitalassets.tesla.com/tesla-contents/image/upload/powerwall-3-datasheet-na-en.pdf)

### Inferences (labelled estimates, not sourced)
- 69 kWh/day summer ≈ 2.9 kW average; with heavy afternoon/evening A/C, the 4–9 pm window plausibly holds 25–35 kWh. One PW3 (13.5 kWh, ~12 kWh delivered after losses) covers roughly a third to half of that window; two PW3 (27 kWh, 23 kW) cover most of it. Overnight use beyond that comes from the grid.
- Outage: one PW3 + restored solar can run the house through a sunny day, but a full summer night with A/C will likely drain 13.5 kWh in ~4–6 hours. Two units, or load-shedding the A/C, is the realistic whole-home plan.
- A 3–5 ton compressor typically runs ~3–5 kW, within 11.5 kW continuous; the start (LRA) is the real constraint — read the condenser nameplate (many modern 3–4 ton units are ~80–150 A LRA; older/larger units can exceed 185 A) [typical ranges, not sourced].
- Expansion units add hours of backup but not start capacity; for A/C start margin choose a second PW3.

### Gaps
- No source quantified the 4–9 pm share of usage for LA homes; the split above is an assumption to replace with the customer's interval (Green Button) data.

## 4. Degradation and round-trip efficiency

### Takeaway
89% solar→battery→home round-trip; warranty guarantees ≥70% of 13.5 kWh (~9.45 kWh) at 10 years in the US, unlimited cycles.

### Cited Findings
- 89% round trip; 97.5% solar direct — [Datasheet NA](https://digitalassets.tesla.com/tesla-contents/image/upload/powerwall-3-datasheet-na-en.pdf)
- 70% retention at 10 years, unlimited cycles (US); requires internet connection for full term — [Powerwall Warranty US](https://digitalassets.tesla.com/tesla-contents/image/upload/Powerwall_Warranty_US-EN.pdf)
- PW3 chemistry is LFP (per EnergySage review) — [EnergySage PW3 review](https://www.energysage.com/energy-storage/best-home-batteries/tesla-powerwall-battery-complete-review/) (chemistry claim not verified on Tesla's sheet in these results)

### Gaps
- No independent field-degradation dataset for PW3 found; 70% is a warranty floor, not an expected value.

## 5. Installed cost, California 2025–2026 (market estimates)

### Takeaway
~$13,000–$16,500 installed for one PW3 in California before incentives; no federal tax credit for homeowner-purchased systems installed in 2026.

### Cited Findings
- EnergySage national typical: ~$13,473 installed before incentives (~$998/kWh), May 2026 — [EnergySage PW3 review](https://www.energysage.com/energy-storage/best-home-batteries/tesla-powerwall-battery-complete-review/)
- EnergySage California average for ~13 kWh storage: $13,958 (range $11,864–$16,052), not PW3-specific — [EnergySage local data](https://www.energysage.com/local-data/energy-storage-cost/ca/sacramento-county/sacramento/)
- California installer estimates: ~$13,000–$16,500 per single PW3 installed (2026) — [NRG Clean Power](https://nrgcleanpower.com/learning-center/how-much-does-a-tesla-powerwall-3-cost/)
- Panel upgrade can add $1,500–$3,500 (single-source estimate) — [Jouleio](https://jouleio.com/blog/tesla-powerwall-cost/)
- Federal 25D credit not allowed for expenditures made after Dec 31, 2025; third-party-owned (lease/PPA, e.g. Participate-style) systems may still use the 48E business credit through 2027 — [IRS energy credit FAQs](https://www.irs.gov/EnergyCreditFAQs); [Solar.com](https://www.solar.com/learn/trump-and-the-fate-of-the-30-solar-tax-credit/)
- Municipal utility rebates exist (e.g. Pasadena Water & Power up to $550/kWh, single-source); LADWP status not found — [search summary of homebackuplab / installer pages](https://homebackuplab-site.pages.dev/tesla-powerwall-3-cost.html) (low-quality source, verify)

### Inferences
- A retrofit replacing a dead string inverter adds MCIs + roof labor but saves a ~$2–4k replacement inverter; net installed price likely lands in the same $13–17k band for one unit (estimate).
- For an LA customer: LADWP vs SCE territory changes rate plan and rebate eligibility — confirm utility first.

### Gaps
- No PW3-retrofit-specific (MCI-on-old-array) price data found. LADWP battery rebate amount not verified. SGIP current budget/amounts not researched here.

## 6. Tesla app modes: Time-Based Control, Self-Powered, Storm Watch

### Takeaway
Time-Based Control does TOU arbitrage against the utility rate plan entered in the app (learns usage for ~a week); Self-Powered stores excess solar for later home use; Storm Watch overlays either mode and charges to full ahead of weather-service watches/warnings (needs grid charging allowed).

### Cited Findings
- Time-Based Control: works with TOU rate plans; charges/discharges to exploit price differences ("energy arbitrage"); may take ~7 days to learn usage — [Time-Based Control](https://www.tesla.com/support/energy/powerwall/mobile-app/time-based-control)
- Self-Powered: charges from otherwise-exported solar, discharges later to meet home demand — [Powerwall Modes](https://www.tesla.com/support/energy/powerwall/mobile-app/powerwall-modes)
- Storm Watch: triggered by severe-weather watches/warnings for the area; charges Powerwall to full; works with a low backup reserve in either mode; requires Grid Charging enabled; opting out reverts to the prior mode for that event — [Storm Watch](https://www.tesla.com/support/energy/powerwall/mobile-app/storm-watch)
- Sunrun's standard California (Solar Billing Plan / NEM 3) setup: Time-Based Control, 20% reserve, Storm Watch on — [Sunrun configuring Powerwall](https://www.sunrun.com/configuring-powerwall)

### Inferences
- On a NEM 2.0 customer (high export credit), Time-Based Control mainly avoids peak imports; on NEM 3/net billing it also avoids low-value daytime exports. The rate plan must be set correctly in the app (e.g. SCE TOU-D-PRIME / TOU-D-4-9, or LADWP's TOU plan) — plan names not verified here.

### Gaps
- Whether Time-Based Control will grid-charge on a NEM 2.0 interconnection (grid charging can affect ITC/NEM rules) was not researched.
