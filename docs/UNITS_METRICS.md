# How units should be measured (Inventory Intel ▸ Article Explorer)

Raw units per week cannot compare a product live since 2025 with one live since Apr 2026, and cannot tell "selling well"
from "had more stock" or "was out of stock". Definitions below are from general merchandising practice (vendor
sources, unverified; no external figure is used as a threshold). Code: `_siAxStats`, `_siAxExposure`, `_siAxClassify` in `js/shopify.js`.

## 1. What the app holds (verified: code read and live read-only checks, 30 Sept 2026)

| Source | Holds | Does NOT hold |
|---|---|---|
| `shopify_line_items` (`shopify-order-sync.js:153-176`) | sku, title, size, `quantity`, unit `price` (before discounts), `order_created_at`, `financial_status` at sync time | discount amounts, per-line refunds, cancellations |
| `shopify_products` (`shopify-catalog-sync.js:170-190`) | per variant sku, price, status, `created_at`, `published_at` | inventory. **`published_at` is missing on all 2,126 live docs** (live check), `created_at` is Shopify creation (2021+), not a launch date |
| `shopify_inventory_snapshots` (`shopify-inventory-snapshot.js:128-153`, schedule `0 5,17 * * *`) | one doc per PKT day (the 22:00 run overwrites the 10:00 one): `items[inventoryItemId]={available,variant_id,sku}`, one location | receipts. Live: **128 docs, 2026-05-26..2026-09-30, no gaps**, 1,713 to 2,056 items each (QA read, 30 Sept). Stock history starts two months after sales history |
| `shopify_weekly_closes` | top SKU / category totals | anything per article |

Live-data findings handled in code: financial_status `voided` (3,261 rows) is excluded with `refunded`; negative `available`
(11,031 entries) is clamped to 0; items with no SKU are skipped; duplicate SKUs are summed per article; a snapshot with under 80% of
the median item count is dropped as truncated (none seen: counts only ever rose except 2026-09-25, 2018 to 2014).

**Cost of the history:** `_siAxEnsureHistory` does ONE `getDocs(query(orderBy('date','desc'), limit(150)))` when the Explorer opens, cached for
the session, never rejects (named error state + Retry). Today that is 128 document reads per session (each ~2k items; payload size is a hypothesis, not measured).
Non-merchandise (every priced sale under Rs 1, e.g. TIPQUIK-TG Tip/Gratuity: 11,000 units at Rs 0.01) is left out of the Explorer and reported in the Data quality expander.

**Voided and returned units** (per article, counted window): `voided` = units on voided orders that were cancelled or never sent, `refunded` = units refused, sent back or exchanged, `void rate` = voided ÷ (net + voided + returned). Use it for: a high void rate points at a payment, fraud or cancellation problem to investigate. They never enter net units, pace, sell-through or cover. Limit: a parcel can come back weeks later, so the last weeks understate.

Other Inventory Intel tables still exclude `refunded` only, so their totals differ from the Explorer by the voided orders.

## 2. The ten metrics (each: formula, use, how to read, limit)

Counted window = from max(publish date, first synced order) to today. With no publish date (today: all products) an article that sold within 7 days of the
first synced order is treated as live at the data start, otherwise as launched on its first sale (labelled "first sale"). Missing inputs show "—", never 0.
Stock figures use only snapshot days; a day is **measurable** when snapshots of D-1 and D both exist, **in stock** if stock > 0 at the end of D-1 or D,
a **stock-out day** if both were 0.

| # | Metric | Formula | Use it for | Low / high | Limit |
|---|---|---|---|---|---|
| 1 | Net units | units sold and kept (not refused, sent back, exchanged or voided) in the counted window | volume | low can just be few live days | the last weeks still fall a little as parcels come back |
| 2 | Units per live week | units ÷ counted days × 7 | compare ages; reorder or stop | low slow or under-exposed | needs 7+ counted days |
| 3 | Sell-through % | sold ÷ (sold + stock left at the end of the span), over the longest contiguous measured span | reorder vs markdown | low: not moving; high: short of stock | needs 7+ contiguous snapshot days; span printed; fallback is the two loaded snapshots (labelled); never above 100%; stock lost without a sale counts as sold, restocked returns count as unsold |
| 4 | In-stock rate | in-stock days ÷ measurable days | separate "not selling" from "not available" | low: sales capped by supply | needs 7+ measurable days |
| 5 | Units per in-stock day | units on in-stock days ÷ in-stock days | true demand; size a reorder | well above per live day: often out | needs 7+ in-stock days |
| 6 | Stock-out days | measurable days with no stock | restock review; lost-sales risk | high: availability limits sales | counted, never extrapolated |
| 7 | Weeks of cover | on hand ÷ weekly pace (recency-weighted in-stock pace over up to 12 weeks, half-life 4 weeks; else 28-day pace); shown as a range (95% Poisson on the units behind it), top end capped: "more than 26 weeks" | when to reorder, overstock | < ~2 reorder, > ~26 overstock | assumes pace continues; none specific: merchandise units per month are flat (the August spike in raw data was the sub-Rs-1 tip SKU, now left out: 11,166 of August's 19,119 non-refunded units) |
| 8 | Momentum | last 28 d units against the 28 before; Rising/Fading only with 20+ units across both and a gap bigger than chance (z = (\|last − prev\| − 1) / √N > 1.96), Steady when 20+ and within chance, else "too few sales to tell" | rising or fading | never a bare percentage | needs 56 counted days |
| 9 | Share of category | the article's units in the last 28 days ÷ all units of the same product_type in the last 28 days | range planning | new articles start low | mixes ages |
| 10 | Age-normalised curve | cumulative units by weeks since launch (Compare ▸ Since launch) + first-28-days units | compare launches | steeper early = stronger | launch proxy is first sale until `published_at` exists |

**Received stock is inferred**, not recorded, and is a SUPPORTING figure only (it is not in sell-through): per day max(0, stock change + units sold), counted only when ≥ max(5, 10% of opening). Live data: most residuals are ±1–2 units (noise).

**Why sell-through is sold ÷ (sold + stock left), not sold ÷ (opening + received)** (30 Sept 2026, real dump: 128 daily snapshots, 339 articles with a span). The older formula exceeded 100% for **65 of 339** articles (37 of them classed Winner), e.g. GST001 Baggy Trousers | Black 105.1%: sold 1,025 of opening 150 + 825 inferred received. Cause, by plain-node accounting independent of the page: stock identity closing = opening + all increases − losses − sold holds for every article, and GST001's increases total **975**, not 825: the 150 units of increases smaller than the noise floor (max(5, 10% of opening) = 15 a day; e.g. +1…+4 almost every day, persistent, so not timing) were dropped from supply while the sales they belong to stayed in `sold`. Ruled out with numbers: sales on the first snapshot day (excluded by design: the span starts the day after the first snapshot), SKU spelling (no sold SKU is absent from the snapshots, 5 articles checked), negative-stock clamping (−14 units over 127 days for GST001), snapshot timing (shifting sales ±1 day makes the residuals worse, not better). The small increases are most likely restocked returns/cancellations (unverified: no return log exists). Counting every increase gives a floor (GST001 91.1%) and cannot exceed 100%; sold ÷ (sold + closing stock) is the same identity with the net of increases and losses and needs no inference: GST001 97.3%, median over all articles 0.50 (was 0.53), 0 above 100%, and only 14 of 339 articles change band (under 5% / 5–20% / 20–60% / 60%+). It is also the standard retail definition. Class thresholds are unchanged.
Supporting figures: last-28-day pace, sizes in stock, lost-sales risk (0-stock size that sold in 28 d; a flag, not a quantity), selling weeks, peak week, average price (before discounts).

**Definition choices vs. an independent oracle** (`scratchpad/oracle`, 5 hand-computed fixtures; every difference is a deliberate definition, none a bug): counted window starts at the first synced
order (oracle: live date); in-stock day = stock > 0 at either end of the day (oracle: end of day); 7-day minimum for rates and stock figures (oracle computes from 4–6 days); momentum uses rolling 28-day windows and needs 56 counted days
(oracle: complete Monday weeks); weeks of cover uses the in-stock pace; receipt noise floor. Net units, category share, age curve, weekly counts agree exactly.

## 3. Scorecard — classes v2 (30 Sept 2026; defaults, not facts)
Demand D = units per in-stock day (exposure-adjusted; falls back to the plain rate ÷ 7 and says "partly unverified" when stock history is too short). pD = mid-rank percentile of D, (below + 0.5 × equal) ÷ n, among classed articles of **similar age** (bands by counted days 28–55, 56–111, 112+; a band under 30 articles merges into the next one up). A pool still under 30 uses fixed bands: Winner 2.7, Solid 0.5, Steady 0.2 units per in-stock day. First match wins:
1. **Too early**: < 28 counted days (no class). **Not rated**: no stock data, or no demand figure.
2. **Dead stock**: no sale in the last 28 counted days with stock on hand.
3. **Stock-constrained**: in stock on < 70% of measured days AND demand above the median (pD ≥ 0.50).
4. **Winner**: pD ≥ 0.90 AND in stock ≥ 70% of days AND ≥ 30 units AND confidence not Low. A top-decile article that fails a floor is Solid and the row says which floor.
5. **Solid**: pD ≥ 0.50. 6. **Steady**: pD ≥ 0.20. 7. **Slow**: below.
Each row shows why (rank "7 of 284 (p97)", floors) and the nearest boundary ("Drops to Solid below p90 (1.2/day)"). Sell-through is no longer used to classify (it measures "was replenished", not demand).
**Actions** (`_siAxActionOf`): one label and its reasons, taken from the shared count of Make next and Sell off (`js/stock-calc.js`, constants `STK`). The class no longer decides what to make. No season, no stock record or no pace reads "not counted" or "Not known", never 0.
**Making time** is the library's (`leadDays`, else the last finished POs, else the rule in `STK`). The numbers once typed here per device (`groovy-si-leadtimes`, `groovy-si-leadtimes-article`) are no longer used and never deleted; the three who plan see them in one line on Make next.
Constants `_SI_AX_SCORE`; none validated with the business, no backtest yet. A clause whose metric is "—" is skipped and the row says "partly unverified".
**Overview** (the tab opens on it): the list of Winners, up to 10 rows (Show all), each with its shared action, Open and + Compare.

## 3a. Compare tab: cues, Calendar window, previous year, winter (1 Oct 2026)
Interpretations of Afnan's request, kept on purpose: (1) the hint is a CSS class on the article page's "+ Compare" and the Compare sub-tab (3 pulses, then still; a still ring under reduced motion) until Compare is opened once in the visit. (2) A SKU-table row (or its size rows) opens its article in the Explorer; the code is the ONE SKU-prefix rule (`_siAxCode`); the arrow in the row still expands sizes; the table's sort, search, filters and expanded groups are module state and survive, and the scroll position is restored on return. (3) With exactly 1 article chosen the Compare tab carries a red "1" (non-inverting `--count-accent`, literal white ink) and an alert, shown AT ONCE (never after a delay), kept 1.5 s, faded for 250 ms and then removed from the DOM; it never stacks, never takes focus, reappears when the selection drops back to 1 or Compare is opened with 1, and says "up to 3" on a phone (`_siAxMaxCmp`). (4) **Calendar "not working":** observed in real headless Chromium over the 30 Sept live dump, 332 articles x 8 metrics: no error, no blank, 1 and 2 articles drew lines. Calendar is the default basis, so pressing it changed nothing, and the chart sat BELOW the scorecard and the "Read this" block (the screenshot shows the scorecard with one star under the buttons). Fixed by putting the chart card first, scrolling it into view and outlining it when a basis is pressed, and saying so when a line has only one point (a dot). (5a) "Compare with previous year" overlays each article's same buckets one year earlier (months: same month; weeks: 52 weeks back so Monday stays Monday), dashed, same colour, labelled; a bucket counts only if wholly inside the synced data and the article was live; otherwise it is null and named ("no data a year earlier"), never 0. Synced orders start 26 Mar 2026, so the first year-earlier data exists from 26 Mar 2027 and the page says so. (5b) Window: All data / Winter (Oct to end of Feb, 28 or 29; a winter is named by the year of its October; default the latest winter, stepper back to the first winter that touches the data) / Month by month (12 tiles, October first, the five winter months frosted by `--si-frost-*` tokens with a dark partner, plus the word "winter"). Months not yet reached are empty, not zero. No new reads.

## 3b. Needs Attention: signals only (rewritten 26 Dec 2026, v531)

What to make and what to sell off is not here any more: two tiles with counts lead to Make next and Sell off; people without those sections get the same lists here as plain, closed lists. Below them, one ranked list of articles with a signal. Thresholds: `_SI_NA`; high returns `STK.retMin` / `STK.retHigh`.

| Signal | Rule | Band |
|---|---|---|
| High returns | 20+ pieces ordered 35 to 90 days ago (net + returned), 35%+ of them came back; not judged while returns are not synced | Act |
| Sales loss | an estimated 5+ units lost to stock-outs in 90 days (`_siAxPfLostOf`) | Act while still out, else Watch |
| Demand rising | seller class, momentum Rising, stock lasts less than the making time + 28 days (stock, pace and making time from the shared count), 10+ units in 28 days or 1+ per in-stock day, not a sale | Act |
| Demand dropped | Winner/Solid, Fading, in stock 70%+ of days; or the last 7 days against the 4 weeks before (base 5+, z < -2.5, in stock 5+ of 7 days) | Act at -40% or worse, else Watch |
| Data check | 10%+ of its units voided (refused parcels are returns, not voided), 5+ | Watch |

- One row per article (its strongest signal, the others as "also"); 8 of Act and 5 of Watch are shown first. There is no Critical band. Ranked by rupees at stake, for the fulfilment role by units. The pill counts Act only.
- Reason chips: High returns, Sales loss, Demand shifts, Data checks. Each count is the length of its list.
- Situation view (`_siNaPlaybook`): situation, what each person does (suggestions), why, what not to do, key numbers, how sure. The product pages of Make next and Sell off show the same advice under "What each person does" (`_siNaAdvice`).
- Trust strip: red = stock history unreadable, snapshot over 26 h or failed or cut short, orders failed or over 8 h; amber = returns not synced, missing days.

## 3c. Stock vs sales timeline (1 Oct 2026; one article; estimates, not facts)
Card "Stock vs sales" on the article page. Reads only what is already loaded (cleaned daily sales, `_siHist.byCode`, the lead time); **no new read**. Pure functions: `_siAxTimeline` (series, stretches, restocks), `_siAxTlWindow`/`_siAxTlSummary` (the visible slice), `_siAxTlReadout` (the plain sentences), `_siAxTlCoverage` (the honest caption), `_siAxTlColumns` (day or Monday-start week).
- **Day state** uses the Explorer's own stock-out rule: out when stock read 0 at BOTH the previous and that day's close; in when either was above 0; either close missing = **no data** (a gap, never a zero). The day stock first reads 0 is still an in-stock day.
- **Stretch** = consecutive out days; it continues across up to 2 no-data days (one missing snapshot) when stock read 0 on both sides, and those days are not counted as out days. A stretch starting at the first reading or at a gap is flagged "or earlier".
- **Lost-sales estimate** per stretch = days out x in-stock pace. Pace = mean sold per in-stock day over up to 28 in-stock days before it and up to 28 after it (the first 3 days after the restock are skipped, a launch burst); each side needs 14+ in-stock days and 5+ units. Both sides: range [lower, higher]; one side only: [0.5 x pace, pace] (an assumption, said on screen); neither: not estimated, with the reason. A stretch over 42 days is not estimated (probably discontinued). Rupees = units x the article's average price before discounts. It ignores customers who bought another size or colour, so it is an upper-ish bound for the article.
- **Restocks** are inferred per day: stock minus the previous close plus that day's sales is at least max(5, 10% of the previous stock) (the received rule). Solid triangle = 20+ units and 25%+ of the stock before; hollow = small. Never called "received".
- **Weeks**: stock = last close of the week, out when 4+ of its days (or all of a shorter first/last week) were out; sales are summed. Range chips 30 days / 90 days / All (sales from the first synced order, stock from the first snapshot; days before it are hatched "no stock data").
- **Making-time marker** (from the shared count; none when the product is not counted): a batch started today is on sale after the making time; each stretch's "Order by" is its start minus the making time.
- **Coverage caption** states the snapshot span, gaps left blank, the negative-stock clamp (oversold variants are counted per day only), early snapshots re-dated to the day they close, and the location boundary: snapshots carry `locations_seen` only once stock is summed over every location, so `_siAxBuildHistory` keeps `loc` = {max, missing, firstSeen}; when max > 1 and earlier snapshots lack it, the caption says stock before `firstSeen` may be understated.
- Not built here: cover line, compare availability strip, per-size stock timeline (plans 03 P1/P2).

## 3b. Article pictures and the rolling month view (1 Oct 2026, cache v282)
- **Pictures** (`_siAxImage(code)`, `_siAxThumb(code,px,title)`, `_siAxImgFail`): the first variant, in catalog order, whose `image_url` is an https URL on `cdn.shopify.com` (anchored; lookalike hosts, http, quotes rejected). Used exactly as stored: Shopify's width parameter could not be tried from the build sandbox (`cdn.shopify.com` answers 403 through the proxy), so no resized URL is constructed and the full-size picture is downloaded then scaled by the box. Coverage on the real dump (30 Sept 2026, `shopify_products` as the page loads it): 386 of 386 articles, 332 of 332 with sales or stock; 2,066 of 2,126 variant rows carry a URL, all on `cdn.shopify.com`. No new read. A fixed square (24 chip / 44 Needs Attention row / 48 Overview row / 64 article page and situation header), lazy, `alt` = escaped title; no picture or a failed one shows the article code tile. `sw.js` is unchanged: a cross-origin image is not precached or bypassed, goes through `networkFirst`, and an opaque response is not `ok`, so it is never stored (read, not run in a browser).
- **Month by month** is a rolling window that ends at the current month and starts at the month of the first synced order, at most 12 tiles (oldest first); beyond 12, the latest 12 with a stepper. No future and no pre-data month is drawn; the current month reads "so far", the first "from <date>". Frost stays on Oct to Jan wherever they fall. Winter window and previous-year overlay are unchanged.

## 3d. Sizes card (1 Oct 2026, cache v283; one article; defaults, not facts)
Below Stock vs sales on the article page. Rows are `_siAxStats(a).sizeRows` (no new read), states come from `_siNaSizeRows`. Sorted garment sizes, then waist, then other, Unknown last.
- **Sales curve** = per size `w × (28-day share) + (1 − w) × (lifetime share)`, `w = recent ÷ (recent + 6)`, renormalised to 100% (a size with few recent units leans on its lifetime share; no recent sales anywhere gives the lifetime curve). **Stock curve** = on hand ÷ the article's on hand. Drawn as two aligned HTML bars per size; the table always sits under them.
- **Cover per size** = on hand ÷ (28-day units ÷ 4); "—" with no recent sales or no stock data. Per-size stock history is not loaded (history is per article), so there is no per-size in-stock pace: cover is an at-most figure for a size that was out part of the window.
- **Chips** (glyph + word): Out and selling (0 on hand, sold in 28 d) · Thin (under 14 days of cover with 4+ units in 28 d — the Needs Attention rule, not the 7 days first proposed, so the tab and card agree) · Over-stocked vs demand (more than 26 weeks of cover, or 2× its sales share in stock with 8+ units and over 12 weeks of cover) · No sales (none in 28 d) · No stock data · Fine.
- **Readout**: sizes whose sales share beats their stock share by 10+ points ("S and M carry 58% of sales but only 21% of stock") and the reverse ("XL is 31% of stock and 6% of sales").
- **Next batch by size:** the shared count's pieces to make for each size (`_siPlanOf(code).it.sizes`), the same as on Make next. Not counted, or ignored = no pieces, with the reason.
- **Colour is not split.** Dump check (30 Sept, 387 SKU prefixes): 26 carry more than one colour value, and those are catch-all prefixes (OVERS, CARGO, TOPS, FOG, VII, Y2K) or label noise (GB001 "acid washed / mineral wash", GST003 "mint green / blank"); line items carry no per-variant colour on a real article. An article here is one colour.
- Limits: sales are censored at zero stock (an out size reads low), returns are not synced (sales run high), K=6, 3%, 30 units, 10 points and 12 weeks are defaults.

## 3e. Portfolio (1 Oct 2026, cache v284; the whole range; defaults, not facts)
A sub-view beside Overview, Search and Compare (`_siAxPortfolioBody`, pure core `_siAxPfCalc`, readout `_siAxPfReadout`). Built only on the Explorer's own indexes (`_siAxStats`, `_siAxClassify`, `_siAxDemand`, `_siAxTimeline`), so its numbers agree with Overview, Needs Attention and the article pages; cached per data load; no Firestore read. Articles = those with counted sales or stock (the Overview's set). Missing is "—", never 0.
- **Class mix**: articles, % of articles, % of units, % of revenue per class, as three stacked bars and a table. Revenue is unit price x quantity before discounts and before later returns.
- **Category** (the Explorer's category, "Unknown" when blank) and **Season**: sales are split by the month of each order (Oct-Jan winter, else other: Feb-Sep). An article is a winter seller only when MORE than half its units sold in winter months (exactly half is not). Stock and cover follow the article. Stock value = on hand x the article's average selling price (before discounts); an article with stock and no price is counted and flagged, not valued. Group cover = group stock / group weekly pace (the headline pace), over articles that have both.
- **Concentration (Pareto)**: smallest number of articles whose cumulative share reaches 50% / 80% of units and of revenue (exactly 50% counts), top 5/10/20 shares, ranked list with cumulative share (15, then Show all). The readout calls the top 20 holding 50%+ of units concentrated and under 35% spread out (defaults).
- **Cash tied up**: each article in ONE bucket, in order: dead, slow, winner, over-stocked (Solid/Steady/Stock-constrained with 26+ weeks of cover), everything else; value at selling price. "Stuck" = dead + slow + over-stocked: under 20% of stock value is a light share, over 40% heavy (defaults).
- **Stock-out exposure** (needs the stock history): the sum, over the last 90 days, of the Stock vs sales card's own estimate (`_siAxTlSummary`), so an article gets an estimate only where those rules allow one; stretches without one are counted, not guessed. Shown as a range of units and revenue at list price, labelled an estimate. Selling articles out of stock now are counted separately.
- **Every article**: ranked table (always present) with filters by class, category and season and four orders (units per in-stock day, longest cover, stock value, units); a scatter of weeks of cover (52+ on the right edge) against units per in-stock day with HTML dots (hidden on phones; the table has the same articles). Clicking a name or dot opens the article (the Overview's Open). Missing values sort last.
- The trust banner and a Portfolio caveat (returns not synced, discounts, selling price not cost) are carried over.
- Not built (plan 09 P2): category treemap, cannibalisation clusters, margin, weekly catalogue trend.

## 3f. Compare flow and search (1 Oct 2026, cache v285)

Interface only, no metric changed. Reading of the request: "+" selects an article and shows it as a picture card in a Selected tray; keep adding (up to 5, 3 on a phone); two or more chosen enables **Compare →**, which scrolls to the comparison. The search box is the same large sticky box on all four sub-tabs and "/" focuses it. Limits: results already chosen are marked, not toggled; the tray's class chip is the Explorer's own class.

## 4. NOT offered
Refund/return rate (later refunds never synced, it would read as zero); discount depth (no discount fields); margin; true receipts (no receipt log); per-size in-stock rate (article level only).


## Returns banner removed (1 Oct 2026)

The amber "Recent sales are before later returns and cancellations" banner (Article Explorer, all tabs) and the Needs Attention amber "Returns are not synced" item were removed at the owner's request ("this is not required"). The detection (`quality.returns.synced`), the confidence cap and every calculation are unchanged. A quiet grey note, "Returns not yet synced", remains in the collapsed Data quality list and the Data checks list (not counted in the pill or trust strip). Until the returns refresh has run, recent units and revenue are still an upper limit.

## Loading screen, honest percentage and retry (1 Oct 2026, cache v287)

Inventory Intel's first open reads about 55k documents. The loader (`js/shopify.js`, "Loading, honest percentage and retry") replaces the shimmer-only page.

- **Percentage is stage-based and real.** Seven stages, weights 4 catalog, 10 orders, 50 line items, 1 weekly closes, 14 stock snapshot, 3 sync status, 18 counting the stock (the first index build) = 100. A stage counts only when its read returned. No timer, no creep, monotonic, capped at 99 until `_siLoaded` is true. The weights are a hypothesis from the dump sizes; retune from real timings. The 150-snapshot history is not in the percentage (the page is usable without it).
- **Display rules.** Overlay only if the load is still running at 300ms, kept at least 500ms once shown, then a 400ms settle. Nothing on a second open (data held). After 20s the stage is named as slow; at 90s the stage is marked failed and named. Counts ("2,126 catalog entries", "N line items") appear only once their read has returned. It sits inside the page (a host in the skeleton), never `position:fixed`, so the sidebar and Back stay clickable.
- **Retry re-reads only what failed.** Every read is its own promise and assigns its own result, so one refusal no longer discards the rest. Auto-retry twice with jittered backoff (about 2s, then 5s), a visible "Line items failed — retrying in Ns… (attempt k of 3)". Permission-denied and timeouts are never auto-retried; a 429 waits at least 10s and gets one automatic retry; cap 3 attempts per stage per visit. The final card names the stage, the last error and the attempt count, with Retry this stage, Retry everything (only when 2+ failed) and Copy details. One controller with a generation counter; a busy stage ignores a second press; leaving the page cancels every timer.
- **Unchanged on purpose:** a critical failure shows the error card and never a partial page; meta/history failures stay silent; the stock-history read keeps its own existing retry (no countdown yet).
- Not seen on a real screen or phone; weights and timings are not measured against live Firestore.

## Needs Attention: tiles and old reasons (1 Oct 2026; replaced 26 Dec 2026)

See 3b. The reasons Urgent restocks, Overstocked and Dead stock and the Overview tiles Reorder now, Stock-out risk and Stuck / stop are gone: Make next and Sell off answer them.

## Stock history: who needs which days, and what changed (1 Oct 2026, cache v289, load-time stage 1)

The history is `shopify_inventory_snapshots`, newest 150 daily documents (128 exist, 26 May to 30 Sept 2026; about 283 KB each, ~36 MB, measured from the dump). **Every figure below reads days back to the start of the article's counted window (`_siAxStats`: live date or first synced order, up to today), so each needs the WHOLE history, not a recent slice.**

| Consumer | Window it reads |
|---|---|
| `_siAxStats` via `_siAxExposure`: in-stock rate, in-stock/out days, measured days, units per in-stock day, headline pace basis, sell-through run | counted window to today (whole history) |
| `_siAxPaceEwma` (recency-weighted pace), cover | last 12 weeks |
| class (percentile of units per in-stock day), Overview scorecard counts, Needs Attention state, the tab pill, Overview tiles, Portfolio exposure and lost sales | follow `_siAxStats` (whole history) |
| `_siAxTimeline` / the Stock vs sales timeline, "All" range | from first synced order to today (whole history); 28/90 day ranges are the last N days of it |
| `_siNaSudden` (sudden stop) | last 7 days |
| Data trust: missing days, incomplete snapshot | last N days; "incomplete" is judged against the median item count of ALL days read |
| Explorer note (snapshot count and range), the text export | whole history |

**Why there is no lower cap and no first-60-then-the-rest read.** Measured on the real dump (cap of newest 60 vs all 128): 278 of 386 articles changed in-stock figures and 53 changed class. Every first-screen figure (Overview tiles, pill, classes) needs the whole window, so a partial read could only show pending anyway; it would add a second read and save nothing. `_SI_HIST_MAX` stays 150.

**What changed (no figure changes).**
- Each document is folded once (`_siAxFoldDoc`: date, snapshot time, item count, locations, per-code stock sums, oversold counts) and the history is built from folds (`_siAxHistoryFromFolds`). `_siAxBuildHistory` is the same function as before; a verbatim copy of the old code is the reference in `tests/shopify-history-cost.test.js` (identical on the real dump: 874,894 characters of history, byte for byte).
- Folds of FINAL days (up to two days ago) are cached in `localStorage['groovy-si-histfold']` (about 0.65 MB for 128 days). A warm visit reads only `date >` the newest cached day (2 documents: yesterday and today, about 0.6 MB) and rebuilds the same history. A cold visit, Retry, a cache older than 7 days since its last full read, another format version or unreadable storage is the old full read.
- With a warm cache the read starts WITH the page load (it is tiny), so it has usually landed by first paint. Cold, it still starts after the first paint, so it does not compete with the line items for bandwidth. The percentage and stage names are unchanged (history stays outside it).
- While it loads, the Overview shows "Stock history: loading…" above the two tiles, which show "…" (never 0); the pill is absent; Explorer figures show "—". A failed read shows the reason with Retry (a full read); the cache is not touched.
- Known limits: a snapshot edited retroactively after it was cached is seen only after the 7-day expiry or a Retry; a document that fails to fold still takes a slot in the cold read's 150 but not in a warm one (none exist today).
- Not measured here: network time. Reads and bytes (per visit, history only): cold 128 documents (~36 MB), warm 2 (~0.6 MB; estimated from the average document size).

## Ignore: one shared list (1 Oct 2026, cache v290, product-data sub-phase 1 of 3)

Anyone who can open Inventory Intel can ignore an article; everyone sees the same lists. Collection `inventory_article_meta/{CODE}` (doc id = the upper-case article code). Fields written now: `code, ignoredUntil (YYYY-MM-DD or null), ignoreForever, ignoredAt, ignoredBy (username), updatedAt, updatedBy`; `type` (top/bottom/other) and `season` (winter/summer/all) are validated by the rules but nothing writes them yet (sub-phase 2).
- **The one question:** "Remind me in…" 1 week / 2 weeks / 1 month / 3 months / 6 months (1 month preselected) plus a tick "Never remind me". No reason field. Dates are PKT: `ignoredUntil` is the LAST ignored day (today + 7 / 14 days, or + N calendar months clamped to the month end, e.g. 31 Jan + 1 month = 28 Feb); the article is hidden through 23:59:59.999 PKT of that day and is back the day after. Nothing is written at expiry; the client compares at read time (`_siIgnored`, client clock), and the lists recompute at each PKT midnight (the memo key carries the day). An open tab left past midnight updates on its next repaint or navigation.
- **Excluded from** (all through `_siAxLive()`, the full index minus ignored): Needs Attention list, chips, counts and the tab pill; the Overview tiles; Explorer Overview rows, tiles and category list; the Portfolio rollups; the class counts; the Explorer's header count (shows "N articles (K ignored)").
- **Still using the FULL list, on purpose** (four lines in `js/shopify.js`, held by a test): Search (an ignored article is found and marked "Ignored until D" / "Ignored for good" so it can be restored), Compare, the Ignored tab, and the demand pool that percentiles classes (so ignoring one article never changes another article's class).
- **Not filtered (SKU-level ledgers, not article lists):** the four Overview stat cards, Daily Movement, SKU Table, Weekly Close. Their figures are stock facts; hiding an ignored article there would make Inventory Value wrong.
- **Ignore buttons:** article page header, each Needs Attention row and its situation view, each Explorer Overview row. The **Ignored** sub-view (with a count) lists each article with picture, title, code, class, the date it returns (or "never"), who ignored it and Restore.
- **The read:** ONE `getDocs` per page load, started with the loader, outside the percentage; it never rejects. A failed read shows a quiet "Ignore list could not be read" with Retry on Overview, Needs Attention and the Explorer and hides nothing.
- **Writes:** merge write of the allowed fields, optimistic (memory first; a refusal restores the previous state with a toast; offline says "Saved on this device — will sync"), silent-save opt-out, audit verbs `Article ignored` / `Article restored` (Monitor bucket: Edit). Restore clears the four ignore fields (no delete; the rules refuse delete).
- **Rules need a republish** (own commit). Lead-time logic is unchanged. Not seen on a real screen.

## Type & season marks (6 Oct 2026; tab removed 26 Dec 2026)

The marks saved before (`inventory_article_meta.type` / `.season`) stay stored and are read by `_siMetaOf(code)`. They feed only the Explorer filter (Overview, Search, Portfolio) and the two Portfolio tables by saved type and season; "Unclassified" is its own bucket, an unreadable list applies no filter. They can no longer be set, and no verdict uses them: the season that counts is the one in the Product library. The app never deletes a mark.

## Already on order: open POs (6 Oct 2026; live since v525; one rule since v531)

- **The read:** one listener on `pos`, `where('ts','>=', now - 120 days)`, newest first, cap 400. Failed = "unavailable", never an empty list.
- **Pieces:** the cut pieces once the cut is recorded, else the ordered `qty`. Drafts and cancelled POs are not counted.
- **Arrived:** its day or a later day shows an unexplained stock rise of at least max(5, 50% of its pieces). A rise belongs to the PO raised last before it; on the same day the best fit in pieces. **Expires** 45 days after it was raised (a waiting draft: after it was started). Both numbers are assumptions.
- **Old-style POs are not counted anywhere** (owner, 26 Dec 2026). The chip "On order" shows only POs that count; the note beside the lists says how many old-style ones are left out.
- **Used by** the shared count alone: open pieces come off "make" there, and every screen shows that number. No screen subtracts for itself.
- **Not verified:** the 45 days and the 50% on live data; that a PO's `code` is always the Shopify code.
Tests: `tests/shopify-on-order.test.js`, `tests/shopify-po-live.test.js`.
