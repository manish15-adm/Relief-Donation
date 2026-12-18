#!/usr/bin/env python3
"""Clicks through the running site in a real browser, the way people will use it, and saves a picture of each screen.

Usage: python3 ci/ui_test.py http://localhost:8080 [folder for pictures]
Needs: pip install playwright (Google Chrome must be installed; set CHROME to its path if it is elsewhere).
The demo data is reset first, so do not run this against a system that holds real work.
"""
import base64, json, os, struct, sys, tempfile, traceback, urllib.request, zlib
from playwright.sync_api import sync_playwright

TARGET = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
SHOTS = (sys.argv[2] if len(sys.argv) > 2 else "ui-shots").rstrip("/") + "/"
SERVER = TARGET.startswith("http")
URL = TARGET.rstrip("/") if SERVER else "file://" + TARGET
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
os.makedirs(SHOTS, exist_ok=True)
TMP = tempfile.mkdtemp()


def png(w, h, blank=False):
    rows = b""
    for y in range(h):
        rows += b"\x00" + b"".join(bytes([20, 20, 20]) if blank else bytes([(x * 255) // w, 255 - (x * 255) // w, (y * 255) // h]) for x in range(w))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


GOOD, BLANK, NOTES = TMP + "/good.png", TMP + "/blank.png", TMP + "/notes.txt"
open(GOOD, "wb").write(png(400, 300)); open(BLANK, "wb").write(png(400, 300, True)); open(NOTES, "w").write("not a photo")

ok, bad, errs = [], [], []


def check(name, cond, detail=""):
    (ok if cond else bad).append(name + ((" :: " + str(detail)[:300]) if detail and not cond else ""))
    print(("  ok   " if cond else "  FAIL ") + name + ((" :: " + str(detail)[:300]) if detail and not cond else ""), flush=True)


def api(method, path, body=None, token=None):
    req = urllib.request.Request(URL + "/api" + path, data=None if body is None else json.dumps(body).encode(), method=method)
    req.add_header("Content-Type", "application/json")
    if token: req.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(req, timeout=60) as res:
        t = res.read().decode(); return json.loads(t) if t else None


if SERVER:
    info = api("GET", "/auth/demo-info")
    if not info["showPassword"]:
        print("Demo mode is off on this system: the walk-through needs the demo users."); sys.exit(2)
    admin = api("POST", "/auth/login", {"username": "admin", "password": info["password"]})["token"]
    api("POST", "/admin/reset-demo", token=admin)

with sync_playwright() as p:
  try:
    b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1366, "height": 900})
    def fake_tiles(page):
        """FAKE_TILES=1: map pictures are answered here, so the test does not need the internet."""
        if not os.environ.get("FAKE_TILES"): return
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from fake_tiles import tile
        def answer(route):
            parts = route.request.url.split("?")[0].replace(".png", "").split("/")
            try: x, y = int(parts[-2]), int(parts[-1])
            except ValueError: x = y = 0
            route.fulfill(status=200, content_type="image/png", body=tile(x, y))
        page.route("**/tile.openstreetmap.org/**", answer)
    fake_tiles(pg)
    pg.on("pageerror", lambda e: errs.append("page error: " + str(e)))
    # Refused actions (wrong password, bad photo) show up as "Failed to load resource" and are expected; real problems are
    # script errors, blocked content (security policy) and server errors (5xx).
    pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" and ("Content Security Policy" in m.text or not m.text.startswith("Failed to load resource")) else None)
    pg.on("response", lambda r: errs.append(f"server error {r.status} on {r.url}") if r.status >= 500 and "/api/" in r.url else None)
    w = lambda ms=400: pg.wait_for_timeout(ms)
    text = lambda: pg.inner_text("body")
    shot = lambda name, full=False: pg.screenshot(path=SHOTS + name + ".png", full_page=full)

    def see(words, timeout=9000):
        """Waits until the words are on the page."""
        try:
            pg.wait_for_function("w => document.body.innerText.includes(w)", arg=words, timeout=timeout); return True
        except Exception:
            return False

    def go(route):
        if SERVER:
            pg.evaluate("r => { history.pushState(null, '', '/' + r); window.dispatchEvent(new PopStateEvent('popstate')); }", "" if route == "home" else route)
        else:
            pg.evaluate("r => { location.hash = r }", route)
        w(450)

    pg.goto(URL); w(1200)
    check("home page opens", see("Relief camps say what they need"), text()[:200])
    shot("01-home")
    for route, word in (("how-it-works", "If you want to give"), ("results", "Where it stops working"), ("help", "Which items can I give"), ("accessibility", "What you can change"), ("privacy", "Who sees it")):
        go(route); check("page " + route, see(word, 4000))
    go("results"); shot("02-results", True)
    if SERVER:
        pg.goto(URL + "/how-it-works"); check("a page address opens directly (bookmark, refresh)", see("If you want to give", 5000))
    go("home")
    pg.click("button[lang='gu']"); check("Gujarati home page", see("રાહત કેમ્પ", 4000)); shot("03-home-gu")
    pg.click("button[lang='hi']"); check("Hindi home page", see("राहत शिविर", 4000))
    pg.click("button[lang='en']"); w(300)

    def as_role(role):
        if pg.locator("#me").count(): sign_out()
        go("sign-in"); pg.wait_for_selector(f"[data-role='{role}']", timeout=8000); pg.click(f"[data-role='{role}']"); pg.wait_for_selector("#me", timeout=8000); w(700)

    def sign_out():
        pg.click("#me"); w(200); pg.click("#sign-out"); w(600)

    # ---- a volunteer registers and waits for approval
    go("register")
    pg.fill("#reg-name", "Kavita Joshi"); pg.fill("#reg-org", "Asha Foundation (synthetic)"); pg.fill("#reg-phone", "98765 43211")
    pg.wait_for_selector("#reg-state option[value='Gujarat']", state="attached", timeout=10000)
    check("registration lists every state and union territory", pg.locator("#reg-state option").count() == 37, pg.locator("#reg-state option").count())
    pg.select_option("#reg-state", "Gujarat"); pg.select_option("#reg-place", "Surat")
    check("the form offers volunteer, transport partner and coordinator", pg.locator("#reg-role option").count() == 3)
    pg.fill("#reg-user", "kavita"); pg.fill("#reg-pass", "camp-work-2026"); pg.click("#reg-go")
    check("registration is sent for approval", see("An administrator will check"), text()[-300:])
    go("sign-in")
    check("default sign-in shows only donor form", pg.locator("#donor-phone").count() == 1 and pg.locator("#login-user").count() == 0)
    pg.get_by_role("link", name="Volunteer login", exact=True).click()
    pg.wait_for_selector("#login-user")
    check("volunteer uses separate login", pg.locator("#donor-phone").count() == 0)
    pg.fill("#login-user", "kavita"); pg.fill("#login-pass", "camp-work-2026"); pg.click("section[aria-labelledby='staff-h'] button.primary")
    check("cannot sign in before approval", see("waiting for the administrator"), text()[-300:])
    shot("04-signin", True)

    as_role("admin")
    check("administrator sees a registration waiting", pg.locator(".rail-nav a:has-text('Users') .count").count() == 1)
    pg.click(".rail-nav a:has-text('Users')"); pg.wait_for_selector("[data-approve-user='kavita']", timeout=8000); shot("05-users")
    pg.click("[data-approve-user='kavita']")
    check("registration approved", see("approved and can sign in"), text()[-300:])
    sign_out()

    # ---- the volunteer posts needs with proof
    go("volunteer-login")
    pg.fill("#login-user", "kavita"); pg.fill("#login-pass", "camp-work-2026"); pg.click("section[aria-labelledby='staff-h'] button.primary")
    check("volunteer lands on 'post a need'", see("What does your camp need"), text()[:300])
    pg.wait_for_selector("[data-camp='1']", timeout=8000)

    def post(camp, cat, item, qty, proof="sample"):
        pg.click(f"[data-camp='{camp}']"); pg.click(f".cat:has-text('{cat}')"); pg.click(f"[data-item='{item}']"); pg.fill("#need-qty", qty)
        if proof == "sample": pg.click("#sample-proof")
        elif proof: pg.set_input_files("#need-proof", proof)
        w(350)

    post(1, "Baby care", "BABY_FOOD", "100", proof=None)
    check("cannot post without a proof photo", pg.is_disabled("#post-need"))
    pg.set_input_files("#need-proof", NOTES)
    check("a text file is refused as proof", see("not a photo", 4000))
    pg.set_input_files("#need-proof", BLANK); w(400); pg.click("#post-need")
    check("a blank proof photo is sent back", see("blank or completely dark"), text()[-300:])
    pg.click("#sample-proof"); w(300); shot("06-post-need", True)
    pg.click("#post-need")
    check("need is posted and waits for verification", see("sent for verification"), text()[-300:])
    for camp, cat, item, qty in ((1, "Shelter", "BLANKETS", "200"), (2, "Shelter", "BLANKETS", "150"), (3, "Shelter", "BLANKETS", "150"), (2, "Hygiene", "SANITARY_PADS", "80")):
        w(500); post(camp, cat, item, qty); pg.click("#post-need"); w(900)
    sign_out()

    # ---- the coordinator: urgent pop-up, proof, verification
    as_role("coordinator1"); go("board")
    check("urgent pop-up appears for the coordinator", pg.locator(".urgent-pop").count() == 1 or (w(6500) or pg.locator(".urgent-pop").count() == 1), text()[:200])
    shot("07-urgent-popup")
    pg.click("#urgent-go"); pg.wait_for_selector(".review", timeout=8000); w(500)
    check("five needs wait for verification", pg.locator(".review").count() == 5, pg.locator(".review").count())
    first = pg.locator(".review").first
    first.locator("button:has-text('Review')").click(); w(400)
    first.locator("[data-proof]").click()
    try: pg.wait_for_selector(".proof-img", timeout=8000)
    except Exception: pass
    check("the proof photo opens", pg.locator(".proof-img").count() == 1)
    shot("08-proof"); pg.click(".modal .icon-btn"); w(200); shot("09-verify", True)
    first.locator("button:has-text('Close')").click(); w(200)
    for _ in range(5):
        r = pg.locator(".review").first
        r.locator("button:has-text('Review')").click(); w(250)
        r.locator("[data-method='PHONE_CALL']").click()
        for c in r.locator(".check input").all(): c.check()
        r.locator("button:has-text('Verify and publish')").click(); w(2000)
    check("all needs verified", see("All caught up"), text()[-300:])
    sign_out()

    # ---- a donor signs in with a mobile number
    go("home")
    pg.get_by_role("button", name="Create account", exact=True).click(); pg.fill("#donor-phone", "98765 43210"); pg.fill("#donor-name", "Nisha Trivedi"); pg.fill("#donor-password", "TestDonor1988!"); pg.fill("#donor-confirm", "TestDonor1988!"); pg.click("#donor-go")
    check("new donor is asked for contact details", see("Your contact details"), text()[:300])
    shot("10-details-prompt")
    pg.wait_for_selector("#pf-state option[value='Gujarat']", state="attached", timeout=10000)
    pg.select_option("#pf-state", "Gujarat"); pg.select_option("#pf-place", "Vadodara"); pg.fill("#pf-address", "14 Sample Flats, Alkapuri"); pg.click("#pf-save")
    check("donor account is ready", see("Your account is ready"), text()[:400])
    pg.fill("#offer-text", "old clothes and some biscuits"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000)
    check("biscuits are matched to a camp", see("Biscuits: 10 packs") and "Matched" in text(), text()[-600:])
    t = text()
    check("old clothes are redirected, blankets suggested first", "Camps cannot use this" in t and "What is needed instead: Blankets" in t, t[-600:])
    check("the donor is offered what to give instead", pg.locator(".suggest .give").count() >= 2, pg.locator(".suggest .give").count())
    shot("11-offer-result", True)
    pg.locator(".suggest .give").first.click(); w(400); pg.fill("#give-qty", "20"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000)
    check("donor gives blankets instead", see("Blankets: 20 pieces"), text()[-400:])
    pg.click("[data-mode='PHOTO']"); w(200)
    pg.set_input_files("#offer-photo", BLANK); pg.fill("#offer-text", "10 soap"); pg.click("#offer-go")
    check("a blank offer photo is sent back", see("blank or completely dark"), text()[-300:])
    pg.set_input_files("#offer-photo", GOOD); pg.click("#offer-go")
    check("the photo is read and shown first, nothing is sent yet", see("Please check before it is sent", 15000) and pg.locator("[data-basket='SOAP']").count() == 1, text()[-400:])
    check("the read quantity can be corrected", pg.input_value("[data-basket-qty='SOAP']") == "10")
    pg.fill("[data-basket-qty='SOAP']", "12"); shot("11b-photo-review", True)
    pg.click("#offer-back"); w(300)
    check("the donor can decline: nothing is sent", pg.locator("#photo-review").count() == 0 and "Soap: 12 pieces" not in text())
    pg.click("#offer-go"); pg.wait_for_selector("[data-basket-qty='SOAP']", timeout=15000); pg.fill("[data-basket-qty='SOAP']", "12"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000)
    check("after OK the corrected quantity is sent", see("Soap: 12 pieces", 15000), text()[-400:])
    pg.click("[data-mode='TEXT']"); pg.fill("#offer-text", "40 warm clothes"); pg.click("[data-delivery='PICKUP']"); w(200)
    pg.fill("#pickup-address", "14 Sample Flats, Alkapuri, Vadodara"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000)
    check("a near match waits for approval", see("Waiting for approval") and "asked for Sweaters" in text(), text()[-500:])
    shot("12-near-match", True)
    pg.fill("#offer-text", "30 kg rice"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000)
    check("pickup is requested", see("Pickup requested"), text()[-400:])
    pg.fill("#offer-text", "20 sanitary pads"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000)
    check("the transport partner is named", see("Gujarat Relief Logistics"), text()[-400:])
    w(600); pg.click("#bell"); w(400)
    check("the donor has messages", "please bring" in text() or "pickup requested" in text().lower(), text()[:500])
    shot("13-bell"); pg.keyboard.press("Escape"); w(200)
    sign_out()

    # ---- the coordinator approves the near match
    as_role("coordinator1")
    check("near match is counted in the menu", pg.locator(".rail-nav a:has-text('Verify') .count").count() == 1)
    pg.click(".rail-nav a:has-text('Verify')"); w(500)
    pg.click("[data-tab='near']"); pg.wait_for_selector("[data-approve]", timeout=8000); shot("14-near-approve")
    pg.locator("[data-approve]").first.click()
    check("near match approved", see("Approved"), text()[-300:])
    sign_out()

    # ---- the transport partner
    as_role("transport1")
    try: pg.wait_for_selector(".job", timeout=8000)
    except Exception: pass
    check("the transport partner sees its pickups", pg.locator(".job").count() >= 1, text()[:300])
    shot("15-pickups", True)
    pg.locator("[data-accept]").first.click(); w(800)
    pg.locator("[data-picked]").first.click()
    check("picked up, next step shown", see("Hand over at the camp"), text()[-300:])
    sign_out()

    # ---- a corporate donor
    as_role("corporate1")
    pg.fill("#offer-text", "500 blankets"); pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000); see("Blankets: 500", 12000); w(600)
    check("500 blankets are split over three camps", pg.locator(".pass.fresh .ticket").count() == 3, pg.locator(".pass.fresh .ticket").count())
    shot("16-bulk-offer", True)
    sign_out()

    # ---- deliveries, board, system
    as_role("coordinator1")
    pg.click(".rail-nav a:has-text('Deliveries')"); pg.wait_for_selector(".deliv", timeout=8000); w(500)
    n0 = pg.locator(".deliv").count(); shot("17-deliveries", True)
    pg.locator("[data-received]").first.click(); w(1500)
    pg.locator("[data-missed]").first.click(); w(250); pg.locator("[data-missed]").first.click(); w(1200)
    check("received and 'did not arrive' both work", pg.locator(".deliv").count() == n0 - 2, f"{n0} -> {pg.locator('.deliv').count()}")
    pg.click(".rail-nav a:has-text('Live board')"); w(2600); shot("18-board", True)
    check("the board shows districts", see("Units still missing", 5000))
    if SERVER:
        check("the map is drawn", pg.locator(".leaflet-container, .gm-style, .sketch-map, .sketch, .mapwrap").count() >= 1, pg.locator(".map, [class*=map]").count())
    pg.click(".rail-nav a:has-text('System')"); w(500); pg.click("[data-tab='sim']")
    try: pg.wait_for_selector("#sim-reduction", timeout=30000)
    except Exception: pass
    check("the simulation shows 60% or more fewer unusable donations", see("fewer donated items", 20000) and float(pg.inner_text("#sim-reduction").replace("%", "").strip() or 0) >= 60, text()[:400])
    shot("19-simulation", True)
    pg.click("[data-tab='ai']"); w(300); pg.click("#ai-evaluate")
    try: pg.wait_for_selector("#ai-accuracy", timeout=30000)
    except Exception: pass
    check("classification accuracy is 90% or more", float(pg.inner_text("#ai-accuracy").replace("%", "").strip() or 0) >= 90, text()[:400])
    shot("20-ai", True)
    sign_out()

    # ---- the donor again: wrong year, cancel, account, colour sets
    go("home")
    pg.fill("#donor-phone", "9876543210"); pg.fill("#donor-password", "WrongDonor1990!"); pg.click("#donor-go")
    check("a wrong password is refused", see("incorrect"), text()[:300])
    pg.fill("#donor-password", "TestDonor1988!"); pg.click("#donor-go"); pg.wait_for_selector("#me", timeout=8000); w(500)
    pg.click(".rail-nav a:has-text('My donations')"); pg.wait_for_selector("[data-cancel]", timeout=8000); w(400)
    shot("21-my-donations", True)
    check("thank-you after delivery", "Thank you!" in text() or "received" in text(), text()[:400])
    c0 = pg.locator("[data-cancel]").count()
    pg.locator("[data-cancel]").first.click(); w(250); pg.locator("[data-cancel]").first.click(); w(1200)
    check("the donor cancels one delivery", pg.locator("[data-cancel]").count() == c0 - 1, f"{c0} -> {pg.locator('[data-cancel]').count()}")
    pg.click("#me"); w(200); pg.click(".pop a:has-text('My account')"); w(600); shot("22-account", True)
    for th in ("forest", "night", "contrast"):
        pg.click(f"[data-theme-pick='{th}']"); w(300); pg.click(".rail-nav a:has-text('Live board')"); w(1200)
        shot(f"23-theme-{th}")
        pg.click("#me"); w(200); pg.click(".pop a:has-text('My account')"); w(400)
    pg.click("[data-theme-pick='tarp']"); w(200)
    sign_out()

    # ---- the administrator
    as_role("admin")
    pg.click(".rail-nav a:has-text('System')"); w(500); pg.click("[data-tab='settings']"); w(500); shot("24-settings", True)
    pg.click("[data-tab='messages']"); w(700); check("sent messages are listed", pg.locator("tbody tr").count() > 5, pg.locator("tbody tr").count())
    pg.click("[data-tab='audit']"); check("the audit trail shortens mobile numbers", see("donor-xxxxxx3210", 5000), text()[:300])
    shot("25-audit", True)

    # ---- on a phone
    # ---- version 0.7: several items at once, pickup day and time, standby stock, new locations, pictures
    as_role("donor1"); go("donate"); pg.wait_for_selector("[data-mode='LIST']", timeout=8000); pg.click("[data-mode='LIST']"); w(300)
    pg.click(".cat:has-text('Light and power')"); pg.click("[data-pick='CANDLES']"); pg.click("[data-pick='POWER_BANK']")
    pg.click(".cat:has-text('Ready to eat')"); pg.click("[data-pick='BREAD']"); w(300)
    check("three items from two groups are in the offer", pg.locator("[data-basket]").count() == 3, pg.locator("[data-basket]").count())
    check("the form says how many people the items can reach", pg.locator("#reach").count() == 1)
    pg.fill("[data-basket-qty='CANDLES']", "40"); pg.click("[data-delivery='PICKUP']"); w(300)
    days = pg.locator("#pickup-day option").count() if pg.locator("#pickup-day").count() else 0
    if days >= 2: pg.select_option("#pickup-day", index=1); w(200)
    check("a pickup day and a time window can be chosen", days >= 2 and pg.locator("#pickup-window option").count() >= 2, days)
    if days >= 2: pg.select_option("#pickup-window", index=1)
    pg.fill("#pickup-address", "14 Shanti Society, Paldi, Ahmedabad"); pg.fill("#pickup-phone", "98765 43210"); w(200)
    pg.click("#offer-go"); pg.click("#confirm-donation", timeout=25000); check("items no camp needs now go on the standby list", see("standby", 15000), text()[:400]); shot("28-standby-kept", True)
    as_role("volunteer1"); go("post-need"); pg.wait_for_selector("[data-camp='2']", timeout=8000)
    pg.click("[data-camp='2']"); pg.click(".cat:has-text('Light and power')"); pg.click("[data-item='CANDLES']"); pg.click("[data-item='POWER_BANK']")
    pg.fill("[data-qty='CANDLES']", "30"); pg.fill("[data-qty='POWER_BANK']", "5"); pg.click("#sample-proof"); w(500); shot("29-need-several", True)
    check("several items are posted in one go", "Post 2 needs" in pg.inner_text("#post-need"), pg.inner_text("#post-need"))
    pg.click("#post-need"); w(1500)
    as_role("coordinator1"); go("verify"); pg.wait_for_selector("[data-need]", timeout=8000); w(400)
    for _ in range(pg.locator(".review").count()):
        r = pg.locator(".review").first
        r.locator("button:has-text('Review')").click(); w(250)
        r.locator("[data-method='PHONE_CALL']").click()
        for c in r.locator(".check input").all(): c.check()
        r.locator("button:has-text('Verify and publish')").click(); w(2000)
    as_role("donor1"); go("my-donations"); w(1500); shot("30-standby-asked", True)
    check("the donor is asked when a camp needs the standby items", pg.locator("[data-standby-yes]").count() >= 1, text()[:400])
    if pg.locator("[data-standby-yes]").count():
        pg.locator("[data-standby-yes]").first.click(); w(500)
        if pg.locator("[data-standby-confirm]").count():
            if pg.locator("[data-delivery='SELF']").count(): pg.locator("[data-delivery='SELF']").last.click(); w(200)
            pg.locator("[data-standby-confirm]").first.click()
        check("saying yes fulfils the need from standby stock", see("Given later", 15000) or see("your standby list", 3000), text()[:500]); shot("31-standby-given", True)

    pg.set_viewport_size({"width": 390, "height": 800}); go("donate"); w(900); pg.click("[data-mode='PHOTO']"); w(400); shot("32-phone-donate")
    check("a photo can be taken or chosen from the gallery", pg.locator("#offer-photo").count() == 1 and pg.locator("#offer-photo-camera").count() == 1
          and pg.get_attribute("#offer-photo", "capture") is None and pg.get_attribute("#offer-photo-camera", "capture") == "environment")
    check("the menu sits at the bottom of a phone screen", pg.evaluate("getComputedStyle(document.querySelector('.rail-nav')).position") == "fixed")
    check("no sideways scrolling on a phone (donate)", pg.evaluate("document.documentElement.scrollWidth") <= 392, pg.evaluate("document.documentElement.scrollWidth"))
    pg.set_viewport_size({"width": 1366, "height": 900}); as_role("coordinator1")

    pg.set_viewport_size({"width": 390, "height": 800}); go("board"); w(1500); shot("26-phone-board")
    check("no sideways scrolling on a phone (board)", pg.evaluate("document.documentElement.scrollWidth") <= 392, pg.evaluate("document.documentElement.scrollWidth"))
    sign_out(); go("home"); w(500); shot("27-phone-home", True)
    check("no sideways scrolling on a phone (home)", pg.evaluate("document.documentElement.scrollWidth") <= 392, pg.evaluate("document.documentElement.scrollWidth"))
    check("the home page shows the moving pictures", pg.locator(".slides .slide").count() >= 6, pg.locator(".slides .slide").count())
    # ---- live location: with permission the device's position is used, and the nearest town is named
    if SERVER and (URL.startswith("https://") or "://localhost" in URL or "://127.0.0.1" in URL):
        ctx = b.new_context(viewport={"width": 1366, "height": 900}, geolocation={"latitude": 26.9124, "longitude": 75.7873}, permissions=["geolocation"])
        token = api("POST", "/auth/login", {"username": "donor1", "password": info["password"]})["token"]
        ctx.add_init_script("localStorage.setItem('uc61.token', %s)" % json.dumps(token))
        lp = ctx.new_page(); lp.on("pageerror", lambda e: errs.append("page error: " + str(e))); fake_tiles(lp)
        lp.goto(URL + "/donate")
        try: lp.wait_for_selector(".where-box[data-live='yes']", timeout=15000)
        except Exception: pass
        where = lp.inner_text(".where-box") if lp.locator(".where-box").count() else ""
        check("the live position is used without choosing a place (Jaipur)", "Jaipur" in where, where[:200])
        lp.screenshot(path=SHOTS + "33-live-location.png"); ctx.close()
    b.close()
  except Exception:
    traceback.print_exc(limit=2)
    bad.append("the walk-through stopped early (see the error above)")
    try: pg.screenshot(path=SHOTS + "zz-stopped-here.png")
    except Exception: pass

if SERVER:
    try: api("POST", "/admin/reset-demo", token=admin)
    except Exception: pass
check("no errors in the browser console", not errs, errs[:6])
print(f"\nPASSED {len(ok)}   FAILED {len(bad)}")
for x in bad: print("  - " + x)
sys.exit(1 if bad else 0)
