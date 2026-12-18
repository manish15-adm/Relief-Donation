#!/usr/bin/env python3
"""Opens the board, the danger zone screen and the donor screen in a real browser and tries the map the way a person would:
zoom with the buttons and the wheel, drag, show everything, large map, add a danger zone, close it. Saves pictures.

Usage: python3 ci/map_test.py http://localhost:8080 [folder for pictures]
Works whichever map is showing (street map from tiles, or the offline map). The demo data is reset first.
"""
import json, os, sys, urllib.request
from playwright.sync_api import sync_playwright

URL = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080").rstrip("/")
SHOTS = (sys.argv[2] if len(sys.argv) > 2 else "map-shots").rstrip("/") + "/"
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
os.makedirs(SHOTS, exist_ok=True)
ok, bad, errs = [], [], []


def check(name, cond, detail=""):
    (ok if cond else bad).append(name)
    print(("  ok   " if cond else "  FAIL ") + name + ((" :: " + str(detail)[:300]) if detail and not cond else ""), flush=True)


def api(method, path, body=None, token=None):
    req = urllib.request.Request(URL + "/api" + path, data=None if body is None else json.dumps(body).encode(), method=method)
    req.add_header("Content-Type", "application/json")
    if token: req.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(req, timeout=60) as res:
        t = res.read().decode(); return json.loads(t) if t else None


info = api("GET", "/auth/demo-info")
login = lambda u: api("POST", "/auth/login", {"username": u, "password": info["password"]})["token"]
api("POST", "/admin/reset-demo", token=login("admin"))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])

    def open_as(user, route):
        ctx = b.new_context(viewport={"width": 1366, "height": 900})
        ctx.add_init_script("localStorage.setItem('uc61.token', %s)" % json.dumps(login(user)))
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append("page error: " + str(e)))
        if os.environ.get("FAKE_TILES"):
            # Offline test of the street map: every map picture is answered here instead of by the tile server.
            import sys as _s; _s.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
            from fake_tiles import tile
            def _tile(route):
                parts = route.request.url.split("?")[0].replace(".png", "").split("/")
                try: x, y = int(parts[-2]), int(parts[-1])
                except ValueError: x = y = 0
                route.fulfill(status=200, content_type="image/png", body=tile(x, y))
            pg.route("**/tile.openstreetmap.org/**", _tile)
        pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" and ("Content Security Policy" in m.text or not m.text.startswith("Failed to load resource")) else None)
        pg.on("response", lambda r: errs.append(f"server error {r.status} on {r.url}") if r.status >= 500 and "/api/" in r.url else None)
        pg.goto(URL + "/" + route)
        return pg

    # ---------------------------------------------------------------- the board, as a donor
    pg = open_as("donor1", "board")
    pg.wait_for_selector(".mapwrap", timeout=15000)
    # Either the street map has pictures, or after a few seconds the offline map takes over.
    pg.wait_for_function("() => document.querySelector('.leaflet-tile-loaded') || document.querySelector('.sketch svg .zone-ring')", timeout=20000)
    street = pg.evaluate("() => !!document.querySelector('.leaflet-container')")
    print("  map in use:", "street map (tiles)" if street else "offline map")
    pg.wait_for_timeout(1500)
    RING = "path.zone-ring.severe, .zone.severe .zone-ring"
    ANY_RING = "path.zone-ring, .sketch .zone-ring"
    rect = lambda sel: pg.evaluate("s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; }", sel)
    check("the board shows 5 danger zones on the map", pg.locator(ANY_RING).count() == 5, pg.locator(ANY_RING).count())
    check("a severe zone beats and the key is shown", pg.locator(RING).count() >= 1 and pg.locator(".zone-key").count() == 1)
    body = pg.inner_text("body")
    check("danger zone panel names the zones", "Tapi river flood belt, Surat" in body and "Kutch coast cyclone alert" in body, body[:200])
    check("the camp inside a severe zone is flagged", "Severe flood zone" in body and "Camp C" in body)
    check("a zone lists the camps inside it", "1 camp inside: Camp C - Adajan Shelter" in body)
    pg.screenshot(path=SHOTS + "01-board.png")

    base = rect(RING)
    box = pg.locator(".mapwrap").bounding_box()
    zoom_in = ".leaflet-control-zoom-in" if street else ".sk-zoom button[aria-label='Zoom in']"
    zoom_out = ".leaflet-control-zoom-out" if street else ".sk-zoom button[aria-label='Zoom out']"
    pg.click(zoom_in); pg.wait_for_timeout(900)
    z1 = rect(RING)
    check("the + button zooms in", z1 and base and z1["w"] > base["w"] * 1.5, (base, z1))
    pg.screenshot(path=SHOTS + "02-zoomed-in.png")
    pg.click(zoom_out); pg.wait_for_timeout(900); pg.click(zoom_out); pg.wait_for_timeout(900)
    z2 = rect(RING)
    check("the − button zooms out", z2 and z1 and z2["w"] < z1["w"] * 0.7, (z1, z2))
    pg.click(".map-tools button[aria-label='Show everything on the map']"); pg.wait_for_timeout(900)
    f = rect(RING)
    check("'show everything' brings every zone back into view", f and abs(f["w"] - base["w"]) < base["w"] * 0.35 + 6, (base, f))

    # dragging: refresh map position
    pg.locator(".mapwrap").scroll_into_view_if_needed()
    pg.wait_for_timeout(300)
    box = pg.locator(".mapwrap").bounding_box()
    cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5
    def map_ring():
        r, m = rect(RING), rect(".mapwrap")
        return {**r, "x": r["x"] - m["x"], "y": r["y"] - m["y"]} if r and m else None
    before = map_ring()
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx + 40, cy + 20, steps=4); pg.mouse.move(cx + 90, cy + 45, steps=6); pg.mouse.up(); pg.wait_for_timeout(500)
    after = map_ring()
    check("dragging moves the map", after and before and 60 < after["x"] - before["x"] < 120 and 25 < after["y"] - before["y"] < 65, (before, after))
    pg.click(".map-tools button[aria-label='Show everything on the map']"); pg.wait_for_timeout(900)

    # wheel: only after the map has been clicked
    start = rect(RING)
    pg.mouse.move(cx, cy); pg.mouse.wheel(0, -400); pg.wait_for_timeout(700)
    untouched = rect(RING)
    check("the wheel leaves the map alone until it is clicked (the page can scroll)", untouched and abs(untouched["w"] - start["w"]) < 2, (start, untouched))
    # a spot near the zone that is plain map (not a camp or a zone, which would be chosen by the click)
    pg.locator(".mapwrap").scroll_into_view_if_needed()
    pg.wait_for_timeout(300)
    start = rect(RING)
    mx, my = start["x"] + start["w"] / 2, start["y"] + start["h"] / 2
    plain = "([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && !e.closest('.leaflet-interactive, .leaflet-marker-icon, .leaflet-control, .zone, .camp-dot, button, .zone-key') && !!e.closest('.mapwrap'); }"
    ax, ay = next(((mx + dx, my + dy) for dx, dy in [(-50, -50), (50, -50), (-50, 50), (50, 50), (0, -70), (-70, 0), (70, 0), (0, 70)] if pg.evaluate(plain, [mx + dx, my + dy])), (mx - 50, my - 50))
    level = "() => { const z = [...document.querySelectorAll('.leaflet-tile')].map((i) => Number(i.src.split('/').slice(-3)[0])).filter((n) => !isNaN(n)); return z.length ? Math.max(...z) : null; }"
    z0 = pg.evaluate(level)
    pg.mouse.click(ax, ay); pg.wait_for_timeout(300)
    pg.mouse.wheel(0, -250); pg.wait_for_timeout(1300)
    wheeled, z1 = rect(RING), pg.evaluate(level)
    grew = (z0 is not None and z1 is not None and z1 > z0) or (wheeled and start and wheeled["w"] > start["w"] * 1.3)
    check("the wheel zooms the map after it has been clicked", grew, (start, wheeled, z0, z1))
    pg.click(".map-tools button[aria-label='Show everything on the map']"); pg.wait_for_timeout(900)

    # selecting a zone from the list, and the large map
    pg.click(".zone-item:has-text('Tapi river')"); pg.wait_for_timeout(1200)
    check("choosing a zone in the list shows what to do", "Sample alert for the demonstration. Keep vehicles away" in pg.inner_text("body"))
    pg.screenshot(path=SHOTS + "03-zone-chosen.png")
    pg.click(".map-tools button[aria-label='Open a large map']"); pg.wait_for_timeout(1000)
    full = pg.locator(".mapwrap.full").bounding_box()
    check("the large map fills the screen", full and full["width"] >= 1360 and full["height"] >= 880, full)
    pg.screenshot(path=SHOTS + "04-large-map.png")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
    check("Escape closes the large map", pg.locator(".mapwrap.full").count() == 0)
    pg.context.close()

    # ---------------------------------------------------------------- the donor's screen warns about unsafe camps
    pg = open_as("donor1", "donate")
    pg.wait_for_selector(".needed-row", timeout=15000); pg.wait_for_timeout(1200)
    body = pg.inner_text("body")
    check("donors see a danger tag next to needs at a camp in a danger zone", "Warning cyclone zone" in body, body[:300])
    pg.screenshot(path=SHOTS + "05-donor.png")
    pg.locator(".needed-row", has_text="Bhuj").first.locator("button.give").click(); pg.wait_for_timeout(600)
    check("choosing such a need explains the danger", "Kutch coast cyclone alert" in pg.inner_text("body") and "Deliver before dark" in pg.inner_text("body"))
    pg.context.close()

    # ---------------------------------------------------------------- the coordinator adds and closes a danger zone
    pg = open_as("coordinator1", "zones")
    pg.wait_for_selector(".zone-row", timeout=15000); pg.wait_for_timeout(1500)
    check("the coordinator sees the open zones", pg.locator(".zone-row").count() == 5, pg.locator(".zone-row").count())
    pg.click("button:has-text('Add a danger zone')"); pg.wait_for_timeout(500)
    pg.fill("form.zone-form input[maxlength='80']", "Rajkot Aji river overflow")
    pg.select_option("form.zone-form select", "FLOOD")
    pg.fill("form.zone-form input[type='number']", "9")
    pg.check("label.level.severe input")
    pg.fill("form.zone-form textarea", "Keep vehicles off the river road.")
    pg.click("form.zone-form button[type='submit']"); pg.wait_for_timeout(500)
    check("saving without a centre asks for one", "place the centre" in pg.inner_text("body"))
    box = pg.locator(".mapwrap").bounding_box()
    pg.mouse.click(box["x"] + box["width"] * 0.45, box["y"] + box["height"] * 0.5); pg.wait_for_timeout(700)
    check("clicking the map places the centre", "Centre at" in pg.inner_text("body"), pg.inner_text("form.zone-form")[-200:])
    pg.screenshot(path=SHOTS + "06-add-zone.png")
    pg.click("form.zone-form button[type='submit']"); pg.wait_for_timeout(1200)
    check("the new zone is saved and volunteers are told", "is now on every map" in pg.inner_text("body"), pg.inner_text("body")[:300])
    check("the new zone is in the list", pg.locator(".zone-row", has_text="Rajkot Aji river overflow").count() == 1)
    vol = login("volunteer1")
    inbox = api("GET", "/auth/inbox", token=vol)
    check("a volunteer gets the alert in the notification bar", any(i["kind"] == "ALERT" and "Rajkot Aji river overflow" in i["body"] for i in inbox["items"]), inbox["items"][:2])
    pg.locator(".zone-row", has_text="Rajkot Aji river overflow").locator("button:has-text('All clear')").click(); pg.wait_for_timeout(300)
    pg.locator(".zone-row", has_text="Rajkot Aji river overflow").locator("button:has-text('Yes, close it')").click(); pg.wait_for_timeout(1200)
    check("closing a zone takes it off the list", pg.locator(".zone-row", has_text="Rajkot Aji river overflow").count() == 0 and "is closed" in pg.inner_text("body"))
    pg.screenshot(path=SHOTS + "07-zones-screen.png")
    pg.context.close()
    b.close()

check("no errors in the browser console", not errs, errs[:6])
print(f"\n{len(ok)} passed, {len(bad)} failed")
sys.exit(1 if bad else 0)
