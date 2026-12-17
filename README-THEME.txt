RELIEFMATCH v0.7 — CIVIC BLUE THEME
===================================
This is the supplied full v0.7 application, redesigned to match the appearance
of ReliefMatch-Preview(1).html. The offline example in that HTML was used only
as a visual design reference; it does not replace the v0.7 business logic.

VISUAL CHANGES
- White public pages, navy #14294B typography, royal blue #214ECC actions,
  pale blue #F3F6FB workspaces, warm amber accents and Manrope typography.
- Original reference illustration, photography-style AI relief imagery and
  additional community illustrations and two optional animated sequences.
- Side-by-side public hero, compact role cards and quick donor sign-in below.
- Sign-in forms and demo role selection separated into visual sections.
- Desktop workspaces with persistent sidebar; mobile bottom navigation.
- Light cards, clearer hierarchy, consistent inputs, controls and status labels.
- Existing alternate themes, languages, text size and slide-pause options remain.
- Illustrative generated imagery does not depict verified real disaster events.

FUNCTIONALITY
The original App, API, Offers, Needs, Board, Pickups, Deliveries, Admin, Users,
Account, Zones, Standby, map code, business rules, database and backend are
unchanged. The full original v0.7 flows remain: genuine sign-in, donor/giver
selection and product quantities, text/voice/photo offers, matching, verification,
camp coordination, allocation, transportation, delivery, standby and audit.
The original product selection and all input/control IDs are preserved.

RUN THE COMPLETE APPLICATION
Extract the full ZIP to a directory and follow the original DEPLOY.md / README.md.
Install and start Docker Desktop if needed.
Windows: double-click START-RELIEFMATCH.cmd or use PowerShell:
    if (!(Test-Path .env)) { Copy-Item .env.prod .env }
    $env:PORT = '8080'
    docker compose -f docker-compose.prod.yml up -d --build
macOS/Linux:
    test -f .env || cp .env.prod .env
    PORT=8080 docker compose -f docker-compose.prod.yml up -d --build
Open http://localhost:8080.
An existing .env and database should be preserved for existing installations.
Use synthetic data for the demo. Change demo settings and credentials before
any production use, as specified in the original deployment documentation.

The optional HTML design preview is a gallery of screenshots from a running
application with demo data. It does not include or simulate the live services.

VALIDATION
- Final frontend build and lint completed successfully (existing warnings).
- Original browser test suite: 69 passed, 0 failed on the final theme.
- Ran with original backend, AI service and isolated PostgreSQL/PostGIS database.
- The optional external LLM was not configured; original fallback matching and
  classification were tested. External map tiles were simulated in browser tests.
- Desktop and mobile page screenshots were captured from the running UI.
