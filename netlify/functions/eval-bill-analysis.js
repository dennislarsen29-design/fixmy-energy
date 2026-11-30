// Quoya Assist — utility bill reader for the Guided Solar Evaluation (2026-08-27, per Dennis).
//
// Fires automatically the moment a rep uploads the Utility Bill in the Eval Wizard's
// Consumption step. Reads that one document (photo or PDF) and extracts the numbers a
// rep needs for the pitch without having to do bill math by hand: total annual kWh
// consumption, the blended average rate per kWh, whether the account carries a CARE,
// FERA, or Medical Baseline discount, and the monthly + annualized dollar amount paid.
//
// Deliberately a separate, focused call from eval-analysis-background.js's full
// hardware/production diagnosis — this is one document, no web_search, and needs to
// come back fast enough to fill in a form while the rep is still standing there, not
// wait behind a multi-minute vision+search pass. Forced tool_choice (same pattern as
// finance-extract.js) so the reply is always machine-readable — no "no tool call" retry
// path needed for a single well-scoped extraction like this.
//
// This function has always properly sent a PDF bill as a `document` content block —
// the wizard tells reps "PDF is best" for the bill upload, so this path has to handle
// PDF correctly or it would silently fail on the exact format reps are steered toward.
// ⚠️ eval-analysis-core.js's toImageBlock had the matching gap (silently dropped any
// non-image content-type, PDF included, despite a comment claiming otherwise) — left
// unfixed here for a while as a separate pipeline, until reported live 2026-09-21
// ("Quoya couldn't read the file... it's a real pdf"). Fixed there using this exact
// content-type branch as the template, so both Quoya paths now handle PDF the same way.
//
// POST { billUrl, utility, lead: { address } }
// → { readable, utility_detected, annual_kwh, avg_rate_per_kwh, monthly_amount_paid,
//     annual_amount_paid, care, fera, medical_baseline, source, confidence, notes,
//     monthly_breakdown, reading_method }
// utility_detected (2026-09-28, per Dennis — "the select Utility feature is not
// necessary, if Quoya can pull the data from the bill they should read the name and
// select the correct utility") lets the Eval Wizard auto-fill which utility this is,
// read straight off the bill's own header, instead of requiring the rep to pick one
// manually before uploading.
//
// monthly_breakdown + reading_method (2026-09-30, per Dennis — "I don't know how it's
// coming up with annual consumption so showing each month is helpful... want Quoya to
// do reps job and then show the math to build credibility in the tool"). Real bill
// example that surfaced this: Jacob Stein's SDG&E bill has a genuinely readable
// "Electric Usage History" stacked bar chart — labeled y-axis gridlines at
// 0/148/296/444/592/740 kWh, On-Peak/Off-Peak/Super-Off-Peak color legend, 8 real
// monthly bars — but the model returned annual_kwh as a single-month extrapolation and
// explicitly said in notes it "could not transcribe reliable per-month figures" because
// individual bars carry no printed number. That's the wrong call: a labeled-gridline bar
// chart IS readable, the same way a rep standing at the kitchen table would read it — by
// eye, against the gridlines. The SYSTEM prompt below now instructs exactly that instead
// of permitting the punt, and monthly_breakdown is what makes the reasoning visible to a
// rep afterward (rendered as a table in the Eval Wizard) rather than a black-box annual
// number nobody can check. reading_method tells the UI (and the rep) how each figure was
// sourced — an exact printed table beats an eyeballed chart beats a single-month-only
// bill, and the UI shows that distinction rather than presenting all three the same way.
//
// ENV vars required: ANTHROPIC_KEY.

const MODEL = 'claude-sonnet-5';
const MAX_FILE_BYTES = 15 * 1024 * 1024; // raw bytes fetched from Storage, before base64

const ALLOWED_ORIGIN_HOSTS = new Set(['fixmy.energy', 'www.fixmy.energy']);
function originAllowed(event) {
  const h = event.headers || {};
  const src = h.origin || h.Origin || h.referer || h.Referer || '';
  if (!src) return false;
  try {
    const host = new URL(src).hostname.toLowerCase();
    if (ALLOWED_ORIGIN_HOSTS.has(host)) return true;
    if (host.endsWith('.netlify.app')) return true; // deploy previews
    return false;
  } catch (e) { return false; }
}

const cors = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (status, body) => ({ statusCode: status, headers: cors, body: JSON.stringify(body) });

const TOOL = {
  name: 'report_bill_analysis',
  description: 'Report what was found on the utility bill document.',
  input_schema: {
    type: 'object',
    properties: {
      readable: { type: 'boolean', description: 'False ONLY if the document could not be read at all — wrong file type, blank page, totally illegible. A bill that is readable but missing some figures is still readable=true; just leave those fields null.' },
      utility_detected: { type: 'string', enum: ['sdge', 'sce', 'ladwp', 'pge', 'rmp', 'nve', 'other', 'unknown'], description: 'Which utility issued this bill, read from the logo/header/company name printed on the document itself (e.g. "San Diego Gas & Electric" / "SDG&E" -> sdge, "Southern California Edison" -> sce, "Los Angeles Department of Water and Power" / "LADWP" -> ladwp, "Pacific Gas and Electric" / "PG&E" -> pge, "NV Energy" / "Nevada Power" -> nve). "other" if it is clearly a different CA utility (PG&E, SMUD, etc.) by name (SMUD, a city utility, etc.). "unknown" ONLY if the issuing utility genuinely cannot be identified from the document — never guess from a hint the rep may have typed elsewhere.' },
      annual_kwh: { type: 'number', description: 'Total annual electricity consumption in kWh. If monthly_breakdown covers 12 real months, this should be their sum. If monthly_breakdown covers fewer months (e.g. the homeowner recently moved in and only 6-8 months of real usage exist), still produce a best-effort full-year estimate by extrapolating the available months\' seasonal pattern, and say in notes that it is extrapolated from partial-year data. If no usage-history chart or table exists at all, estimate from the single month shown and say so in notes.' },
      avg_rate_per_kwh: { type: 'number', description: 'On a NEM True-Up statement (net kWh) return null — do not guess a rate. Otherwise: blended average price paid per kWh in dollars for the billing period shown (total electric charges divided by total kWh), e.g. 0.42. Not the highest tier rate — the effective blended average.' },
      monthly_amount_paid: { type: 'number', description: 'The dollar amount owed/charged on the most recent single billing period shown (before any true-up credit is applied).' },
      annual_amount_paid: { type: 'number', description: 'Total ELECTRIC dollars owed over the trailing 12 months. On a True-Up statement use the electric Subtotal (NEM charges + non-bypassable charges) — NEVER the Current Account Balance, which also includes gas, meter charges and carried-over past-due amounts. Prefer the True-Up statement\'s annual electric total if shown; otherwise estimate as monthly_amount_paid x 12 (adjust for known seasonal swings if visible) and say so in notes.' },
      annual_nem_charges: { type: 'number', description: 'NEM True-Up statements only: the YTD Totals "NEM Charges" figure (electric energy charges before applied credits) in dollars. Null otherwise.' },
      annual_credits_applied: { type: 'number', description: 'NEM True-Up statements only: the YTD Totals "Applied Credits" figure as a POSITIVE dollar amount. Null otherwise.' },
      annual_non_bypassable: { type: 'number', description: 'NEM True-Up statements only: the "Non-Bypassable Charges" dollar amount. Null otherwise.' },
      care: { type: 'boolean', description: 'True if the bill shows CARE (California Alternate Rates for Energy) enrollment — look for a "CARE Discount" / "CARE" credit or line in the charges, a "CARE" or "California Climate Credit/CARE" notice, or a low-income rate schedule such as DR-LI / E-CARE / TOU-DR-CARE in the rate name. Only true when actually printed on the bill.' },
      fera: { type: 'boolean', description: 'True only if the bill explicitly shows FERA (Family Electric Rate Assistance) discount enrollment.' },
      medical_baseline: { type: 'boolean', description: 'True only if the bill explicitly shows a Medical Baseline allowance/adjustment.' },
      source: { type: 'string', enum: ['true_up', 'monthly_bill', 'unknown'], description: 'true_up = a 12-month True-Up/annual statement was read (most accurate annual figures). monthly_bill = only a single month\'s bill was available (annual figures are an estimate). unknown = could not tell.' },
      generation_provider: { type: 'string', enum: ['sdcp', 'cea', 'utility', 'other_cca', 'unknown'], description: 'Who supplies the ELECTRICITY (generation), read from the bill text. sdcp = the bill says energy is provided by San Diego Community Power. cea = Clean Energy Alliance. utility = the utility itself (e.g. SDG&E bundled service, no community choice provider). other_cca = another community choice aggregator. unknown = not stated. Only report sdcp when SDCP is actually printed on the bill.' },
      nem_version: { type: 'string', enum: ['1', '2', '3', 'none', 'unknown'], description: 'Net Energy Metering version printed on the bill, usually in the Net Energy Metering Summary table ("Version NEM 1.0/2.0") or on a True-Up statement. 3 = NEM 3.0 / Net Billing Tariff. none = the bill shows no solar/NEM at all. unknown = not stated. Only what is printed; never infer from the year.' },
      nem_start_date: { type: 'string', description: 'ONLY an explicit interconnection / system-approval date if the bill prints one. The "Start Date" in the NEM Summary table is usually the start of the current annual true-up period (it moves every year): do NOT return that. Null if no interconnection date is printed.' },
      billing_days: { type: 'number', description: 'Number of days in THIS document\'s current billing period, read from the printed service/billing period dates (e.g. 6/25/26 to 8/22/26 = 58). LADWP and some city utilities bill every TWO months (~56-64 days); SDG&E/SCE/PG&E bill monthly (~28-33 days). Null only if no period dates are printed.' },
      period_kwh: { type: 'number', description: 'Total electric kWh used in THIS billing period, exactly as printed (the whole period, even if it is two months).' },
      period_amount_paid: { type: 'number', description: 'Total ELECTRIC charges for THIS billing period in dollars, exactly as printed for the whole period (exclude water, sewer, trash, gas). For a two-month bill this is the two-month total.' },
      statement_period_end: { type: 'string', description: 'The END date of the billing period (or the statement/True-Up date) printed on THIS document, as YYYY-MM-DD. Used to tell which of several uploaded bills is the most recent. Null/omit only if no date is printed anywhere.' },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
      notes: { type: 'string', description: 'Anything the rep should know before trusting these numbers: illegible sections, which figures are estimated vs. actual, an unusual rate schedule, multiple accounts/meters on one bill, etc. Empty string if nothing to flag.' },
      reading_method: { type: 'string', enum: ['table_exact', 'chart_estimated', 'single_month_only', 'none'], description: 'table_exact = an exact numeric usage table (e.g. a NEM True-Up summary table) was printed and read directly, no eyeballing needed. chart_estimated = monthly_breakdown was derived by visually reading a bar chart against its labeled axis gridlines — this is expected and normal, not a fallback to apologize for. single_month_only = this bill shows only the current billing period, no history chart or table at all. none = no usable monthly usage data found anywhere on the document.' },
      nem_summary_rows: {
        type: 'array',
        description: 'ONLY for a Net Energy Metering (NEM) True-Up statement or any bill that prints a "Net Energy Metering Summary" / NEM history table (usually near the end of the PDF, rows by Bill Date). Return EVERY row of that table, one entry per Bill Date, including rows for earlier months of the true-up year. Do not skip rows and do not stop at the months that also appear in the usage chart. Leave empty only if the document has no such table.',
        items: {
          type: 'object',
          properties: {
            bill_date: { type: 'string', description: 'The row\'s Bill Date as YYYY-MM-DD (e.g. 06/05/2025 -> 2025-06-05).' },
            total_kwh: { type: 'number', description: 'The Total kWh printed on that row (net, as printed; may be negative). If only On/Off/Super-Off-Peak are printed, their sum.' },
            on_peak_kwh: { type: 'number' }, off_peak_kwh: { type: 'number' }, super_off_peak_kwh: { type: 'number' }
          },
          required: ['bill_date', 'total_kwh']
        }
      },
      monthly_breakdown: {
        type: 'array',
        description: 'One entry per real month visible in a usage-history chart (e.g. "Electric Usage History") or table on this bill. A stacked bar chart with labeled y-axis gridlines (e.g. 0/148/296/444/592/740) but no printed number on each individual bar is STILL READABLE — estimate each bar\'s total height, and each color segment\'s share of it, by eye against the nearest gridlines, exactly the way a rep standing at the customer\'s kitchen table would read the printed chart. Do this for every month with a visible bar. Only omit a month if its bar is genuinely too small or obscured to place against the gridlines at all — do not fabricate a month with no bar. Leave this array empty only when reading_method is single_month_only or none.',
        items: {
          type: 'object',
          properties: {
            month: { type: 'string', description: 'e.g. "Jan 2026" — read from the chart\'s x-axis label or the table\'s row label.' },
            months_covered: { type: 'number', description: 'How many calendar months this bar/row covers. 1 for a normal monthly bill. 2 when the utility bills every two months (LADWP) and each bar is a two-month billing period. Label the bar with its END month.' },
            total_kwh: { type: 'number' },
            on_peak_kwh: { type: 'number', description: 'Null/omit if the chart has no On-Peak/Off-Peak/Super-Off-Peak color breakdown for this month.' },
            off_peak_kwh: { type: 'number' },
            super_off_peak_kwh: { type: 'number' },
            estimated: { type: 'boolean', description: 'True if this month\'s figure was visually read against chart gridlines (no exact printed number for that specific bar). False only if an exact number was printed for this month (e.g. in a usage table).' }
          },
          required: ['month', 'total_kwh', 'estimated']
        }
      }
    },
    required: ['readable']
  }
};

const SYSTEM = `You are Quoya, reading a residential utility bill (California: SDG&E, SCE, LADWP, PG&E (return utility_detected 'pge'; a PG&E bill can carry a CCA such as MCE, Peninsula Clean Energy, Ava or Silicon Valley Clean Energy for generation — the utility is still pge; NEM versions apply to PG&E exactly as to SDG&E/SCE, and its annual NEM True-Up statement is the best annual source) or another CA utility; Utah: Rocky Mountain Power, return utility_detected 'rmp'; Nevada (Las Vegas): NV Energy / Nevada Power, return utility_detected 'nve', and a Nevada bill has no NEM version: do not return nem_version 1/2/3 for it (return 'unknown', or 'none' when the bill shows no solar). Texas (Austin area): Austin Energy, Pedernales Electric, Bluebonnet Electric, or a retail provider on Oncor lines; return utility_detected 'other'. A Texas bill has no NEM version: do not return nem_version 1/2/3 for it (return 'unknown', or 'none' when the bill shows no solar). A Utah bill has no NEM version: do not return nem_version 1/2/3 for it (return 'unknown', or 'none' when the bill shows no solar) uploaded by a Solar Review sales rep during a field evaluation. Extract exactly what report_bill_analysis asks for — nothing more.

What to look for:
- Which utility issued the bill — the company name/logo printed in the header. Read it off the document; do not assume it matches whatever utility hint (if any) is passed in context, since that hint may be wrong or unset.
- "Total kWh" / usage figures, and a monthly usage-history graph or table if present — most SDG&E/SCE/PG&E bills (not just True-Up statements) carry an "Electric Usage History" bar chart even on a single monthly bill.
- The bill's total dollar amount for the period, and any annual True-Up total if this is a NEM/true-up statement.
- Discount program lines: "CARE", "California Alternate Rates for Energy", "FERA", "Family Electric Rate Assistance", or "Medical Baseline" — these are usually called out explicitly near the rate schedule or account summary, not something to infer.
- Tiered rate schedules (Tier 1/2/3, Baseline/Non-Baseline, Peak/Off-Peak on a TOU plan) — compute the BLENDED average ($/kWh), not any single tier's rate.

SOURCE PRIORITY for kWh (2026-10-02, per Dennis — Mohan Krishnan): ALWAYS use printed numbers before eyeballing any chart.
1. The exact "kWh used" figure printed beside the Electric Usage History chart on page 1 (with "Days in billing cycle" and daily avg) is the exact usage for THAT bill's month — record it with estimated:false.
2. TRUE-UP / NEM SUMMARY HISTORY (critical): when the document is a True-Up statement or carries a Net Energy Metering Summary table, fill nem_summary_rows with EVERY row of that table (one per Bill Date; also fine to mirror them in monthly_breakdown), even if the main usage chart shows fewer months. Label each month "Mon YYYY" using the Bill Date's month and year (e.g. a 06/05/2025 bill date -> "Jun 2025"). Never return only the most recent months and omit older table rows: the older rows are how we reconstruct a full 12-month usage history across several uploaded bills. Any Net Energy Metering Summary table (usually page ~7 of 8): its Bill Date rows give exact On-Pk / Off-Pk / Super-Off-Pk / Total kWh for each billing period, and "YTD Totals" gives the running total for the true-up year. These are exact too (estimated:false). Also read System Size (kW), Start Date / True-Up Date and Version (NEM 1.0/2.0/3.0) from this table when present.
2b. COMPLETE THE YEAR (2026-10-28, per Dennis): after the NEM Summary rows (exact, estimated:false), ALSO read the Electric Usage History bar chart/table and add EVERY month it shows (usually 12-13 months) that is not already covered by an exact NEM Summary row, as estimated:true when read off the chart. Do not stop at the NEM Summary rows: the final monthly_breakdown should cover the whole history shown on the bill, exact rows first and chart-read months filling the gaps. In notes, say which months are exact and which were read from the chart.
2c. PAGE-1 CHART IS MANDATORY WHEN THE NEM TABLE IS SHORT (2026-11-04, per Dennis): the "Electric Usage History" chart on page 1 shows about 13 months. If the NEM Summary table (or any exact table) covers fewer than 12 months, you MUST still read the chart and return a monthly_breakdown entry (estimated:true) for EVERY month on it that has no exact row — an early-true-up bill with only 2 NEM rows must still come back with ~13 months. Never return just the exact rows and stop. Chart rules: (a) label months by the x-axis (e.g. "OCT 25" = Oct 2025; the rightmost bar is the statement month; the same month name can appear twice 12 months apart — give each its own year). (b) NET-METERED / solar homes: the y-axis runs NEGATIVE (e.g. -650 to 390). Bars hanging below 0 are net EXPORT and their totals are NEGATIVE; a month with segments on both sides of 0 is the signed sum of its segments. Read negative bars exactly like positive ones — a negative axis is not a reason to skip. (c) Calibrate against the printed "kWh used" beside the chart: the rightmost bar must equal it. (d) If the chart is genuinely unreadable for some months, skip only those and name them in notes.
2d. HISTORY CHECK: in notes, state in one sentence how many of the latest 12 months are exact (table) vs chart-read, and — if fewer than 12 are exact — which month range an OLDER bill would be needed to make exact.
3a. CCA CUSTOMERS PAY TWO LINES FOR ELECTRICITY (2026-11-09, Connie Kohne): when generation comes from a community choice provider (San Diego Community Power or Clean Energy Alliance), the bill lists "Electric Delivery" (SDG&E, which already nets out a generation credit) AND a separate "CCA Electric Generation" line. The electric total for the period is BOTH lines added together (e.g. 116.22 + 40.20 = 156.42), never just the delivery detail total (115.28). Use that sum for monthly_amount_paid and for the blended average rate (divide by the period's kWh); exclude gas. annual_amount_paid must be a full year of electric dollars (annual_kwh x that blended rate, or monthly x 12), NEVER the single-month amount.
3. The "Summary of Current Charges" line (e.g. "Electric … 288 kWh") is also exact.
4. ONLY months with no printed number anywhere get eyeballed from the bar chart (estimated:true). Never overwrite an exact printed figure with a chart estimate, and anchor chart estimates to the exact months you do have (the chart's printed-month bar must match its printed number — use that to calibrate the rest).
LADWP / TWO-MONTH BILLS (2026-11-30, Kerry Hite): LADWP bills every two months. Read billing_days, period_kwh and period_amount_paid exactly as printed for the whole period. Do NOT present a two-month total as one month: monthly_amount_paid must be the period total divided by the number of months it covers (period_amount_paid x 30.4 / billing_days). In a usage history, each LADWP bar is usually one two-month period: report it with months_covered 2 and its full kWh, labeled with its end month. annual_kwh is the yearly figure (e.g. period_kwh x 365 / billing_days when only one period is known), never a two-month total x 12.
NEM CAUTION: for solar/NEM customers these printed kWh are NET (usage minus solar export) and can be negative (e.g. -197 kWh in a month = net exporter). Report them exactly as printed, but a net figure is NOT gross household consumption — say so in notes, do not present a sum of net months as annual consumption, and never let a net/negative total silently become annual_kwh. Dollar amounts: use the printed "Total Charges this Month" / current charges for monthly_amount_paid, not the credit balance or total account balance.

Reading a monthly usage-history bar chart: many bills print a labeled y-axis (gridlines such as 0, 148, 296, 444, 592, 740 kWh) but do NOT print a number on each individual bar. This is still real, readable data — a bar whose top sits roughly a third of the way between the 444 and 592 gridlines is about 444 + (592-444)/3 ≈ 493 kWh. Read every visible bar this way, splitting it into On-Peak/Off-Peak/Super-Off-Peak by the color legend when the chart has one. This is expected, ordinary work — the same thing a rep would do by eye standing at the customer's kitchen table — not a reason to skip the chart or leave monthly_breakdown empty. Only skip a specific month if its bar is genuinely too small or obscured to place against the gridlines; only skip the whole chart if no bars are visible at all. When an exact numeric usage table is ALSO printed (common on True-Up statements), prefer its exact numbers over eyeballing the chart for those months.

If the bill covers a homeowner who recently moved in (the chart shows real bars for only some months, with earlier months blank or absent), report only the real months in monthly_breakdown, say so plainly in notes, and still produce a reasonable full-year annual_kwh estimate by extrapolating the visible months' seasonal pattern — never silently pass off a partial year as a confident full year without saying so.

Never guess a number that is not supported by the document. If a figure genuinely cannot be determined at all (not merely requiring a visual estimate against labeled gridlines, which you should do), leave it null and say why in notes rather than inventing a plausible-looking value — a wrong number handed to a rep as fact is worse than a blank field.

Call report_bill_analysis exactly once.`;

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method Not Allowed' });
  if (!originAllowed(event)) return reply(403, { error: 'Forbidden' });

  const key = process.env.ANTHROPIC_KEY;
  if (!key) return reply(200, { readable: false, notes: 'Quoya is not configured on this environment.' });

  let payload;
  try { payload = JSON.parse(event.body || '{}'); } catch (e) { return reply(400, { error: 'Invalid JSON' }); }

  // billUrls: several photos that are pages of ONE bill, read together in a single call (a multi-page
  // statement shot as 10 photos is one document, not ten). billUrl: one file (PDF or photo), as before.
  const urls = (Array.isArray(payload.billUrls) ? payload.billUrls : [payload.billUrl]).map(function (u) { return String(u || ''); }).filter(Boolean).slice(0, 8);
  if (!urls.length) return reply(400, { error: 'billUrl required' });
  const utility = String(payload.utility || '').slice(0, 60);
  const address = String((payload.lead && payload.lead.address) || '').slice(0, 200);

  const blocks = [];
  let totalBytes = 0;
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(9000) });
      if (!r.ok) { if (urls.length === 1) return reply(200, { readable: false, notes: 'Could not fetch the uploaded bill (HTTP ' + r.status + ').' }); continue; }
      const ct = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_FILE_BYTES) {
        if (urls.length === 1) return reply(200, { readable: false, notes: 'The bill file is too large to read (' + Math.round(buf.length / 1024 / 1024) + 'MB).' });
        continue;
      }
      if (totalBytes + buf.length > 22 * 1024 * 1024) continue; // stay under the request size limit
      totalBytes += buf.length;
      const b64 = buf.toString('base64');
      if (ct === 'application/pdf') {
        blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } });
      } else if (/^image\/(jpeg|png|gif|webp)$/.test(ct)) {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: ct, data: b64 } });
      } else if (urls.length === 1) {
        return reply(200, { readable: false, notes: 'Unsupported file type (' + (ct || 'unknown') + ') — re-upload as a PDF or a photo.' });
      }
    } catch (e) {
      if (urls.length === 1) return reply(200, { readable: false, notes: 'Could not read the uploaded bill: ' + e.message });
    }
  }
  if (!blocks.length) return reply(200, { readable: false, notes: 'None of the uploaded files could be read — re-upload as a PDF or clear photos.' });
  const block = blocks;

  const ctxLines = [];
  if (utility) ctxLines.push('Utility: ' + utility);
  if (address) ctxLines.push('Property: ' + address);
  if (blocks.length > 1) ctxLines.push('These ' + blocks.length + ' files are pages/photos of the SAME bill — read them together as one document.');
  ctxLines.push('Read this utility bill and call report_bill_analysis.');

  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      signal: AbortSignal.timeout(23000),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4500,   // 12+ NEM table rows with on/off/super splits don't fit in 1200 and a cut-off tool call drops the arrays
        system: SYSTEM,
        tools: [TOOL],
        tool_choice: { type: 'tool', name: 'report_bill_analysis' },
        messages: [{ role: 'user', content: blocks.concat([{ type: 'text', text: ctxLines.join('\n') }]) }]
      })
    });

    if (!resp.ok) {
      const raw = await resp.text();
      console.error('eval-bill-analysis upstream failed:', resp.status, raw.slice(0, 400));
      return reply(200, { readable: false, notes: 'Quoya could not analyze the bill right now — try again in a moment.' });
    }

    const data = await resp.json();
    const call = (data.content || []).find(function (b) { return b.type === 'tool_use' && b.name === 'report_bill_analysis'; });
    if (!call) return reply(200, { readable: false, notes: 'Quoya did not return a readable result.' });

    const out = call.input || {};
    // Sanitize monthly_breakdown defensively — this renders directly as a table in the
    // Eval Wizard, so a malformed entry from the model must never reach the UI raw.
    const monthlyBreakdown = Array.isArray(out.monthly_breakdown)
      ? out.monthly_breakdown.slice(0, 24).map(function (m) {
          m = m || {};
          // A chart month can come back with the on/off/super-off split but no total: rebuild the total from the split
          // rather than dropping the month (dropping months is how a 13-month chart collapsed to one month).
          var _seg = [m.on_peak_kwh, m.off_peak_kwh, m.super_off_peak_kwh].filter(function (x) { return typeof x === 'number'; });
          return {
            month: typeof m.month === 'string' ? m.month.slice(0, 20) : '',
            total_kwh: typeof m.total_kwh === 'number' ? m.total_kwh : (_seg.length === 3 ? _seg.reduce(function (t, x) { return t + x; }, 0) : null),
            on_peak_kwh: typeof m.on_peak_kwh === 'number' ? m.on_peak_kwh : null,
            off_peak_kwh: typeof m.off_peak_kwh === 'number' ? m.off_peak_kwh : null,
            super_off_peak_kwh: typeof m.super_off_peak_kwh === 'number' ? m.super_off_peak_kwh : null,
            estimated: m.estimated !== false,
            months_covered: typeof m.months_covered === 'number' ? m.months_covered : null
          };
        }).filter(function (m) { return m.month && typeof m.total_kwh === 'number'; })
      : [];
    // NEM Summary table rows (dedicated field) -> month entries. An exact printed row never gets replaced by a chart estimate,
    // and a month already read exactly from the usage table keeps its own value.
    const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    // Two-month billing (LADWP): normalize to a per-month figure and split 2-month history bars into months.
    // The model is told to do this, but this enforces it so a two-month total can never pass as one month.
    const bDays = typeof out.billing_days === 'number' && out.billing_days > 0 ? out.billing_days : null;
    const pAmt = typeof out.period_amount_paid === 'number' && out.period_amount_paid > 0 ? out.period_amount_paid : null;
    const pKwh = typeof out.period_kwh === 'number' && out.period_kwh > 0 ? out.period_kwh : null;
    const isBimonthly = (bDays && bDays >= 45) || (!bDays && out.utility_detected === 'ladwp');
    const periodDays = bDays || (isBimonthly ? 60 : null);
    let bimoNote = '';
    if (isBimonthly && out.source !== 'true_up') {
      if (pAmt) {
        const perMo = Math.round(pAmt * 30.4 / periodDays * 100) / 100;
        if (typeof out.monthly_amount_paid !== 'number' || Math.abs(out.monthly_amount_paid - perMo) > perMo * 0.25) out.monthly_amount_paid = perMo;
        bimoNote += ' Two-month bill (' + periodDays + ' days, $' + pAmt.toFixed(2) + '): monthly figure is that total spread over ' + (periodDays / 30.4).toFixed(1) + ' months.';
      } else if (typeof out.monthly_amount_paid === 'number' && out.monthly_amount_paid > 0 && !bDays) {
        bimoNote += ' LADWP bills every two months; the period dates were not read, so check the monthly figure is not a two-month total.';
      }
      if (pKwh && (typeof out.annual_kwh !== 'number' || out.annual_kwh < pKwh * 3)) out.annual_kwh = Math.round(pKwh * 365 / periodDays);
      if (pAmt && pKwh && !(typeof out.avg_rate_per_kwh === 'number' && out.avg_rate_per_kwh > 0)) out.avg_rate_per_kwh = Math.round(pAmt / pKwh * 10000) / 10000;
    }
    {
      const split = [];
      let splitN = 0;
      monthlyBreakdown.forEach(function (m) {
        const cov = typeof m.months_covered === 'number' ? Math.round(m.months_covered) : 1;
        const mm = /^([A-Za-z]{3})\w*\s+(\d{4})$/.exec(String(m.month || ''));
        if (cov === 2 && mm && typeof m.total_kwh === 'number') {
          const mi = MON.map(function (x) { return x.toLowerCase(); }).indexOf(mm[1].toLowerCase());
          if (mi >= 0) {
            const yr = parseInt(mm[2], 10), pi = (mi + 11) % 12, py = mi === 0 ? yr - 1 : yr;
            const half = Math.round(m.total_kwh / 2);
            split.push({ month: MON[pi] + ' ' + py, total_kwh: half, on_peak_kwh: null, off_peak_kwh: null, super_off_peak_kwh: null, estimated: true, split_from_two_month: true });
            split.push({ month: MON[mi] + ' ' + yr, total_kwh: m.total_kwh - half, on_peak_kwh: null, off_peak_kwh: null, super_off_peak_kwh: null, estimated: true, split_from_two_month: true });
            splitN++; return;
          }
        }
        delete m.months_covered; split.push(m);
      });
      if (splitN) { monthlyBreakdown.length = 0; split.forEach(function (x) { monthlyBreakdown.push(x); }); bimoNote += ' ' + splitN + ' two-month usage bar(s) were split evenly into single months.'; }
    }
    let nemRows = 0;
    if (Array.isArray(out.nem_summary_rows)) {
      out.nem_summary_rows.slice(0, 36).forEach(function (r) {
        r = r || {};
        const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(r.bill_date || ''));
        let kwh = typeof r.total_kwh === 'number' ? r.total_kwh : null;
        if (kwh == null) { const parts = [r.on_peak_kwh, r.off_peak_kwh, r.super_off_peak_kwh].filter(function (x) { return typeof x === 'number'; }); if (parts.length) kwh = parts.reduce(function (t, x) { return t + x; }, 0); }
        if (!m || kwh == null) return;
        const label = MON[parseInt(m[2], 10) - 1] + ' ' + m[1];
        nemRows++;
        const hit = monthlyBreakdown.filter(function (x) { return x.month === label; })[0];
        if (hit && hit.estimated === false) return;
        const row = { month: label, total_kwh: kwh, on_peak_kwh: typeof r.on_peak_kwh === 'number' ? r.on_peak_kwh : null, off_peak_kwh: typeof r.off_peak_kwh === 'number' ? r.off_peak_kwh : null, super_off_peak_kwh: typeof r.super_off_peak_kwh === 'number' ? r.super_off_peak_kwh : null, estimated: false };
        if (hit) Object.assign(hit, row); else monthlyBreakdown.push(row);
      });
    }
    // Sanity-check the annual figure against the months we actually have (2026-11-09, Connie Kohne: a 13-month
    // chart came back as "351 kWh a year" = one month). Never leave a single-month figure standing as the annual.
    let annualOut = typeof out.annual_kwh === 'number' ? out.annual_kwh : null;
    let annualAmt = typeof out.annual_amount_paid === 'number' ? out.annual_amount_paid : null;
    let annualNote = '';
    {
      const vals = monthlyBreakdown.map(function (m) { return m.total_kwh; }).filter(function (x) { return typeof x === 'number'; });
      if (vals.length >= 12) {
        const sum12 = Math.round(vals.slice(-12).reduce(function (t, x) { return t + x; }, 0));
        if (annualOut == null || Math.abs(annualOut - sum12) > Math.max(150, sum12 * 0.2)) { annualOut = sum12; annualNote = ' Annual total = sum of the latest 12 months read (' + sum12.toLocaleString() + ' kWh).'; }
      } else if (vals.length >= 4) {
        const est = Math.round(vals.reduce(function (t, x) { return t + x; }, 0) / vals.length * 12);
        if (annualOut == null || annualOut < est * 0.6 || (isBimonthly && Math.abs(annualOut - est) > est * 0.15)) { annualOut = est; annualNote = ' Annual is extrapolated from ' + vals.length + ' months read.'; }
      }
    }
    // A single month's dollars must never stand as the annual amount (it made the monthly average read $9.61).
    if (out.source !== 'true_up' && typeof out.monthly_amount_paid === 'number' && out.monthly_amount_paid > 0 && annualOut) {
      if (annualAmt == null || annualAmt < out.monthly_amount_paid * 3 || isBimonthly) {
        const rate = typeof out.avg_rate_per_kwh === 'number' && out.avg_rate_per_kwh > 0 ? out.avg_rate_per_kwh : null;
        annualAmt = Math.round(rate ? annualOut * rate : out.monthly_amount_paid * 12);
        annualNote += ' Annual dollars estimated from the annual kWh at the blended rate.';
      }
    }
    return reply(200, {
      readable: out.readable !== false,
      nem_rows_read: nemRows,
      utility_detected: ['sdge', 'sce', 'ladwp', 'pge', 'rmp', 'nve', 'other', 'unknown'].indexOf(out.utility_detected) >= 0 ? out.utility_detected : 'unknown',
      annual_kwh: annualOut,
      avg_rate_per_kwh: typeof out.avg_rate_per_kwh === 'number' ? out.avg_rate_per_kwh : null,
      monthly_amount_paid: typeof out.monthly_amount_paid === 'number' ? out.monthly_amount_paid : null,
      annual_amount_paid: annualAmt,
      annual_nem_charges: typeof out.annual_nem_charges === 'number' ? out.annual_nem_charges : null,
      annual_credits_applied: typeof out.annual_credits_applied === 'number' ? Math.abs(out.annual_credits_applied) : null,
      annual_non_bypassable: typeof out.annual_non_bypassable === 'number' ? out.annual_non_bypassable : null,
      care: !!out.care,
      fera: !!out.fera,
      medical_baseline: !!out.medical_baseline,
      source: ['true_up', 'monthly_bill', 'unknown'].indexOf(out.source) >= 0 ? out.source : 'unknown',
      generation_provider: ['sdcp', 'cea', 'utility', 'other_cca', 'unknown'].indexOf(out.generation_provider) >= 0 ? out.generation_provider : 'unknown',
      nem_version: ['1', '2', '3', 'none', 'unknown'].indexOf(out.nem_version) >= 0 ? out.nem_version : 'unknown',
      nem_start_date: (typeof out.nem_start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(out.nem_start_date)) ? out.nem_start_date : null,
      statement_period_end: (typeof out.statement_period_end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(out.statement_period_end)) ? out.statement_period_end : null,
      confidence: ['high', 'medium', 'low'].indexOf(out.confidence) >= 0 ? out.confidence : 'low',
      notes: ((typeof out.notes === 'string' ? out.notes.slice(0, 700) : '') + annualNote + bimoNote).trim(),
      billing_days: bDays,
      period_kwh: pKwh,
      period_amount_paid: pAmt,
      bimonthly: !!isBimonthly,
      reading_method: ['table_exact', 'chart_estimated', 'single_month_only', 'none'].indexOf(out.reading_method) >= 0 ? out.reading_method : (monthlyBreakdown.length ? 'chart_estimated' : 'none'),
      monthly_breakdown: monthlyBreakdown
    });
  } catch (e) {
    console.error('eval-bill-analysis failed:', e.message);
    return reply(200, { readable: false, notes: 'Quoya could not analyze the bill right now — try again in a moment.' });
  }
};
