# How to deploy ReliefMatch (UC61) on the Sarjan 2.0 portal

The hackathon portal builds and runs the app from our GitHub repo:
https://github.com/abhishek11-blip/ctrl-alt-profit-ziqn

## 1. Put the code in the GitHub repo (no installs needed)
Claude cannot reach this repo until your GitHub account is linked to Claude, so upload by hand:
1. Extract `reliefmatch-v0.7.zip` on your laptop.
2. Open the repo link above, click **Add file > Upload files**.
3. Open the extracted folder, select **everything inside it** (Ctrl+A), and drag it into the GitHub page.
   The files must land at the top of the repo: `docker-compose.prod.yml`, `.env.prod`, `backend/`, `frontend/`, `database/`, `ai-service/`.
4. Write a message such as "Version 0.7" and click **Commit changes**. GitHub takes about 100 files at a time: upload one folder after another.

## Uploading a new version later
Repeat step 1 with the new zip: GitHub replaces files that have the same name.
Browser upload skips files and folders whose names start with a dot. After each upload, check these two by hand and
edit them on GitHub (pencil icon) if the version notes say they changed: `.env.prod` and `.github/workflows/test.yml`.
Version 0.7 changes neither of them.
Then open the **Actions** tab and wait for the green tick before deploying.

## 2. Deploy
1. Open the portal: Team > Deploy.
2. When the admin has enabled deployment, click **Deploy**.
3. Watch the deployment log. If it fails, copy the log text and send it to Claude.

## 3. Check it
Open the URL the portal shows. The sign-in page shows the demo password.
Health check: add `/api/health` to the URL; it should show `"backend":"UP"`.

## What the portal requires, and where we meet it
| Portal rule | Where it is met |
| --- | --- |
| `docker-compose.prod.yml` + `backend/`, `frontend/`, `database/` at repo root | Repo root |
| Exactly one service publishes `${PORT}` | `frontend` publishes `${PORT}:8080`; nothing else publishes a port |
| prod profile | No service has a profile, so all are always deployed |
| Bind to 0.0.0.0 | nginx, Spring Boot (`server.address=0.0.0.0`) and uvicorn (`--host 0.0.0.0`) |
| Settings in `.env.prod`, no real secrets | `.env.prod` holds demo-only values; database and AI service are not reachable from outside |
| Non-root `USER` and `HEALTHCHECK` in every Dockerfile | `backend/`, `frontend/`, `database/`, `ai-service/` Dockerfiles |
| No hard-coded secrets, no eval() | Passwords only come from settings; no eval() anywhere |

## Optional settings
- `MAP_TILE_URL` in `.env.prod`: leave it out to use OpenStreetMap. Set it to another tile address (for example GeoServer) later.
- The microphone works only when the site address starts with https. On an http address, use Windows key + H to dictate into the offer box.

## Demo users
| Username | Role |
| --- | --- |
| donor1 | Donor |
| corporate1 | Corporate donor (bulk offers) |
| volunteer1 | NGO Volunteer (posts needs) |
| coordinator1 | Relief Coordinator (verifies needs, deliveries) |
| admin | Administrator (audit trail, demo reset) |
