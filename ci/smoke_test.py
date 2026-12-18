#!/usr/bin/env python3
"""End-to-end test of the running system through its public address, as a browser would use it.

Usage: python3 ci/smoke_test.py [http://localhost:8080]
It needs only Python 3 (no extra packages). It ends with a test of many donors offering at the same moment.
"""
import base64, json, struct, sys, threading, time, urllib.error, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080").rstrip("/")
RUN = str(int(time.time()))[-6:]          # makes mobile numbers and usernames unique for each run
passed, failed = [], []


def call(method, path, body=None, token=None, raw=False):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            text = res.read().decode()
            return res.status, (text if raw else (json.loads(text) if text else None)), dict(res.headers)
    except urllib.error.HTTPError as e:
        text = e.read().decode()
        try:
            return e.code, json.loads(text), dict(e.headers)
        except ValueError:
            return e.code, {"error": text[:200]}, dict(e.headers)


def api(method, path, body=None, token=None, expect=200):
    status, data, _ = call(method, "/api" + path, body, token)
    if status != expect:
        raise AssertionError(f"{method} {path}: expected {expect}, got {status}: {str(data)[:300]}")
    return data


def step(name):
    def wrap(fn):
        try:
            fn()
            passed.append(name)
            print("  ok   " + name, flush=True)
        except Exception as e:  # noqa: BLE001 - every failure is reported
            failed.append(name)
            print(f"  FAIL {name} :: {type(e).__name__}: {str(e)[:400]}", flush=True)
        return fn
    return wrap


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def png(seed=0, blank=False, w=400, h=300):
    rows = b""
    for y in range(h):
        rows += b"\x00" + b"".join(
            bytes([20, 21, 22]) if blank else bytes([((x + seed) * 255 // w) & 255, 255 - (x * 255 // w), (y * 255) // h])
            for x in range(w))
    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    out = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return base64.b64encode(out).decode()


T, U, N = {}, {}, {}      # tokens, users, need ids
PASSWORD = ""
OFFER = {"channel": "TEXT", "lat": 23.012, "lon": 72.562, "areaName": "Ahmedabad - Paldi", "corporate": False}


def offer(who, text, **more):
    return api("POST", "/offers", {**OFFER, "text": text, **more}, T[who])


def verify_body(**more):
    return {"approve": True, "method": "PHONE_CALL", "note": "called", "contactedCamp": True, "stockChecked": True,
            "quantityConfirmed": True, "proofChecked": True, **more}


print(f"Testing {BASE}")
print("The site and sign-in")


@step("the site, its pages and the security headers are served")
def _():
    status, html, headers = call("GET", "/", raw=True)
    check(status == 200 and '<div id="root">' in html, "home page")
    low = {k.lower(): v for k, v in headers.items()}
    for h in ("content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy"):
        check(h in low, "missing header " + h)
    for page in ("/donate", "/how-it-works", "/sign-in"):
        check(call("GET", page, raw=True)[0] == 200, "page " + page)
    check(api("GET", "/health")["database"] == "UP", "health")


@step("nothing is readable without signing in")
def _():
    for path in ("/board", "/needs/open?lat=23&lon=72", "/camps", "/items", "/audit", "/admin/users", "/auth/me", "/config"):
        check(call("GET", "/api" + path)[0] == 401, path + " must need a sign-in")
    check(call("GET", "/api/board", token="not-a-real-token")[0] == 401, "made-up token")


@step("the six starting users sign in; a wrong password is refused")
def _():
    global PASSWORD
    info = api("GET", "/auth/demo-info")
    PASSWORD = info["password"]
    check(PASSWORD and len(info["users"]) == 6, "demo mode must be on for this test")
    for u in info["users"]:
        r = api("POST", "/auth/login", {"username": u, "password": PASSWORD})
        T[u], U[u] = r["token"], r["user"]
        check(r["user"]["profileComplete"], u + " has contact details")
    api("POST", "/auth/login", {"username": "donor1", "password": "wrong-password"}, expect=401)
    api("POST", "/admin/reset-demo", token=T["admin"])


@step("a donor registers once, logs in with the same phone, and incorrect password is refused")
def _():
    phone = "98" + RUN + "01"
    first = api("POST", "/auth/donor", {"phone": phone, "name": "Nisha Trivedi", "mode": "register", "password": "TestDonor1988!"})
    check(first["created"] is True and first["user"]["profileComplete"] is False, "created")
    again = api("POST", "/auth/donor", {"phone": "+91 " + phone, "password": "TestDonor1988!"})
    check(again["created"] is False and again["user"]["id"] == first["user"]["id"], "reused same donor account")
    api("POST", "/auth/donor", {"phone": "+91 " + phone, "name": "Duplicate", "password": "TestDonor1988!", "mode": "register"}, expect=409)
    api("POST", "/auth/donor", {"phone": phone, "password": "WrongPassword1990!"}, expect=401)
    api("POST", "/auth/donor", {"phone": "12345", "name": "x", "password": "TestDonor1988!"}, expect=400)
    T["nisha"] = again["token"]
    me = api("PUT", "/auth/profile", {"displayName": "Nisha Trivedi", "phone": phone, "areaName": "Vadodara - Alkapuri",
                                      "address": "14 Sample Flats", "lat": 22.31, "lon": 73.17}, T["nisha"])
    check(me["profileComplete"] and me["phone"] == phone, "contact details saved")
    U["nisha"] = me
    box = api("GET", "/auth/inbox", token=T["nisha"])
    check(box["unread"] == 1 and "password" in box["items"][0]["body"], "welcome message with the sign-in details")


@step("a volunteer registers, waits for approval, is approved by the admin and signs in")
def _():
    name = "kavita" + RUN
    body = {"displayName": "Kavita Joshi", "username": name, "password": "camp-work-2026", "phone": "98" + RUN + "02",
            "organisation": "Asha Foundation (synthetic)", "areaName": "Surat - Athwa", "lat": 21.18, "lon": 72.81}
    api("POST", "/auth/register", body)
    api("POST", "/auth/register", body, expect=409)
    api("POST", "/auth/login", {"username": name, "password": "camp-work-2026"}, expect=403)
    users = api("GET", "/admin/users", token=T["admin"])
    row = next(u for u in users if u["username"] == name)
    check(row["approval"] == "PENDING" and api("GET", "/auth/inbox", token=T["admin"])["work"]["registrations"] == 1, "waiting for approval")
    api("GET", "/admin/users", token=T["coordinator1"], expect=403)
    api("POST", f"/admin/users/{row['id']}/approval", {"on": True}, T["admin"])
    r = api("POST", "/auth/login", {"username": name, "password": "camp-work-2026"})
    T["kavita"], U["kavita"] = r["token"], r["user"]


print("Needs and verification")


@step("a need without proof, with a blank photo or with a file that is not a photo is sent back")
def _():
    body = {"campId": None, "itemCode": "BABY_FOOD", "quantity": 100, "priority": "HIGH", "peopleAffected": 80, "stockOnHand": 0}
    camps = api("GET", "/camps", token=T["kavita"])
    for c in camps:
        N["camp" + c["name"][5]] = c["id"]
    body["campId"] = N["campA"]
    check("proof" in api("POST", "/needs", body, T["kavita"], expect=400)["error"], "no proof")
    check("blank" in api("POST", "/needs", {**body, "proofBase64": png(blank=True)}, T["kavita"], expect=400)["error"], "blank proof")
    notphoto = base64.b64encode(b"this is a text file").decode()
    check("not a photo" in api("POST", "/needs", {**body, "proofBase64": notphoto}, T["kavita"], expect=400)["error"], "text file")
    api("POST", "/needs", {**body, "proofBase64": png()}, T["donor1"], expect=403)


@step("needs with proof are posted; urgent ones reach the coordinator's pop-up list")
def _():
    rows = [("campA", "BABY_FOOD", 100, "HIGH"), ("campA", "BLANKETS", 200, "HIGH"), ("campB", "BLANKETS", 150, "HIGH"),
            ("campC", "BLANKETS", 150, "MEDIUM"), ("campB", "SANITARY_PADS", 80, "MEDIUM")]
    for i, (camp, item, qty, prio) in enumerate(rows):
        n = api("POST", "/needs", {"campId": N[camp], "itemCode": item, "quantity": qty, "priority": prio, "note": "ci",
                                   "peopleAffected": 80, "stockOnHand": 0, "proofBase64": png(seed=10 * (i + 1))}, T["kavita"])
        check(n["hasProof"] and n["status"] == "PENDING", "posted")
        N[item + "@" + camp] = n["id"]
    box = api("GET", "/auth/inbox", token=T["coordinator1"])
    check(len(box["urgent"]) == 3 and box["work"]["reviews"] == 5, f"urgent list: {box['urgent']}")
    check(len(api("GET", "/needs/mine", token=T["kavita"])) == 5, "the volunteer's own requests")


@step("the coordinator reviews: urgent first, automatic checks, proof photo, checklist enforced")
def _():
    reviews = api("GET", "/needs/reviews", token=T["coordinator1"])
    check(len(reviews) == 5 and reviews[0]["need"]["priority"] == "HIGH" and reviews[-1]["need"]["priority"] == "MEDIUM", "urgent first")
    first = reviews[0]["need"]["id"]
    proof = api("GET", f"/needs/{first}/proof", token=T["coordinator1"])
    check(proof["mime"] == "image/png" and len(proof["dataBase64"]) > 500, "proof photo")
    api("GET", f"/needs/{first}/proof", token=T["volunteer1"], expect=403)
    api("GET", "/needs/reviews", token=T["kavita"], expect=403)
    api("POST", f"/needs/{first}/verify", verify_body(proofChecked=False), T["coordinator1"], expect=400)
    api("POST", f"/needs/{first}/verify", verify_body(method=""), T["coordinator1"], expect=400)
    api("POST", f"/needs/{first}/verify", verify_body(), T["kavita"], expect=403)
    for r in reviews:
        v = api("POST", f"/needs/{r['need']['id']}/verify", verify_body(), T["coordinator1"])
        check(v["status"] == "VERIFIED", "verified")
    board = api("GET", "/board", token=T["donor1"])
    check(board["total"] == 11 and len(board["districts"]) == 5, f"board has {board['total']} needs")
    check(api("GET", "/auth/inbox", token=T["coordinator1"])["urgent"] == [], "nothing urgent left")


print("Offers, matching, near matches, pickup")


@step("'old clothes and some biscuits' by voice: biscuits matched, clothes redirected to blankets")
def _():
    o = offer("donor1", "old clothes and some biscuits", channel="VOICE")
    lines = {l["itemCode"]: l for l in o["lines"]}
    check(lines["BISCUITS"]["status"] == "MATCHED" and lines["BISCUITS"]["allocations"][0]["slotStart"], "biscuits get a camp and a time")
    check(lines["OLD_CLOTHES"]["status"] == "REDIRECTED", "old clothes are not accepted")
    check("What is needed instead: Blankets" in o["redirectMessage"] and o["suggestions"][0]["itemCode"] == "BLANKETS", o["redirectMessage"])


@step("offers in Hindi and Gujarati are understood")
def _():
    hi = offer("donor1", "मेरे पास 5 किलो चावल हैं")
    gu = offer("donor1", "મારી પાસે 3 પ્રાથમિક સારવાર કિટ છે")   # "I have 3 first aid kits"
    check(hi["language"] == "hi" and hi["lines"][0]["itemCode"] == "RICE" and hi["lines"][0]["quantity"] == 5, f"Hindi: {hi['lines']}")
    check(gu["language"] == "gu" and gu["lines"][0]["itemCode"] == "FIRST_AID", f"Gujarati: {gu['lines']}")


@step("numbers are read as people write them; money is politely refused; unknown things are not guessed")
def _():
    o = offer("donor1", "2 dozen biscuits")
    check(o["lines"][0]["itemCode"] == "BISCUITS" and o["lines"][0]["quantity"] == 24, f"2 dozen: {o['lines']}")
    kits = offer("donor1", "ration kits for 50 families")
    check(kits["lines"][0]["itemCode"] == "RATION_KIT" and kits["lines"][0]["quantity"] == 50, f"ration kits: {kits['lines']}")
    money = api("POST", "/offers", {**OFFER, "text": "I want to donate 5000 rupees"}, T["donor1"], expect=400)
    check("cannot take money" in money["error"], money["error"])
    other = api("POST", "/offers", {**OFFER, "text": "a grand piano"}, T["donor1"], expect=400)
    check("could not recognise" in other["error"], other["error"])


@step("a corporate offer of 500 blankets is split over three camps and no camp is over-filled")
def _():
    o = offer("corporate1", "500 blankets", corporate=True, lat=23.07, lon=72.65)
    parts = o["lines"][0]["allocations"]
    check(len(parts) == 3 and sum(p["quantity"] for p in parts) == 500, f"split into {len(parts)}")
    board = api("GET", "/board", token=T["donor1"])
    check(all(n["allocated"] <= n["quantity"] for n in board["needs"]), "no need over-filled")
    again = offer("donor1", "50 blankets")
    check(again["lines"][0]["status"] == "NO_NEED", "blankets are full now")


@step("a near match (warm clothes for sweaters) waits for the coordinator and is approved")
def _():
    o = offer("nisha", "40 warm clothes", lat=22.31, lon=73.17, areaName="Vadodara - Alkapuri", deliveryMode="PICKUP",
              pickupAddress="14 Sample Flats, Alkapuri, Vadodara")
    a = o["lines"][0]["allocations"][0]
    check(o["lines"][0]["status"] == "REVIEW" and a["status"] == "PROPOSED" and a["nearMatch"] and a["slotStart"] is None, f"proposal: {a}")
    api("GET", "/offers/proposals", token=T["donor1"], expect=403)
    waiting = api("GET", "/offers/proposals", token=T["coordinator1"])
    check(len(waiting) == 1 and waiting[0]["neededItemName"] == "Sweaters" and waiting[0]["guidance"], "one near match waiting")
    api("POST", f"/offers/proposals/{a['id']}/decide", {"approve": False, "note": ""}, T["coordinator1"], expect=400)
    r = api("POST", f"/offers/proposals/{a['id']}/decide", {"approve": True, "note": "camp confirmed"}, T["coordinator1"])
    check(r["status"] == "SCHEDULED" and r["quantity"] == 40, f"approved: {r}")
    mine = api("GET", "/offers/mine", token=T["nisha"])[0]["lines"][0]
    check(mine["status"] == "MATCHED" and mine["allocations"][0]["slotStart"] and mine["allocations"][0]["pickupStatus"] == "REQUESTED", "slot and pickup after approval")


@step("pickup: the partner for the camp's district accepts and collects; nobody else can")
def _():
    o = offer("donor1", "20 sanitary pads", deliveryMode="PICKUP", pickupAddress="12 Sample Society, Paldi", pickupPhone="98XXX XX201")
    a = o["lines"][0]["allocations"][0]
    check(a["pickupStatus"] == "REQUESTED" and "Gujarat Relief Logistics" in a["partnerName"], f"partner chosen by district: {a['partnerName']}")
    jobs = api("GET", "/pickups", token=T["transport1"])
    job = next((j for j in jobs if j["id"] == a["id"]), None)
    check(job is not None and job["trackingCode"].startswith("RM-") and job["pickupAddress"], "the partner sees its assigned job")
    api("GET", "/pickups", token=T["donor1"], expect=403)
    api("POST", f"/pickups/{a['id']}/action/picked-up", token=T["transport1"], expect=400)
    api("POST", f"/pickups/{a['id']}/action/accept", token=T["transport1"])
    api("POST", f"/pickups/{a['id']}/action/picked-up", token=T["transport1"])
    api("POST", f"/deliveries/{a['id']}/cancel", token=T["donor1"], expect=400)
    N["pads"] = a["id"]
    api("POST", "/offers", {**OFFER, "text": "5 soap", "deliveryMode": "PICKUP", "pickupAddress": "x"}, T["donor1"], expect=400)


@step("photo offers: a blank photo and a file that is not a photo are sent back; a real photo is kept")
def _():
    base = {**OFFER, "channel": "PHOTO"}
    check("blank" in api("POST", "/offers", {**base, "text": "", "imageBase64": png(blank=True)}, T["donor1"], expect=400)["error"], "blank")
    pdf = base64.b64encode(b"%PDF-1.4 not a photo").decode()
    check("not a photo" in api("POST", "/offers", {**base, "text": "", "imageBase64": pdf}, T["donor1"], expect=400)["error"], "not a photo")
    o = api("POST", "/offers", {**base, "text": "30 kg rice", "imageBase64": "data:image/png;base64," + png(seed=7)}, T["donor1"])
    check(o["lines"][0]["itemCode"] == "RICE" and o["method"] in ("rules-from-note", "llm"), f"read by {o['method']}")


print("Deliveries and administration")


@step("deliveries: volunteers see only the last digits of a donor's phone; received and cancelled work")
def _():
    full = api("GET", "/deliveries?status=SCHEDULED", token=T["coordinator1"])
    part = api("GET", "/deliveries?status=SCHEDULED", token=T["kavita"])
    api("GET", "/deliveries", token=T["donor1"], expect=403)
    nisha_full = next(d for d in full if d["donorName"] == "Nisha Trivedi")
    nisha_part = next(d for d in part if d["donorName"] == "Nisha Trivedi")
    check(nisha_full["donorPhone"] == U["nisha"]["phone"] and nisha_part["donorPhone"] == "xxxxxx" + U["nisha"]["phone"][-4:], "phone is shortened for volunteers")
    api("POST", f"/deliveries/{N['pads']}/received", token=T["kavita"])
    inbox = api("GET", "/auth/inbox", token=T["donor1"])
    check(any("has received your 20 packs" in n["body"] for n in inbox["items"]), "thank-you message")
    biscuits = next(d for d in full if d["itemName"] == "Biscuits")
    api("POST", f"/deliveries/{biscuits['id']}/cancel", token=T["nisha"], expect=403)
    api("POST", f"/deliveries/{biscuits['id']}/cancel", token=T["donor1"])
    blankets = next(d for d in full if d["itemName"] == "Blankets")
    api("POST", f"/deliveries/{blankets['id']}/cancel", token=T["coordinator1"])
    board = api("GET", "/board", token=T["donor1"])
    check(all(0 <= n["delivered"] <= n["allocated"] <= n["quantity"] for n in board["needs"]), "counts stay consistent")
    check(len(api("GET", "/deliveries?status=CANCELLED", token=T["coordinator1"])) == 2, "two cancelled")


@step("administration: user list, feature switches, AI settings, accuracy check, simulation, messages, audit trail")
def _():
    api("POST", "/admin/settings", {"features": {"pickup": False}}, T["coordinator1"], expect=403)
    api("POST", "/admin/settings", {"features": {"pickup": False}}, T["admin"])
    api("POST", "/offers", {**OFFER, "text": "5 soap", "deliveryMode": "PICKUP", "pickupAddress": "12 Sample Society"}, T["donor1"], expect=400)
    s = api("POST", "/admin/settings", {"features": {"pickup": True}}, T["admin"])
    check(s["features"]["pickup"] is True and api("GET", "/config", token=T["donor1"])["features"]["pickup"] is True, "switch back on")
    api("POST", "/admin/ai", {"baseUrl": "ftp://nowhere", "model": "m", "apiKey": "k"}, T["admin"], expect=400)
    ai = api("GET", "/admin/ai", token=T["admin"])
    check("apiKey" not in ai and ai["serviceUp"] is True, "AI status never returns a key")
    ev = api("POST", "/admin/ai/evaluate", token=T["coordinator1"])
    check(ev["accuracyPercent"] >= 90, f"accuracy {ev['accuracyPercent']}")
    sim = api("POST", "/admin/simulation", {"donors": 400}, T["coordinator1"])
    check(sim["targetMet"] and sim["reductionPercent"] >= 60, f"simulation {sim['reductionPercent']}")
    N["simulation"] = sim["reductionPercent"]
    N["accuracy"] = ev["accuracyPercent"]
    check(len(api("GET", "/admin/messages", token=T["admin"])) > 15, "messages sent are listed")
    trail = api("GET", "/audit", token=T["admin"])
    api("GET", "/audit", token=T["coordinator1"], expect=403)
    api("GET", "/audit", token=T["kavita"], expect=403)
    api("GET", "/audit", token=T["transport1"], expect=403)
    names = {a["username"] for a in trail}
    check(not any(n.isdigit() and len(n) == 10 for n in names) and any(n.startswith("donor-xxxxxx") for n in names), "mobile numbers are shortened in the audit trail")
    check({"NEAR_MATCH_APPROVED", "PICKUP_PICKED_UP", "REGISTRATION_APPROVED"} <= {a["action"] for a in trail}, "new actions are recorded")
    api("GET", "/audit", token=T["donor1"], expect=403)


@step("danger zones: everyone sees them, only coordinators change them, bad input is refused, staff get an alert, closing works")
def _():
    api("POST", "/admin/reset-demo", token=T["admin"])
    seen = api("GET", "/zones", token=T["donor1"])
    check(len(seen) == 5, f"5 sample zones expected, got {len(seen)}")
    tapi = next(z for z in seen if z["name"].startswith("Tapi"))
    check(tapi["level"] == "SEVERE" and "Camp C" in tapi["campNames"], "the Surat zone holds Camp C")
    check(len(api("GET", "/board", token=T["donor1"])["zones"]) == 5, "the board carries the zones")
    zone = {"name": "Rajkot test flood zone", "hazard": "FLOOD", "level": "SEVERE", "lat": 22.3, "lon": 70.8, "radiusKm": 10, "advice": "Test."}
    api("POST", "/zones", zone, T["donor1"], expect=403)
    api("POST", "/zones", {**zone, "radiusKm": 900}, T["coordinator1"], expect=400)
    api("POST", "/zones", {**zone, "lat": 51.5}, T["coordinator1"], expect=400)
    api("POST", "/zones", {**zone, "level": "EXTREME"}, T["coordinator1"], expect=400)
    made = api("POST", "/zones", zone, T["coordinator1"])
    check(made["campsInside"] >= 1, "Camp E is inside the new circle")
    api("POST", "/zones", {**zone, "name": "RAJKOT TEST FLOOD ZONE"}, T["coordinator1"], expect=409)
    box = api("GET", "/auth/inbox", token=T["volunteer1"])
    check(any(n["kind"] == "ALERT" and "Rajkot test flood zone" in n["body"] for n in box["items"]), "volunteer alert")
    api("PUT", f"/zones/{made['id']}", {**zone, "level": "WATCH"}, T["coordinator1"])
    api("POST", f"/zones/{made['id']}/close", token=T["donor1"], expect=403)
    api("POST", f"/zones/{made['id']}/close", token=T["coordinator1"])
    check(len(api("GET", "/zones", token=T["donor1"])) == 5, "closed zone is hidden")
    check(len(api("GET", "/zones?all=true", token=T["coordinator1"])) == 6, "coordinator can still see it")


print("Version 0.7: pickup time, check-then-confirm, standby stock, several items at once, approvals")


def camp_ids():
    for c in api("GET", "/camps", token=T["coordinator1"]):
        N["camp" + c["name"][5]] = c["id"]


def new_donor(n, lat=23.012, lon=72.562):
    r = api("POST", "/auth/donor", {"phone": f"96{RUN}{n:02d}", "name": f"Standby Donor {n}", "mode": "register", "password": "TestDonor1990!"})
    T[f"sd{n}"] = r["token"]
    return {"channel": "TEXT", "lat": lat, "lon": lon, "areaName": "Test area", "corporate": False}


def post_and_verify(camp, item, qty, prio="MEDIUM", seed=1):
    n = api("POST", "/needs", {"campId": N[camp], "itemCode": item, "quantity": qty, "priority": prio,
                               "peopleAffected": 50, "stockOnHand": 0, "proofBase64": png(seed=seed)}, T["volunteer1"])
    return api("POST", f"/needs/{n['id']}/verify", verify_body(), T["coordinator1"])


@step("pickup: the donor chooses the day and the time; a time that has passed or is not offered is refused")
def _():
    api("POST", "/admin/reset-demo", token=T["admin"])
    camp_ids()
    import datetime
    tomorrow = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=5, minutes=30) + datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    yesterday = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=5, minutes=30) - datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    pick = {"deliveryMode": "PICKUP", "pickupAddress": "14 Sample Flats, Paldi, Ahmedabad", "pickupPhone": "9876500000"}
    api("POST", "/offers", {**OFFER, "text": "20 packs biscuits", **pick, "pickupDate": yesterday, "pickupWindow": "09:00-12:00"}, T["donor1"], expect=400)
    api("POST", "/offers", {**OFFER, "text": "20 packs biscuits", **pick, "pickupDate": tomorrow, "pickupWindow": "02:00-03:00"}, T["donor1"], expect=400)
    api("POST", "/offers", {**OFFER, "text": "20 packs biscuits", **pick, "pickupDate": "soon", "pickupWindow": "09:00-12:00"}, T["donor1"], expect=400)
    o = api("POST", "/offers", {**OFFER, "text": "20 packs biscuits", **pick, "pickupDate": tomorrow, "pickupWindow": "15:00-18:00"}, T["donor1"])
    check(o["pickupWhen"] and "15:00 to 18:00" in o["pickupWhen"], f"offer shows the pickup time: {o['pickupWhen']}")
    jobs = api("GET", "/pickups", token=T["coordinator1"])
    check(any(j["pickupWhen"] and "15:00 to 18:00" in j["pickupWhen"] for j in jobs), "the transport partner sees the day and time")
    rows = api("GET", "/deliveries?status=SCHEDULED", token=T["coordinator1"])
    check(any(d["pickupWhen"] for d in rows), "the camp staff see it too")
    check(len(o["createdAt"]) > 12, "the offer shows its date and time")


@step("check then confirm: an offer is read without saving; the donor confirms items and quantities, or picks from the list")
def _():
    before = len(api("GET", "/offers/mine", token=T["donor1"]))
    a = api("POST", "/offers/analyse", {"channel": "TEXT", "text": "20 blankets, old clothes and some rice"}, T["donor1"])
    lines = {l["itemCode"]: l for l in a["lines"]}
    check(lines["BLANKETS"]["quantity"] == 20 and lines["BLANKETS"]["itemName"] == "Blankets", "blankets read")
    check(lines["OLD_CLOTHES"]["accepted"] is False and lines["RICE"]["quantityEstimated"], "not accepted and estimated are marked")
    check(lines["RICE"]["neededNow"] == 300 and lines["RICE"]["camps"] == 1 and lines["BLANKETS"]["neededNow"] == 0, "what camps need now is shown")
    check(len(api("GET", "/offers/mine", token=T["donor1"])) == before, "nothing is saved by reading")
    api("POST", "/offers/analyse", {"channel": "PHOTO", "imageBase64": png(blank=True), "text": "10 soap"}, T["donor1"], expect=400)
    seen = api("POST", "/offers/analyse", {"channel": "PHOTO", "imageBase64": png(seed=77), "text": "12 rice"}, T["donor1"])
    check(seen["lines"][0]["itemCode"] == "RICE" and seen["lines"][0]["quantity"] == 12, "photo with a note is read")
    o = api("POST", "/offers", {**OFFER, "channel": "PHOTO", "imageBase64": png(seed=77), "lines": [{"itemCode": "RICE", "quantity": 30}]}, T["donor1"])
    check(o["lines"][0]["quantity"] == 30 and o["lines"][0]["status"] == "MATCHED" and o["method"] == "confirmed", "the confirmed quantity is used")
    o = api("POST", "/offers", {**OFFER, "channel": "LIST", "lines": [{"itemCode": "RICE", "quantity": 20}, {"itemCode": "FIRST_AID", "quantity": 5}, {"itemCode": "RICE", "quantity": 5}]}, T["donor1"])
    got = {l["itemCode"]: l["quantity"] for l in o["lines"]}
    check(got == {"RICE": 25, "FIRST_AID": 5} and o["channel"] == "LIST" and "Rice" in o["rawText"], f"several items in one offer: {got}")
    api("POST", "/offers", {**OFFER, "channel": "LIST"}, T["donor1"], expect=400)
    api("POST", "/offers", {**OFFER, "channel": "LIST", "lines": [{"itemCode": "UNICORNS", "quantity": 5}]}, T["donor1"], expect=400)
    api("POST", "/offers", {**OFFER, "channel": "LIST", "lines": [{"itemCode": "RICE", "quantity": 0}]}, T["donor1"], expect=400)
    api("POST", "/offers", {**OFFER, "channel": "LIST", "lines": [{"itemCode": "RICE", "quantity": 5}], "lat": 51.5, "lon": 0.1}, T["donor1"], expect=400)


@step("standby stock: items nobody needs are kept; when a camp asks, the nearest donor is asked first and says yes")
def _():
    api("POST", "/admin/reset-demo", token=T["admin"])
    camp_ids()
    near, far = new_donor(1, 23.01, 72.56), new_donor(2, 21.18, 72.81)        # Ahmedabad, Surat
    o1 = api("POST", "/offers", {**near, "text": "25 mosquito nets"}, T["sd1"])
    o2 = api("POST", "/offers", {**far, "text": "30 mosquito nets and old clothes"}, T["sd2"])
    check(o1["lines"][0]["status"] == "NO_NEED" and len(o1["standby"]) == 1 and o1["standby"][0]["status"] == "WAITING", "kept on standby")
    check(len(o2["standby"]) == 1 and o2["standby"][0]["itemCode"] == "MOSQUITO_NETS", "items camps do not accept are not kept")
    mine = api("GET", "/standby/mine", token=T["sd1"])
    check(len(mine) == 1 and mine[0]["quantity"] == 25, "the donor sees the standby list")
    api("GET", "/standby", token=T["sd1"], expect=403)
    over = api("GET", "/standby", token=T["coordinator1"])
    check(over["totals"][0]["quantity"] == 55 and over["totals"][0]["donors"] == 2, f"coordinator totals: {over['totals']}")
    # Camp A (Ahmedabad) now needs 40 nets: the Ahmedabad donor is nearest, and 25 is not enough, so both are asked
    need = post_and_verify("campA", "MOSQUITO_NETS", 40, "HIGH", seed=5)
    asked = api("GET", "/standby/mine", token=T["sd1"])[0]
    check(asked["status"] == "ASKED" and asked["campName"].startswith("Camp A") and asked["needRemaining"] == 40, f"asked: {asked}")
    box = api("GET", "/auth/inbox", token=T["sd1"])
    check(box["work"]["standby"] == 1 and any(n["kind"] == "STANDBY" and "Urgent" in n["body"] for n in box["items"]), "the donor gets the question")
    check(api("GET", "/standby/mine", token=T["sd2"])[0]["status"] == "ASKED", "the second donor is asked for the rest")
    api("POST", f"/standby/{asked['id']}/answer", {"yes": True}, T["sd2"], expect=404)       # someone else's
    r = api("POST", f"/standby/{asked['id']}/answer", {"yes": True, "deliveryMode": "SELF"}, T["sd1"])
    check(r["given"] and r["offerId"], "yes makes a delivery")
    made = next(o for o in api("GET", "/offers/mine", token=T["sd1"]) if o["id"] == r["offerId"])
    a = made["lines"][0]["allocations"][0]
    check(a["status"] == "SCHEDULED" and a["quantity"] == 25 and a["slotStart"] and made["method"] == "standby", "with camp and time")
    board = {n["id"]: n for n in api("GET", "/needs?status=VERIFIED", token=T["coordinator1"])}
    check(board[need["id"]]["allocated"] == 25, "the need is filled by 25")
    check(api("GET", "/standby/mine", token=T["sd1"]) == [], "nothing left on the first donor's list")
    api("POST", f"/standby/{asked['id']}/answer", {"yes": True}, T["sd1"], expect=404)       # answered already
    # The second donor has 30 and the camp still needs 15: yes gives 15 and keeps 15 on standby
    second = api("GET", "/standby/mine", token=T["sd2"])[0]
    check(second["needRemaining"] == 15, "the question shows what is still open")
    r = api("POST", f"/standby/{second['id']}/answer", {"yes": True, "deliveryMode": "SELF"}, T["sd2"])
    left = api("GET", "/standby/mine", token=T["sd2"])
    check(r["given"] and len(left) == 1 and left[0]["quantity"] == 15 and left[0]["status"] == "WAITING", f"15 stay on standby: {left}")
    board = {n["id"]: n for n in api("GET", "/needs?status=VERIFIED", token=T["coordinator1"])}
    check(board[need["id"]]["allocated"] == 40, "the need is fully covered and never over-filled")


@step("standby stock: a donor who says no is taken off the list; a cancelled delivery opens the need and the next donor is asked")
def _():
    # The first donor cancels: 25 open again at Camp A, so the second donor (15 on standby) is asked again
    made = next(o for o in api("GET", "/offers/mine", token=T["sd1"]) if o["method"] == "standby")
    api("POST", f"/deliveries/{made['lines'][0]['allocations'][0]['id']}/cancel", token=T["sd1"])
    again = api("GET", "/standby/mine", token=T["sd2"])[0]
    check(again["status"] == "ASKED" and again["needRemaining"] == 25, f"asked again after the cancellation: {again}")
    r = api("POST", f"/standby/{again['id']}/answer", {"yes": False}, T["sd2"])
    check(not r["given"] and api("GET", "/standby/mine", token=T["sd2"]) == [], "no removes it from the list")
    check(api("GET", "/standby", token=T["coordinator1"])["items"] == [], "the coordinator's list is empty again")
    # Pickup with day and time when saying yes
    third = new_donor(3)
    direct = api("POST", "/offers", {**third, "text": "10 mosquito nets"}, T["sd3"])
    check(direct["lines"][0]["status"] == "MATCHED" and direct["standby"] == [], "an item that is needed is matched straight away, not kept")
    api("POST", "/offers", {**third, "text": "10 torches"}, T["sd3"])
    post_and_verify("campB", "TORCH", 10, seed=9)
    row = api("GET", "/standby/mine", token=T["sd3"])[0]
    check(row["status"] == "ASKED" and row["campName"].startswith("Camp B"), "asked when a camp needs the torches")
    import datetime
    tomorrow = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=5, minutes=30) + datetime.timedelta(days=1)).strftime("%Y-%m-%d")
    api("POST", f"/standby/{row['id']}/answer", {"yes": True, "deliveryMode": "PICKUP"}, T["sd3"], expect=400)
    r = api("POST", f"/standby/{row['id']}/answer", {"yes": True, "deliveryMode": "PICKUP", "pickupAddress": "22 Test Lane, Ahmedabad",
                                                     "pickupPhone": "9876500003", "pickupDate": tomorrow, "pickupWindow": "09:00-12:00"}, T["sd3"])
    made = next(o for o in api("GET", "/offers/mine", token=T["sd3"]) if o["id"] == r["offerId"])
    check(made["deliveryMode"] == "PICKUP" and "09:00 to 12:00" in made["pickupWhen"] and made["lines"][0]["allocations"][0]["pickupStatus"] == "REQUESTED", "pickup asked with day and time")


@step("several items in one request: one proof photo, each item verified on its own, the shared photo is not flagged")
def _():
    body = {"campId": N["campB"], "peopleAffected": 120, "note": "ci batch", "proofBase64": png(seed=31),
            "items": [{"itemCode": "RICE", "quantity": 100, "priority": "HIGH", "stockOnHand": 5},
                      {"itemCode": "DAL", "quantity": 40, "priority": "MEDIUM"}, {"itemCode": "SOAP", "quantity": 200, "priority": "LOW"}]}
    api("POST", "/needs/batch", {**body, "proofBase64": None}, T["volunteer1"], expect=400)
    api("POST", "/needs/batch", {**body, "items": []}, T["volunteer1"], expect=400)
    api("POST", "/needs/batch", {**body, "items": body["items"] + [{"itemCode": "RICE", "quantity": 5}]}, T["volunteer1"], expect=400)
    api("POST", "/needs/batch", {**body, "items": [{"itemCode": "OLD_CLOTHES", "quantity": 5}]}, T["volunteer1"], expect=400)
    api("POST", "/needs/batch", body, T["donor1"], expect=403)
    before = len(api("GET", "/needs/reviews", token=T["coordinator1"]))
    made = api("POST", "/needs/batch", body, T["volunteer1"])
    check(len(made) == 3 and all(n["status"] == "PENDING" and n["hasProof"] for n in made), "three requests from one form")
    reviews = [r for r in api("GET", "/needs/reviews", token=T["coordinator1"]) if r["need"]["id"] in [n["id"] for n in made]]
    check(len(reviews) == 3 and len(api("GET", "/needs/reviews", token=T["coordinator1"])) == before + 3, "each waits for the coordinator")
    check(not any("same proof photo" in c["text"] for r in reviews for c in r["checks"]), "the shared photo is not reported as used twice")
    check(reviews[0]["need"]["priority"] == "HIGH", "urgent first")
    api("POST", f"/needs/{made[0]['id']}/verify", verify_body(quantity=80), T["coordinator1"])
    api("POST", f"/needs/{made[2]['id']}/verify", {"approve": False, "reason": "Camp has enough soap"}, T["coordinator1"])
    mine = {n["id"]: n for n in api("GET", "/needs/mine", token=T["volunteer1"])}
    check(mine[made[0]["id"]]["quantity"] == 80 and mine[made[1]["id"]]["status"] == "PENDING" and mine[made[2]["id"]]["status"] == "REJECTED", "decided one by one")
    # A photo used again for a different request is still reported
    other = api("POST", "/needs", {"campId": N["campC"], "itemCode": "DAL", "quantity": 10, "proofBase64": png(seed=31)}, T["volunteer1"])
    checks = next(r for r in api("GET", "/needs/reviews", token=T["coordinator1"]) if r["need"]["id"] == other["id"])["checks"]
    check(any("same proof photo" in c["text"] for c in checks), "a photo used for another request is reported")


@step("a new location added by a volunteer waits for a coordinator or admin, who approves or rejects it with a reason")
def _():
    camp = {"name": "Camp T - Test School " + RUN, "district": "Patna", "state": "Bihar", "address": "Ward 4", "lat": 25.61, "lon": 85.14,
            "people": 150, "contactName": "Test in-charge", "contactPhone": "98XXX XX900"}
    c1 = api("POST", "/camps", camp, T["volunteer1"])
    check(c1["status"] == "PENDING" and c1["state"] == "Bihar", "a location anywhere in India, waiting for approval")
    api("POST", "/camps", {**camp, "name": "Camp X " + RUN, "lat": 51.5, "lon": 0.1}, T["volunteer1"], expect=400)
    api("GET", "/camps/pending", token=T["volunteer1"], expect=403)
    waiting = api("GET", "/camps/pending", token=T["coordinator1"])
    check([c["id"] for c in waiting] == [c1["id"]] and waiting[0]["addedByName"], "the coordinator sees it waiting")
    box = api("GET", "/auth/inbox", token=T["coordinator1"])
    check(box["work"]["locations"] == 1 and any("New location" in n["body"] for n in box["items"]), "and is told about it")
    check(c1["id"] not in [c["id"] for c in api("GET", "/camps", token=T["donor1"])], "donors do not see it yet")
    api("POST", f"/camps/{c1['id']}/decision", {"approve": True}, T["volunteer1"], expect=403)
    api("POST", f"/camps/{c1['id']}/decision", {"approve": False, "reason": ""}, T["coordinator1"], expect=400)
    done = api("POST", f"/camps/{c1['id']}/decision", {"approve": True}, T["coordinator1"])
    check(done["status"] == "VERIFIED" and c1["id"] in [c["id"] for c in api("GET", "/camps", token=T["donor1"])], "approved: donors see it")
    api("POST", f"/camps/{c1['id']}/decision", {"approve": True}, T["admin"], expect=404)
    check(any("is approved" in n["body"] for n in api("GET", "/auth/inbox", token=T["volunteer1"])["items"]), "the volunteer is told")
    c2 = api("POST", "/camps", {**camp, "name": "Camp U - Wrong Pin " + RUN}, T["volunteer1"])
    n = api("POST", "/needs", {"campId": c2["id"], "itemCode": "RICE", "quantity": 50, "proofBase64": png(seed=41)}, T["volunteer1"])
    api("POST", f"/camps/{c2['id']}/decision", {"approve": False, "reason": "The pin is in the river"}, T["admin"])
    mine = {x["id"]: x for x in api("GET", "/needs/mine", token=T["volunteer1"])}
    check(mine[n["id"]]["status"] == "REJECTED" and "river" in mine[n["id"]]["rejectReason"], "its request goes back with the reason")
    check(c2["id"] not in [c["id"] for c in api("GET", "/camps", token=T["volunteer1"])], "a rejected location disappears")
    check(api("GET", "/auth/inbox", token=T["coordinator1"])["work"]["locations"] == 0, "nothing left to approve")


@step("transport partners and coordinators register too and wait for the admin; donors need no approval; live location is saved")
def _():
    partners = api("GET", "/auth/demo-info")["partners"]
    check(len(partners) == 3 and partners[0]["id"], "the registration form can list the transport partners")
    base = {"displayName": "Imran Pathan", "password": "move-goods-2026", "phone": "97" + RUN + "55", "areaName": "Patna, Bihar", "lat": 25.6, "lon": 85.1}
    api("POST", "/auth/register", {**base, "username": "imran" + RUN, "role": "TRANSPORT"}, expect=400)       # no partner
    api("POST", "/auth/register", {**base, "username": "imran" + RUN, "role": "ADMIN", "organisation": "x y"}, expect=400)
    api("POST", "/auth/register", {**base, "username": "imran" + RUN, "role": "DONOR", "organisation": "x y"}, expect=400)
    api("POST", "/auth/register", {**base, "username": "imran" + RUN, "role": "TRANSPORT", "partnerId": partners[0]["id"]})
    api("POST", "/auth/register", {**base, "username": "meera" + RUN, "displayName": "Meera Nair", "role": "COORDINATOR", "organisation": "District Relief Cell (synthetic)"})
    api("POST", "/auth/login", {"username": "imran" + RUN, "password": "move-goods-2026"}, expect=403)
    rows = {u["username"]: u for u in api("GET", "/admin/users", token=T["admin"])}
    check(rows["imran" + RUN]["approval"] == "PENDING" and rows["imran" + RUN]["role"] == "TRANSPORT" and rows["imran" + RUN]["partnerName"], "transport partner waits")
    check(rows["meera" + RUN]["approval"] == "PENDING" and rows["meera" + RUN]["role"] == "COORDINATOR", "coordinator waits")
    api("POST", f"/admin/users/{rows['imran' + RUN]['id']}/approval", {"on": True}, T["admin"])
    api("POST", f"/admin/users/{rows['meera' + RUN]['id']}/approval", {"on": False}, T["admin"])
    r = api("POST", "/auth/login", {"username": "imran" + RUN, "password": "move-goods-2026"})
    check(r["user"]["role"] == "TRANSPORT" and r["user"]["partnerId"] == partners[0]["id"], "approved transport partner signs in")
    api("GET", "/pickups", token=r["token"])
    api("POST", "/auth/login", {"username": "meera" + RUN, "password": "move-goods-2026"}, expect=403)
    d = api("POST", "/auth/donor", {"phone": "95" + RUN + "01", "name": "Live Donor", "mode": "register", "password": "TestDonor1991!"})
    check(d["user"]["role"] == "DONOR" and not d["user"]["profileComplete"], "a donor is in at once, with no approval")
    me = api("PUT", "/auth/location", {"lat": 19.0760, "lon": 72.8777, "areaName": "Mumbai, Maharashtra"}, d["token"])
    check(me["areaName"] == "Mumbai, Maharashtra" and me["profileComplete"] and abs(me["lat"] - 19.076) < 0.001, "live location fills in the area")
    api("PUT", "/auth/location", {"lat": 51.5, "lon": 0.1, "areaName": "London"}, d["token"], expect=400)
    api("POST", "/admin/reset-demo", token=T["admin"])


print("Many people at the same moment")


@step("60 donors sign in and offer at the same moment: no errors, no need over-filled, no slot over-booked")
def _():
    api("POST", "/admin/reset-demo", token=T["admin"])
    r = api("POST", "/auth/login", {"username": "admin", "password": PASSWORD})
    admin = r["token"]
    timings, errors, lock = [], [], threading.Lock()

    def donor(i):
        try:
            t0 = time.time()
            who = api("POST", "/auth/donor", {"phone": f"97{RUN}{i:02d}", "name": f"Load Donor {i}", "mode": "register", "password": "TestDonor1985!"})
            text = "10 litres drinking water" if i % 2 == 0 else "20 tarpaulin sheets"
            o = api("POST", "/offers", {"channel": "TEXT", "text": text, "lat": 23.26, "lon": 69.69, "areaName": "Bhuj - Mirzapar", "corporate": False}, who["token"])
            api("GET", "/board", token=who["token"])
            with lock:
                timings.append(time.time() - t0)
            return o
        except Exception as e:  # noqa: BLE001
            with lock:
                errors.append(str(e)[:200])
            return None

    t0 = time.time()
    with ThreadPoolExecutor(max_workers=30) as pool:
        results = list(pool.map(donor, range(60)))
    took = time.time() - t0
    check(not errors, f"{len(errors)} errors, first: {errors[:2]}")
    time.sleep(2.5)     # the board is worked out at most once every 2 seconds
    board = api("GET", "/board", token=admin)
    needs = {n["itemName"]: n for n in board["needs"]}
    check(all(n["allocated"] <= n["quantity"] for n in board["needs"]), "a need was over-filled")
    check(needs["Drinking water"]["allocated"] == 300, f"30 donors x 10 litres must give 300, got {needs['Drinking water']['allocated']}")
    check(needs["Tarpaulin sheets"]["allocated"] == 60, f"only 60 tarpaulin sheets were needed, got {needs['Tarpaulin sheets']['allocated']}")
    tarp = sum(a["quantity"] for o in results for l in o["lines"] for a in l["allocations"] if l["itemCode"] == "TARPAULIN")
    check(tarp == 60, f"donors were promised {tarp} tarpaulin sheets in total")
    slots = {}
    for d in api("GET", "/deliveries?status=SCHEDULED", token=admin):
        slots[(d["campName"], d["slotStart"])] = slots.get((d["campName"], d["slotStart"]), 0) + 1
    check(max(slots.values()) <= 5, f"a delivery slot got {max(slots.values())} deliveries (limit 5)")
    timings.sort()
    N["load"] = f"60 donors in {took:.1f} s; each donor's three steps took {timings[len(timings) // 2]:.2f} s (median), {timings[int(len(timings) * 0.95)]:.2f} s (slowest 5%)"
    print("       " + N["load"])
    api("POST", "/admin/reset-demo", token=admin)


print(f"\nPASSED {len(passed)}   FAILED {len(failed)}")
if "simulation" in N:
    print(f"Simulation: {N['simulation']}% fewer unusable donations. Classification accuracy: {N['accuracy']}%.")
sys.exit(1 if failed else 0)
