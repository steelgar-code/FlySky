# FlySky — usability review and proposals, 24 December 2026

How it was done: the forecast view and the settings on a 390 × 844 px phone with test data (Models mode, 24 h, 600 m), a look at the code behind what stood out, DWD's files, and the open items of the November review. Not covered: the satellite map's screens, a real phone in sunlight, battery use. Nothing in the app was changed.

Effort: S = one small batch, M = one normal batch, L = several.

## 1. Safety first

**1.1 Icing can underrate low cloud in ICON — M.** The icing check reads ICON's humidity at 975 and 950 hPa. DWD publishes no 975 hPa level for ICON-EU: that value is filled in between ~0 and ~400 m, so freezing cloud there can stay under the humidity limit. A guard exists: ICON's low cloud of 80 % or more with everything below zero gives "marginal" (the thin-layer cue). So such cloud can be shown as marginal instead of red, and under 80 %, or with a warmer layer above, ICON shows nothing. UK Met Office is checked separately. No missed case has been reproduced; the Zaporizhzhia cloud of 25 December is above zero (+0.4 °C at 300–400 m), so it is not one.

Proposal: DWD's own cloud and temperature per layer, for the layers the flight crosses. Cloud of 50 % or more at 0 °C or colder: red; less cloud, or up to +2 °C: marginal. It only adds to the present check, never clears it. Temperature must come from DWD's layers too: on 25 December, 09 UTC, the cloud layer had +0.4 °C between +1.4 °C below and +5.6 °C above. DWD's cloud water (`QC`) was 0.000 g/kg in that 75 % cloud, so zero there must not count as "no icing". Cost: temperature files are ~1 MB each, 14 layers × 52 hours ≈ 0.7 GB more per run for the job (cloud today ≈ 0.4 GB).

**Built on 2026-12-25** as in 1.1a: [`icing-forecast-guide.md`](icing-forecast-guide.md).

**1.1a What the owner's document adds** ("UAV Atmospheric Icing Risk Model", version 1.0, 25 December 2026).

- Most useful: judge icing by the model's liquid cloud water below zero, not by humidity. DWD publishes it per layer (`QC`). Tested on run 2026-12-25T06Z, hours 6 and 18, 9 layers above the lowest, up to ~970 m, 17,100 points (101,000 sub-zero values, down to −9.5 °C):

| Sub-zero layer | Has liquid water (over 0.001 g/kg) | Humidity 90 % or more |
|---|---|---|
| Cloud 80–100 % | 100 % | 100 % |
| Cloud 50–79 % | 47 % | 100 % |
| Cloud 10–49 % | 0 % | 83 % |
| Cloud under 10 % | 0 % | 45 % |

  Cloud of 50 % or more caught all points with liquid water. Of all sub-zero values the humidity rule marks 90 %, the cloud rule 71 %, liquid water 56 %. One winter day without ice cloud: a direction, not a proof.
- Changed proposal for ICON where DWD's layers exist: red at 0 °C or colder with cloud of 50 % or more; the reason names liquid water when the model has it, as g/m³ (`QC` × air density). Humidity of 90 % without such cloud: marginal, not red. UK Met Office stays as it is. No data is "unknown", never "none".
- Not possible now: the share of ensemble runs with sub-zero liquid cloud. DWD's European ensemble has temperature and moisture per layer, no cloud water.
- Not useful here: the index from onboard sensors (weaker than the present rules), ice growth on the wing (needs droplet size and wing data).
- Mistake in the document: the weight for −20 < T < −15 °C is `(−20 − T) / 5`, which is negative (−0.5 at −17.5 °C); it should be `(T + 20) / 5`. The same in its Python code.
- Clouds and other forecasts: little new. Worth taking: compare ceilings with measured ones (airport reports), show the age of the run (done).

**1.2 The verdict and the ceiling — S, after the comparison.** *(The stricter half was built on 2026-12-25, plan §19; cloud only above the altitude still counts.)* The verdict counts all cloud up to 3 km. Use the ceiling against the flight altitude: a ceiling at or below it blocks, partial cloud makes it uncertain, cloud only above it does not count.

## 2. Easier to use

| # | What I saw | Proposal | Effort |
|---|---|---|---|
| 2.1 | "Can I fly now?" is 681 px high and does not fit on the first screen. "No suitable window in the next 24 h", the second most important answer, is under the icing text. Icing is said three times: badge, red sentence, box. | Order: verdict, reason, **next suitable window**, ceiling, the six tiles, the hour bar. Icing once, as one line that opens. | S |
| 2.2 | Every chart has its own selected hour. A tap on one chart does not move the others, the top card or the clouds of another card. | One selected hour for the whole page, with "now" to go back. | M |
| 2.3 | The header and the bottom bar take about a fifth of the phone screen all the time. The language list, used once, sits in the header; the place name scrolls away. | Language into the settings; the place name in the header; the bottom bar on one row: the window, and a small button for Ensemble / Models. | S |
| 2.4 | The page is 5,240 px long, 6.7 screens. "Forecast Summary" mostly repeats the peaks of the charts below it. | Fold the summary by default, or move each peak into its chart's title line. | S |
| 2.5 | Three quarters of the texts are 11 px or smaller. Most buttons are 24–31 px high; 40–48 px is comfortable, more so with gloves. | 12–13 px as the smallest text, larger tap areas, then a light "daylight" theme. | S, theme M |
| 2.6 | The settings start with the models and request counters. The flight limits, which decide the verdict, come after the profile, icing and units. | Order: flight limits, flight profile, planner, alerts, units and language; models and counters last under "Advanced". | S |
| 2.7 | Cut texts on a phone: the time zone in the sunrise line, the coordinates' line. | Shorten or wrap them. | S |
| 2.8 | Ensemble, Models, median, 80 % range and confidence are not explained where they appear. | An ⓘ on each card in plain words, and a three-step first start: place, aircraft limits, altitude. | M |
| 2.9 | Red, yellow and green alone separate the hours. | A pattern on the "not suitable" hours for colour-blind users. | S |

## 3. Faster and more reliable

| # | Today | Proposal | Effort |
|---|---|---|---|
| 3.1 | Every start asks the network first, also on a weak connection (batch 2a). | Start from the phone's copy at once; a "Reload" bar when there is a new version. | M |
| 3.2 | Chart, icon and style libraries come from three outside servers; the style library (126 KB) builds the styles on the phone at every start and its version is not fixed (batches 2b, 2c). | Own fixed copies, and one ready style file. | M |
| 3.3 | All three languages are loaded: 94 KB of text, two thirds never used. | Load only the chosen one. | S |
| 3.4 | `index.html` is 477 KB in one file, so each change is slow to review and test. | Move the clouds block, the calculations and the texts to files of their own, one at a time, while working on them. | M |

Already good: the map and the alerts load only when needed, an hour change redraws in ~10 ms, one saved forecast serves all windows.

## 4. New

| # | What | Why | Effort |
|---|---|---|---|
| 4.1 | **"What I saw" button:** ceiling, visibility, flew or not, saved with what each model said for that hour | Answers "which model to trust here" with your own data; needed for 1.2 | S–M |
| 4.2 | **Copy briefing / share link:** place, time, verdict, reason, ceiling, icing, next window as text; a link that opens the place | For the team chat | S |
| 4.3 | **Coordinates and MGRS in the search, renaming favourites** (batch 3b) | Launch sites have no names | S |
| 4.4 | **My sites:** one line per favourite with its verdict and next window | "Where can I fly today?" | M |
| 4.5 | **DWD's detailed wind and temperature** from the same job | Wind at the flight altitude and icing from 14 layers instead of a few levels | M–L |
| 4.6 | **Aircraft profiles:** limits, speed, endurance; the calculator warns when the way back eats the reserve | One tap instead of changing many settings | M |
| 4.7 | **Wind direction** in the forecast view | Launch and landing heading | S |
| 4.8 | **Planner: daylight only**, and a notification while the app is open when lightning comes closer | | S each |

## 5. Suggested order

1. **A — Icing blind spot** (1.1).
2. **B — Answer first:** 2.1, 2.3, 2.4, 2.6, 2.7.
3. **C — One selected hour** (2.2) and larger text and buttons (first part of 2.5).
4. **D — "What I saw"** (4.1), then the ceiling in the verdict (1.2) after some days of notes.
5. **E — Fast start:** 3.1, then 3.2.
6. **F — Sites and sharing:** 4.2, 4.3, then 4.4.
7. Later: 4.5, 4.6, daylight theme, the rest.
