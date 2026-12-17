# UC61 Relief Donation and Need Matcher

Sarjan 2.0 · SARJAN-2027-T04-UC61 · Team Ctrl + Alt + Profit

Matches offers of help with verified needs, so the right things reach the right place.
Standalone system; built to connect to SurakshaSetu 360 through its REST API after selection.

## Parts
| Folder | What it is | Technology |
| --- | --- | --- |
| `frontend/` | Landing page and screens for donors, NGO volunteers, coordinators, admin (works on phone; installable as an app); real map | React + TypeScript, Leaflet, served by nginx |
| `backend/` | Business rules, sign-in, permissions, need verification, slots, live board, audit trail | Java 25, Spring Boot 4 |
| `ai-service/` | Offer understanding (3 languages, text/voice/photo), matching, redirect messages | Python 3.13, FastAPI, OR-Tools |
| `database/` | Needs, offers, allocations, camps; distances with PostGIS | PostgreSQL 18 + PostGIS |

## Run
See [DEPLOY.md](DEPLOY.md). The Sarjan 2.0 portal runs `docker-compose.prod.yml` with `.env.prod`.
Locally: `cp .env.prod .env && PORT=8080 docker compose -f docker-compose.prod.yml up -d --build`.

## Tests
- AI service: `cd ai-service && python -m pytest -q` (runs automatically during the Docker build)
- Backend: `cd backend && mvn test` (runs automatically during the Docker build)

## API (all under /api, sign-in required except login, demo-info and health)
| Method and path | Who | Purpose |
| --- | --- | --- |
| POST /auth/login | anyone | Sign in, returns a token |
| GET /board | all | Live met / unmet needs, deliveries on the way, activity feed (FR-005) |
| GET /config | all | Map tile settings (no secrets) |
| GET /zones | all | Open danger zones with the camps inside each (`?all=true` adds closed ones, coordinator and admin only) |
| POST /zones, PUT /zones/{id}, POST /zones/{id}/close | coordinator, admin | Add, change or close a danger zone; staff get an alert for warning and severe zones |
| GET /camps, POST /camps | all / volunteer, coordinator | Camps; add a camp location anywhere in India (a volunteer's waits for approval) |
| GET /camps/pending, POST /camps/{id}/decision | coordinator, admin | New locations waiting; approve, or reject with a reason |
| POST /auth/register | anyone | Register as volunteer, transport partner or coordinator; an administrator approves |
| PUT /auth/location | all | Save the device's live position (latitude, longitude, nearest town) |
| POST /needs, POST /needs/batch | volunteer, coordinator | Post a need, or up to 12 items at once with one proof photo (FR-001) |
| GET /needs/reviews | coordinator | Pending needs with automatic checks |
| POST /needs/{id}/verify | coordinator | Recorded review: method, checklist, corrected quantity, or send back with a reason |
| GET /needs/open | all | Open needs with distance from the donor |
| POST /offers/analyse | donor | Read a text, voice note or photo and return what was understood; nothing is saved |
| POST /offers | donor | Offer by text, voice, confirmed photo or a list of items, or to a chosen need; pickup day and time; returns camp, slot or redirect (FR-002 to FR-004) |
| GET /standby/mine, POST /standby/{id}/answer | donor | Standby items, and the donor's yes or no when a camp needs them |
| GET /standby | coordinator, admin | Standby stock held by donors, by item |
| GET /offers/mine | donor | My offers, delivery passes and thank-you data |
| GET /deliveries, POST /deliveries/{id}/received | volunteer, coordinator | Confirm arrivals |
| GET /items | all | Standard relief item list |
| GET /audit | coordinator, admin | Audit trail |
| POST /admin/reset-demo | admin | Reset demo data |

## Settings (`.env.prod`)
| Name | Purpose |
| --- | --- |
| DB_PASSWORD, AI_SERVICE_TOKEN | Internal only; never reachable from outside the private network |
| DEMO_PASSWORD, SHOW_DEMO_PASSWORD | Password of the demo users, and whether the sign-in page shows it |
| LLM_BASE_URL, LLM_API_KEY, LLM_MODEL | Approved LLM (optional; the built-in classifier is used when empty) |
| MAP_TILE_URL | Map tile address (optional; OpenStreetMap when empty; point it at GeoServer later) |

## Data and pictures
| What | Source | Licence |
| --- | --- | --- |
| Towns of India (`frontend/src/data/places-in.json`, built by `ci/make_places.js`) | GeoNames, through the npm package all-the-cities | CC BY 4.0 (package MIT) |
| State outlines (`frontend/src/data/india-map.json`, built by `ci/make_map.py`) | npm package react-datamaps-india | MIT |
| Neighbouring land in the same file | npm package world-atlas, from Natural Earth | ISC, public domain data |
| Street map pictures | OpenStreetMap tile server | ODbL, credit shown on the map |

The built-in map is a sketch for orientation: boundaries are approximate and no international boundary line is drawn.
The pictures on the home page are drawings made for this project. To show your own photographs instead, put them in
`frontend/public/slides/` and list their names in `slides.json` there (see the README in that folder). All people, camps and
phone numbers in the demo data are made up.

See [CHANGELOG.md](CHANGELOG.md) for the version history.
