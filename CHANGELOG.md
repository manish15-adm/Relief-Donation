# ReliefMatch (UC61) version history

Newest first. The full project documentation (plan, requirements, design, tests, deploy, demo) is kept in the team's
project document; this file is the short record that travels with the code.

## 0.7 (17 Dec 2026)
- Pickup day and time: a donor who asks for a pickup chooses a day (today to 14 days ahead) and a time window.
- Standby stock: items no camp needs now stay on the donor's standby list; when a need for them is verified the donor is
  asked, and "yes" fulfils the need at once. Most urgent need first, nearest donor first. API: `/api/standby`.
- Live location on the https site, with the nearest town named; state and town pickers as the fallback.
  All 36 states and union territories of India, about 3,450 towns (`frontend/src/data/places-in.json`).
- Photo offers are read first (`POST /api/offers/analyse`); the donor corrects and confirms, or declines. Nothing is saved before that.
- Several items in one offer (`lines`) and up to 12 items in one need (`POST /api/needs/batch`) with one proof photo.
- Volunteers, transport partners and coordinators register and wait for an administrator; donors need no approval.
- New camp locations are approved or rejected by a coordinator or administrator (`/api/camps/pending`, `/api/camps/{id}/decision`).
- 34 items in 9 groups: Ready to eat (bread, biscuits, meal packs, dry snacks, fruit), Water, Dry rations, Baby care, Hygiene,
  Shelter, Light and power, Health, Clothing.
- Screens: top menu (bottom menu on phones), take a photo or choose from the gallery, moving picture strip on the home page,
  progress bar and people-reached line in the forms, swipeable cards on phones, slim scroll bar.
- Built-in map of all India with state outlines (`frontend/src/data/india-map.json`, built by `ci/make_map.py`). It is a sketch:
  boundaries are approximate and no international boundary line is drawn. The street map stays the default on the server.
- Your own photographs: put them in `frontend/public/slides/` and list them in `slides.json` there to replace the drawn pictures on the home page.
- Tests: demo flow 26 steps, 69 browser checks (phone size and live location included), 24 map checks in both map modes,
  100-person load test, 16 AI and 13 Java unit tests.

## 0.6 (17 Dec 2026)
- Live map that zooms and drags in all three modes (Google Maps if a key is saved in System > Settings,
  OpenStreetMap street map by default, a drawn offline map of Gujarat as the fallback). Show-everything and large-map buttons.
- Danger zones: coordinators and admins draw a circle (centre, radius, hazard, level watch / warning / severe, advice).
  Everyone sees them on the live board, donate, pickup, delivery and add-location screens; camps inside a zone are flagged.
  Volunteers, transport partners and coordinators get an alert; closing a zone sends an all-clear. API: `/api/zones`.
- Donors sign in with mobile number and birth year (no one-time code); volunteers register and an admin approves them.
- Proof photos are checked; urgent needs pop up for coordinators; notification bar; near matches (warm clothes for sweaters)
  wait for a coordinator; courier / transport pickup; user list; new colour theme; multipage site.
- Warm saffron, teal and cream look; picture icons for every relief item; animated scene (sun, tents, driving van); moving vans on the map; icons on figures and headings; drifting heading glow, page rise-in, button shine.
- Fixes: the admin AI-accuracy screen no longer fails when the check has a miss; the map no longer errors when it is closed mid-zoom.
- Tests: demo flow 19 steps, 52 browser checks, 24 map checks (street and offline map), 300-person load test, 16 AI and 12 Java unit tests.

## 0.5 (17 Dec 2026)
- Real map (Leaflet with OpenStreetMap tiles, no key) on the live board, the donate page and the verify page.
  Falls back to a drawn map when tiles cannot load. Tile address is a setting: `MAP_TILE_URL`.
- Volunteers add a new camp location by clicking the map, dragging the pin, pasting a Google Maps link or
  coordinates, or using the device location. New locations wait for a coordinator's confirmation.
- Verification is a recorded review: automatic checks (new location, duplicate, quantity against a planning guide,
  stock on hand), a checklist, the verification method, corrected quantity and priority, send back with a reason.
- Donors see the open needs with camp, district and distance, and can give to a chosen camp.
- 18 donor areas across Gujarat.
- Thank-you and utilisation message when a delivery is received.
- Live board: counting numbers, activity ticker, moving delivery routes, highlight of needs that just changed.
- Product landing page and a one-click demo guide for the jury.
- Classifier fix: an item named twice in one phrase is counted once.
- Automatic GitHub test extended to all of the above, with screenshots of the real running system.

## 0.4 (17 Dec 2026)
- Automatic GitHub test: builds all containers, starts the system, runs the demo flow end to end.

## 0.3 (17 Dec 2026)
- Package reshaped for the Sarjan 2.0 deploy portal: `docker-compose.prod.yml`, `database/` folder, single `${PORT}`,
  non-root users and health checks in every Dockerfile, `.env.prod`. Demo password shown on the sign-in page.

## 0.2 (17 Dec 2026)
- "ReliefMatch" design: landing sign-in, camp map on the board, delivery pass for donors.

## 0.1 (17 Dec 2026)
- First full system: AI service (classifier, OR-Tools matcher, redirect messages), Java backend, PostgreSQL/PostGIS
  database, React screens, Docker package.
