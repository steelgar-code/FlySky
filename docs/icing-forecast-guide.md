# FlySky icing forecast: data sources and calculation

State of the code on 25 December 2026 (`icing.js` version 6). This is the short description of how it works now. The history, decisions and early data checks are in [`icing-forecast-handoff.md`](icing-forecast-handoff.md).

> **What it is not.** It shows where the forecast has conditions in which ice can form. It is not a probability, does not say how fast ice builds up, and has not been checked against real icing reports. "No signs" does not mean safe. It assumes a fixed-wing drone without ice protection.

## 1. In short

1. Two forecasts are read: **DWD ICON** and **UK Met Office**.
2. For every hour a whole flight is checked: climb, cruise at the flight altitude, descent.
3. Each model gives red, marginal, no signs or no data.
4. The worse model decides. One red model is enough for red.

```
DWD open data ──> GitHub job (every 3 h)    ──> small files ──┐
  cloud, temperature, liquid water by layer                   │
                                                              ├─> icing.js ──> forecast view, flight verdict (option),
Open-Meteo ───────────────────────────────────────────────────┘               planner, flight time calculator
  temperature, humidity by pressure level, ground values
```

## 2. Data sources

| | DWD ICON-EU, own layers | Open-Meteo: DWD ICON and UK Met Office |
|---|---|---|
| Used for | ICON's cloud layers | UK Met Office; ICON's humidity, ground values, and everything where there are no own layers |
| Fields | cloud cover (`CLC`), temperature (`T`), liquid cloud water (`QC`), layer heights (`HHL`) | temperature and relative humidity at 1000–850 hPa (more for high flights), temperature at 700 hPa; surface pressure; 2 m temperature and humidity; weather code; visibility; precipitation; rain; low cloud |
| Heights | 10 layers from the ground to ~970 m (thinner over mountains) | pressure levels, roughly every 200–500 m; heights worked out from the surface pressure |
| Place | 44–53° N, 22–41° E, every 0.1° | anywhere |
| Time | 52 hours from the run's start; cloud and water every hour, temperature every 3 hours with the hours between calculated | 8 days asked; UK Met Office ends after ~6.5 days |
| New data | a run every 3 h, complete ~3 h after its start; the job books its own next start for that time, with an hourly schedule as backup | asked again after 3 h, after 12 h in warm weather |
| Cost | none for Open-Meteo; ~60–75 KB per file | ≈ 4 calls per update |

The job is `tools/dwd_clouds.py`, started by `.github/workflows/dwd-clouds.yml`; the files are on the branch `cloud-data`. ICON's own layers are **not** used, and humidity decides as before, when:

- the place is outside the region, or the file cannot be read;
- the hour is past the run's end;
- the run is more than 12 hours old;
- the height is above the 10 layers.

DWD publishes no ICON-EU humidity between ~0 and ~400 m, so humidity alone can miss or misjudge low cloud there. That is why the own layers were added.

## 3. How one height is judged

### 3.1 DWD ICON with its own layers

| Result | Condition in the layer |
|---|---|
| **Red** | cloud cover 50 % or more, −30 to 0 °C |
| **Red** | any liquid water in the layer, −30 to 0 °C, whatever the cloud cover |
| **Marginal** | cloud cover 50 % or more, or any liquid water, above 0 up to +2 °C |
| **Marginal** | cloud cover 10–49 %, −30 to +2 °C |
| **Marginal** | no such cloud, but red or marginal by humidity (3.2) |
| **No signs** | otherwise |

- Humidity alone can no longer make ICON red here.
- In the cruise, layers within 50 m of the flight altitude count too. On the climb and descent each layer counts for its own height.
- Each layer is judged on its own. Layers are not added up: the aircraft is in one at a time. (The cloud ceiling is different: there they are added up.)
- **Liquid water only adds evidence.** At 0 °C or colder it makes a layer red, and the reason says "liquid water confirmed by the model". Zero never lowers a result and is not mentioned: it is often zero in partial cloud. Missing data are not zero: the text says "liquid water: no data".
- **"Close to icing"** is added to a marginal result with liquid water above 0 up to +0.5 °C: a forecast error of half a degree would make it red. The colour stays marginal.
- Of several layers with the same result, one close to icing or with liquid water is named first.
- g/m³ = `QC` (kg/kg) × 1000 × air density, the average over the model square, in steps of 0.02. Under 0.01 counts as zero.

### 3.2 By humidity: UK Met Office everywhere, ICON without own layers

| Result | Condition at the level |
|---|---|
| **Red** | −30 to 0 °C and relative humidity 90 % or more |
| **Marginal** | −30 to +2 °C and 80–89 %; or above 0 up to +2 °C and 90 % or more |
| **No signs** | otherwise |

- Humidity is over water. The 90 % and 80 % limits can be changed in the settings.
- The worse of the nearest levels below and above counts, each no more than 500 m away.
- Levels less than 20 m above the ground are ignored.

### 3.3 Signs from the ground values, for both models

| Sign | When | Result |
|---|---|---|
| Freezing rain or drizzle | weather code 56, 57, 66, 67; ICON's rain at 2 m temperature of 0 °C or below; precipitation with 0 °C or below at the ground and a warmer layer above; precipitation from a humid sub-zero layer under dry or warm air | red, in every phase |
| Freezing fog | weather code 48; or 2 m temperature of 0 °C or below with visibility under 1 km or humidity of 97 % or more | red at take-off or landing |
| Low cloud between the levels | low cloud 80 % or more, everything below zero, no level red | marginal; not used within ICON's own layers |

## 4. From heights to a flight

1. **Climb** at the departure hour, from the ground to the flight altitude, at the climb rate.
2. **Cruise** for the flight duration, checked hour by hour, at a fixed height above sea level.
3. **Descent** at the hour the flight ends.
4. The model's result is the worst of the three and of the ground signs.
5. The two models are combined: the worse one counts. The text says how many models show it.

Defaults: 400 m, climb and descent 2 m/s, 2 hours. All can be changed in the settings.

**Strong signal:** both models red in the cruise, or freezing rain or drizzle in either. (Until 2026-12-31 a red "Icing risk" badge beside the verdict; now only the icing line under it.)

**Flight verdict:** icing changes it only with "Include icing in the flight verdict" on. It is off by default.

**Flight time calculator:** the same rules at every second point of the route and at B, at the hour the drone gets there, out and back; climb and descent at A.

## 5. Example

Cloud 80 % at 299–407 m at −1.0 °C, liquid water 0.12 g/m³, clear elsewhere, dry by humidity.

| Flight | DWD ICON | Why |
|---|---|---|
| 350 m | red | in the layer |
| 440 m | red | the layer is within 50 m |
| 600 m | red on the climb and descent only | crosses the layer, ≈ 1 min each way at 2 m/s |
| 200 m | no signs | the layer is above |

Shown as: "Potential icing: cloud 80 % at 300–410 m (−1.0 °C, liquid water confirmed by the model: 0.12 g/m³) · DWD ICON only". At +0.4 °C the same layer is marginal, "close to icing".

## 6. What was checked

| Check | Result |
|---|---|
| Cloud, humidity and liquid water compared (run 25 Dec 06 UTC, two hours, 17,100 points, sub-zero layers up to ~970 m) | liquid water in 100 % of layers with 80–100 % cloud, 47 % with 50–79 %, none under 50 %. Humidity of 90 % or more also in 83 % of layers with 10–49 % cloud and 45 % with under 10 % |
| Liquid water as a sign of its own (run 25 Dec 09 UTC, 17,100 points, 52 hours, 10 layers) | makes only 5 more layers red, against 2.56 million red by cloud; 71 % of the red layers have liquid water. Its value is in the strength of the evidence |
| Temperature every 3 hours instead of every hour | within 0.5 °C in 92 % of values; the wrong side of 0 °C in 2.4 % of layers with 50 % cloud or more |
| The job's files against DWD's originals | equal within rounding: 1 % cloud, 0.05 °C, 0.02 g/m³ |
| Code | `tests/icing-engine.mjs`, `icing-own-layers.mjs`, `forecast-icing.mjs`, `map-route-icing.mjs` |

One or two winter days show a direction, not a proof.

## 7. Known limits

- The 50 % and 10 % cloud limits, the 50 m margin, the +0.5 °C of "close to icing" and the humidity limits are chosen, not calibrated.
- Two models can both be wrong; cloud is among the harder things to forecast.
- A model square is ~7 km wide. Hills and local cloud are smoothed.
- DWD's European ensemble has no cloud water, so a share of runs with icing cloud cannot be given.
- Ice growth on the wing is not calculated: droplet size and wing data are missing.
- Best next step: compare with pilots' reports and measured cloud heights.

## 8. Where it is in the code

| Part | Place |
|---|---|
| Rules, flights, combining models | `icing.js`: `ownState`, `levelState`, `surfaceCues`, `stateAt`, `flight`, `combine`, `evaluate` |
| Limits | `icing.js`: `DEFAULT_THRESHOLDS`, `OWN_CLOUD_RED`, `OWN_CLOUD_MIN`, `OWN_MARGIN`, `OWN_CLOSE_C` |
| Reading DWD's files | `index.html`: `loadDwd`, `dwdLayersAt`, `dwdIcingLayers` |
| Reading Open-Meteo | `index.html`: `loadIcing`, `icingRequest`; `map.js`: `loadRouteIcing` |
| Texts and pictures | `index.html`: `icingSummary`, `icingValues`, `renderIcingProfile` |
