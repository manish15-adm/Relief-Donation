#!/usr/bin/env python3
"""Many people at the same moment, as in the first hours of a disaster.

Usage: python3 ci/load_test.py [http://localhost:8080] [people=200]
Every person signs in with a new mobile number, looks at what is needed, makes an offer and opens the live board,
all at the same time. At the end the numbers are checked: no error replies, no need filled beyond what was asked,
every promised unit is counted exactly once, and no delivery hour is over-booked. Demo data is reset before and after.
"""
import json, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080").rstrip("/")
PEOPLE = int(sys.argv[2]) if len(sys.argv) > 2 else 200
RUN = str(int(time.time()))[-5:]
OFFERS = ["10 litres drinking water", "20 tarpaulin sheets", "5 kg rice", "3 first aid kits", "15 packets biscuits",
          "old clothes and 4 sweaters", "30 warm clothes", "2 blankets"]
AREAS = [(23.26, 69.69, "Bhuj - Mirzapar"), (23.012, 72.562, "Ahmedabad - Paldi"), (22.29, 70.78, "Rajkot - Kalawad Road"),
         (22.31, 73.17, "Vadodara - Alkapuri"), (21.18, 72.81, "Surat - Athwa")]


def call(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + "/api" + path, data=None if body is None else json.dumps(body).encode(), method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=180) as res:
            text = res.read().decode()
            return res.status, (json.loads(text) if text else None), time.time() - t0
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:200], time.time() - t0
    except Exception as e:  # noqa: BLE001 - a dropped connection counts as a failure
        return 0, str(e)[:200], time.time() - t0


info = call("GET", "/auth/demo-info")[1]
status, login, _ = call("POST", "/auth/login", {"username": "admin", "password": info["password"]})
if status != 200:
    print("Cannot sign in as admin (demo mode must be on):", login); sys.exit(2)
ADMIN = login["token"]
call("POST", "/admin/reset-demo", token=ADMIN)

times, failures, promised, lock = {}, [], {}, threading.Lock()
start = threading.Barrier(PEOPLE)


def person(i):
    lat, lon, area = AREAS[i % len(AREAS)]
    try:
        start.wait(timeout=60)
    except threading.BrokenBarrierError:
        pass
    steps = [("sign in", "POST", "/auth/donor", {"phone": f"96{RUN}{i:03d}"[:10], "name": f"Load Donor {i}", "mode": "register", "password": "TestDonor1985!"}),
             ("needs nearby", "GET", f"/needs/open?lat={lat}&lon={lon}", None),
             ("offer", "POST", "/offers", {"channel": "TEXT", "text": OFFERS[i % len(OFFERS)], "lat": lat, "lon": lon, "areaName": area, "corporate": False}),
             ("live board", "GET", "/board", None), ("messages", "GET", "/auth/inbox", None)]
    token = None
    for name, method, path, body in steps:
        status, data, took = call(method, path, body, token)
        with lock:
            times.setdefault(name, []).append(took)
            if status != 200:
                failures.append(f"{name}: {status} {str(data)[:120]}")
        if status != 200:
            return
        if name == "sign in":
            token = data["token"]
        if name == "offer":
            with lock:
                for line in data["lines"]:
                    for a in line["allocations"]:
                        if a["status"] == "SCHEDULED":
                            promised[a["needId"]] = promised.get(a["needId"], 0) + a["quantity"]


t0 = time.time()
with ThreadPoolExecutor(max_workers=PEOPLE) as pool:
    list(pool.map(person, range(PEOPLE)))
took = time.time() - t0
time.sleep(2.5)                       # the board is worked out at most once every 2 seconds
board = call("GET", "/board", token=ADMIN)[1]
deliveries = call("GET", "/deliveries?status=SCHEDULED", token=ADMIN)[1]

problems = []
if failures:
    problems.append(f"{len(failures)} failed requests, for example: {failures[:3]}")
for n in board["needs"]:
    if n["allocated"] > n["quantity"]:
        problems.append(f"need {n['id']} ({n['itemName']}) is over-filled: {n['allocated']} of {n['quantity']}")
    if promised.get(n["id"], 0) != n["allocated"]:
        problems.append(f"need {n['id']} ({n['itemName']}): donors were promised {promised.get(n['id'], 0)} but the board says {n['allocated']}")
slots = {}
for d in deliveries:
    slots[(d["campName"], d["slotStart"])] = slots.get((d["campName"], d["slotStart"]), 0) + 1
if slots and max(slots.values()) > 5:
    problems.append(f"a delivery hour holds {max(slots.values())} deliveries (limit 5)")

print(f"{PEOPLE} people at the same moment, 5 steps each: finished in {took:.1f} s ({PEOPLE * 5 / took:.0f} requests per second)")
for name, values in times.items():
    values.sort()
    print(f"  {name:13s} median {values[len(values) // 2]:.2f} s   slowest 5% {values[int(len(values) * 0.95)]:.2f} s   slowest {values[-1]:.2f} s   ({len(values)} calls)")
print(f"  needs covered: {sum(1 for n in board['needs'] if n['allocated'] >= n['quantity'])} of {len(board['needs'])};"
      f" units promised: {sum(promised.values())}; deliveries scheduled: {len(deliveries)}")
call("POST", "/admin/reset-demo", token=ADMIN)
if problems:
    print("PROBLEMS:"); [print("  - " + p) for p in problems]; sys.exit(1)
print("RESULT: no failed requests, no need over-filled, every promised unit counted once, no delivery hour over-booked")
