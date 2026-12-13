# Weather-Aware Truck Routing

A React + Django app that helps a truck driver pick the safest of three routes, given the weather
the truck will meet **at the hour it reaches each point**, its load, and the travel time.

- **Live app:** <https://safe-truck-routing.vercel.app>
- **API:** <https://truck-routing-api-14iy.onrender.com> (free Render instance: the first request after
  15 idle minutes takes ~50 s while it wakes up)
- **Walkthrough video (8:47):** https://youtu.be/bjViko9OPWg

![Chicago → Denver with a simulated storm over Nebraska and Kansas](docs/screenshot.png)

*Real routes; the storm in this screenshot is simulated, to show the risk colours and the heatmap.*

## What it does

1. You enter origin, destination, departure time, load weight and a checkpoint interval (10, 25 or 50 mi).
2. The backend gets three truck (HGV) routes, places checkpoints along each one, works out the
   truck's ETA at every checkpoint, and reads the hourly forecast **for that ETA** at that spot.
3. Each checkpoint gets a risk level from the brief's rules; each route gets miles per risk level.
4. The routes are ranked with the brief's order, and the best one is recommended with a one-line reason.
5. The map shows the routes, the checkpoints coloured by risk, a label per route (time and worst
   risk), and a weather-risk heatmap over the corridor with a 0–48 h slider. The slider also moves a
   truck marker to where the selected route would be at that hour.

Extras, all built on the same data (no extra API calls):

- **"If you leave later"**: every route is re-scored for each later departure hour inside the
  forecast window. If waiting gives a safer trip, the app says how long to wait, on which route, and
  re-plans with one click. A dot strip shows the worst risk for each hour of delay.
- **Risk profile** per route: the route as a row of dots, origin to destination, coloured by risk.
  Pointing at a dot rings that checkpoint on the map; clicking flies there.
- **Linked table and map**: clicking a checkpoint row flies the map to it and pins its forecast;
  clicking a checkpoint on the map highlights and scrolls to its row.
- Shareable links (`?trip=<id>`) that reopen a saved plan and refill the form, a swap button,
  a progress list while planning, and a phone layout (map on top, slider under it).

## Risk rules

Straight from the brief, in `backend/apps/trips/constants.py` and `services/risk.py`:

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind | < 25 mph | 25–34 | 35–44 | 45–54 | ≥ 55 mph |
| Rain | < 0.10 in/h | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | > 1.00 |
| Snow | < 0.5 in/h | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | > 3.0 |

Load rules on wind: ≥ 55 mph is No Travel for any load; 45–54 mph with more than 30,000 lb is No
Travel; 35–44 mph with more than 40,000 lb is Severe. A checkpoint's risk is the worst of wind (after
the load rules), rain and snow, and the app records which condition drove it ("wind", "snow", "load").

**Decisions where the brief is open:**

- **Shared band edges.** The table repeats edge values (0.25 is in both Moderate and High). Every
  band is lower-bound inclusive, so an edge value goes to the higher, more cautious level. No Travel
  for rain and snow uses the brief's strict "greater than": exactly 1.00 in/h of rain is Severe.
- **Rain** is Open-Meteo's `rain + showers` (it splits large-scale rain from convective showers).
  Wind is sustained 10 m wind, not gusts; gusts are fetched but not used, to match the brief's
  thresholds.
- **Miles per level.** Each checkpoint stands for the stretch of road around it (halfway to each
  neighbour), so miles per level always add up to the route length.
- **Beyond the forecast.** Checkpoints whose ETA falls outside the forecast are marked "No forecast"
  and counted apart; they never count as Low.

## Recommendation

The brief's order: fewest Severe miles → fewest High miles → lowest average risk → shortest travel
time. The brief doesn't place **No Travel**; it is ranked **first**, because a route you must not
drive can't beat one you can. The full key is `(No Travel mi, Severe mi, High mi, average risk,
duration)`. Average risk is mile-weighted (Low = 0 … No Travel = 4). Miles are compared at 0.1 mi so
float noise never decides. The reason shown names the first criterion that separated the winner
from the runner-up.

The departure advisor uses the same order without travel time, and suggests the earliest departure
that reaches the safest outcome available in the window. A later departure that only looks safer
because part of the trip falls outside the forecast is not suggested.

## Routes

openrouteservice (HeiGIT) `driving-hgv`, with the load passed as the vehicle's weight restriction.
The public API only returns alternative routes for trips under ~100 km, and trucking is mostly
longer. So the backend asks for the best route plus routes through via points set perpendicular to
the origin–destination line, drops out-and-back spurs the via points can create, and keeps the ones
that overlap the others by less than 80 %. All these requests go out in parallel.

## Performance

- **Planning a trip:** one route round trip (the requests run in parallel) and one weather fetch for
  every checkpoint *and* the heatmap corridor. Open-Meteo bills every location as a call, so points
  are snapped to a 0.1° grid (~11 km, about the resolution of the models behind it) and each cell is
  fetched once, in batches of 50 sent a few at a time. A rate-limit answer (429) is retried with a
  short wait. Forecasts are cached for 30 minutes. A Chicago → Denver plan takes about 5 s, down from 12 s when
  the calls ran one after another.
- **Heatmap loads after the routes:** the corridor is most of the forecast points, so the plan
  (routes, checkpoints, recommendation, departure advisor) comes back first and the heatmap is
  fetched right after from `GET /api/trips/<id>/heatmap/`, computed once and stored with the trip.
- **Weather fallback:** Open-Meteo's free quota is counted per IP address, and a free cloud host
  shares its outbound IP with many other apps, so the quota can be gone before this app makes a
  call. When Open-Meteo answers with a rate limit, the same points come from MET Norway's
  Locationforecast (free, global, no daily quota) for the next 30 minutes. Its wind comes in m/s and
  its precipitation as liquid water, so precipitation at or below 0 °C counts as snow (1 mm of water ≈
  0.7 cm of snow, the ratio Open-Meteo itself uses). Requests are paced under its 20/s limit.
- **Heatmap slider:** the heatmap's GeoJSON is uploaded once per trip, with one property per forecast
  hour (`r0` … `r48`). Moving the slider only swaps the layer's `heatmap-weight` expression, so
  MapLibre redraws on the GPU without re-sending data.
- The departure advisor reuses the hourly series already fetched for the checkpoints.

## Architecture

```
backend/                     Django 5 + DRF
  core/settings/             common / local / production, all from environment variables
  apps/trips/
    constants.py             thresholds and load rules from the brief
    services/                pure logic, no Django views
      risk.py                checkpoint classification
      sampling.py            checkpoints, ETAs, miles covered
      recommendation.py      route summaries and ranking
      routing.py             openrouteservice client (routes, via points, geocoding)
      weather.py             Open-Meteo client (grid-deduped, batched, cached) + fallback switch
      metno.py               MET Norway fallback client and unit conversion
      planner.py             ties it together; departure scan; heatmap corridor
    views/ serializers.py    POST /api/trips/, GET /api/trips/<id>/[heatmap/], GET /api/geocode/?q=
    tests/                   59 tests; providers mocked at the HTTP layer
frontend/                    React 19 + TypeScript + Vite
  src/api/                   typed client, react-query hooks
  src/state/                 zustand store (trip, selected route, slider, focus/hover)
  src/components/            form, routes, risk profile, departure advisor, table, slider
  src/map/TripMap.tsx        MapLibre GL (OpenFreeMap tiles, no key)
```

Each plan is stored (`Trip`, with the request and the full plan as JSON), so a link reopens it
exactly as computed, without calling the providers again.

## Run it locally

You need Python 3.12, Node 20+, and a free openrouteservice key from <https://account.heigit.org>.

```bash
# backend
cd backend
cp env.example .env          # then set ORS_API_KEY
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-test.txt
python manage.py migrate
python manage.py runserver   # http://127.0.0.1:8000

# frontend (another terminal)
cd frontend
npm install
npm run dev                  # http://localhost:5173, proxies /api to :8000
```

Tests and checks:

```bash
cd backend && pytest
cd frontend && npm run lint && npm run build
```

In production the frontend reads the API address from `VITE_API_URL`; the backend needs
`DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `ORS_API_KEY` and optionally
`DATABASE_URL`. The routing key stays on the server, never in the browser.

## Limits and what I'd do next

- Forecasts are a model's hourly values at a point; real conditions vary within the hour and between
  checkpoints. A 10 mi interval narrows the gaps at the cost of more forecast points.
- Route alternatives come from via points, so on some trips two options can still share long
  stretches.
- Next: stream real progress from the backend (the progress list in the UI advances on a clock,
  since the plan comes back in one response), use gusts as an optional stricter mode, and add
  road-closure and chain-law data where it exists.

## Data sources

Routing and geocoding: openrouteservice by HeiGIT, © OpenStreetMap contributors. Weather:
Open-Meteo, with MET Norway (Locationforecast 2.0, CC BY 4.0) as fallback. Map tiles: OpenFreeMap / OpenMapTiles.
