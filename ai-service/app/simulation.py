"""Simulation for the success measures in the brief ("donations that cannot be used: 60% or more fewer").

The same synthetic donors and the same camp needs are run through two worlds:

  * TODAY: nobody tells donors what is needed. Each donor takes everything they have to the nearest camp.
    A camp can use an item only up to what it needs; the rest "cannot be used" and has to be sorted.
  * WITH RELIEFMATCH: each offer is understood by the classifier, matched with the same matching engine as the
    live system (priority first, then nearest camp, never over-fill), and only matched quantities are delivered.
    Donors whose items are not needed get a redirect suggestion.

What is assumed (all adjustable, all shown with the result):
  * what households have on hand (mostly old clothes, as in the problem statement),
  * ignoreRate: share of redirected donors who ignore the advice and deliver unneeded items anyway,
  * switchRate: share of redirected donors who come back with the suggested item instead,
  * noShowRate: share of matched donors who never arrive (their slot is released).

Everything is synthetic and repeatable (fixed seed). It measures the matching policy, not real behaviour.
"""
import random

from . import matcher, redirect, rules
from .catalog import BY_CODE, local_name

CAMPS = [
    (1, "Camp A", 23.0006, 72.5480), (2, "Camp B", 22.3119, 73.1812), (3, "Camp C", 21.1959, 72.7933),
    (4, "Camp D", 23.2420, 69.6669), (5, "Camp E", 22.3039, 70.8022),
]
AREAS = [
    (23.012, 72.562), (23.07, 72.65), (23.23, 72.65), (22.31, 73.17), (22.55, 72.92), (21.73, 73.02),
    (21.18, 72.81), (20.95, 72.93), (20.37, 72.91), (22.29, 70.78), (22.47, 70.06), (21.52, 70.46),
    (21.76, 72.15), (22.82, 70.83), (23.26, 69.69), (23.08, 70.10), (23.60, 72.39), (24.17, 72.43),
]
# What people tend to have at home: (item, share of offers, quantity range). An assumption.
HAVE = [
    ("OLD_CLOTHES", 0.30, (5, 40)), ("COOKED_FOOD", 0.07, (10, 60)), ("BISCUITS", 0.10, (5, 40)),
    ("RICE", 0.09, (5, 50)), ("BLANKETS", 0.08, (2, 20)), ("DRINKING_WATER", 0.08, (10, 100)),
    ("WHEAT_FLOUR", 0.05, (5, 30)), ("DAL", 0.04, (2, 20)), ("SOAP", 0.04, (5, 30)), ("NEW_CLOTHES", 0.03, (2, 15)),
    ("BABY_FOOD", 0.03, (2, 15)), ("SANITARY_PADS", 0.02, (2, 20)), ("FIRST_AID", 0.02, (1, 5)),
    ("UTENSILS", 0.02, (1, 5)), ("MATS", 0.02, (1, 10)), ("TORCH", 0.01, (1, 5)),
]
# What camps ask for: (item, priority, quantity range per 100 donors in the region). An assumption.
NEED_POOL = [
    ("BABY_FOOD", "HIGH", (10, 30)), ("SANITARY_PADS", "HIGH", (8, 24)), ("DRINKING_WATER", "HIGH", (100, 300)),
    ("FIRST_AID", "HIGH", (2, 6)), ("BLANKETS", "HIGH", (25, 70)),
    ("RICE", "MEDIUM", (50, 130)), ("DAL", "MEDIUM", (10, 30)), ("MATS", "MEDIUM", (3, 9)),
    ("SOAP", "MEDIUM", (15, 40)), ("WHEAT_FLOUR", "MEDIUM", (20, 55)),
    ("BISCUITS", "LOW", (30, 90)), ("TORCH", "LOW", (1, 3)), ("UTENSILS", "LOW", (1, 4)), ("NEW_CLOTHES", "LOW", (5, 15)),
]
JOIN = {"en": " and ", "hi": " और ", "gu": " અને "}
SENSITIVITY = [0.0, 0.15, 0.30, 0.45, 0.60]
TARGET = 60


def _word(code, lang):
    return BY_CODE[code]["keywords"][0] if lang == "en" else local_name(code, lang)


def _make_world(n_donors, rng):
    needs, need_id = [], 0
    for camp_id, camp_name, lat, lon in CAMPS:
        for code, priority, (lo, hi) in rng.sample(NEED_POOL, 8):
            need_id += 1
            qty = max(1, round(rng.randint(lo, hi) * n_donors / 100))
            needs.append({"needId": need_id, "campId": camp_id, "campName": camp_name, "itemCode": code,
                          "quantity": qty, "priority": priority, "lat": lat, "lon": lon,
                          "unit": BY_CODE[code]["unit"]})
    codes = [h[0] for h in HAVE]
    weights = [h[1] for h in HAVE]
    ranges = {h[0]: h[2] for h in HAVE}
    donors = []
    for _ in range(n_donors):
        lat, lon = rng.choice(AREAS)
        lang = rng.choice(["en", "hi", "gu"])
        first = rng.choices(codes, weights)[0]
        items = {first: rng.randint(*ranges[first])}
        if rng.random() < 0.3:
            second = rng.choices(codes, weights)[0]
            if second != first:
                items[second] = rng.randint(*ranges[second])
        text = JOIN[lang].join(f"{q} {_word(c, lang)}" for c, q in items.items())
        donors.append({"lat": lat, "lon": lon, "lang": lang, "items": items, "text": text,
                       "u": rng.random(), "noshow": rng.random(), "switchQty": rng.randint(2, 20)})
    return needs, donors


def _coverage(needs, remaining, priority=None):
    chosen = [n for n in needs if priority is None or n["priority"] == priority]
    total = sum(n["quantity"] for n in chosen)
    filled = sum(n["quantity"] - remaining[n["needId"]] for n in chosen)
    return round(100 * filled / total, 1) if total else 0.0


def _today(needs, donors):
    remaining = {n["needId"]: n["quantity"] for n in needs}
    by_camp_item = {(n["campId"], n["itemCode"]): n["needId"] for n in needs}
    usable = unusable = 0
    for d in donors:
        camp = min(CAMPS, key=lambda c: matcher.haversine_km(d["lat"], d["lon"], c[2], c[3]))
        for code, qty in d["items"].items():
            need_id = by_camp_item.get((camp[0], code))
            take = min(qty, remaining[need_id]) if need_id and BY_CODE[code]["accepted"] else 0
            if need_id:
                remaining[need_id] -= take
            usable += take
            unusable += qty - take
    return {"usable": usable, "unusable": unusable, "remaining": remaining}


def _with_matching(needs, donors, switch_rate, no_show_rate):
    remaining = {n["needId"]: n["quantity"] for n in needs}
    usable = wrong_item = understood = told = no_shows = switched = redirected = 0
    leftovers = []  # (the donor's behaviour draw, units not placed)
    for d in donors:
        got = {l["itemCode"]: l["quantity"] for l in rules.classify_rules(d["text"])["lines"]}
        understood += got == d["items"]
        lines = [{"index": i, "itemCode": c, "quantity": q}
                 for i, (c, q) in enumerate(got.items()) if BY_CODE[c]["accepted"]]
        wanted = {l["itemCode"] for l in lines}
        open_needs = [dict(n, remaining=remaining[n["needId"]],
                           distanceKm=matcher.haversine_km(d["lat"], d["lon"], n["lat"], n["lon"]))
                      for n in needs if remaining[n["needId"]] > 0]
        candidates = [n for n in open_needs if n["itemCode"] in wanted]
        plan = (matcher.match(lines, candidates, d["lat"], d["lon"], corporate=False, workers=1)
                if lines and candidates else {"allocations": []})
        if plan["allocations"]:
            told += 1
            if d["noshow"] < no_show_rate:  # never arrives: the slot is released, nothing is delivered
                no_shows += 1
                continue
        placed = {}
        code_of = {l["index"]: l["itemCode"] for l in lines}
        for a in plan["allocations"]:
            code = code_of[a["lineIndex"]]
            if code not in d["items"]:  # the classifier named the wrong item: what arrives is not what was matched
                wrong_item += a["quantity"]
                continue
            qty = min(a["quantity"], d["items"][code])
            remaining[a["needId"]] -= qty
            usable += qty
            placed[code] = placed.get(code, 0) + qty
        left = {c: q - placed.get(c, 0) for c, q in d["items"].items() if q - placed.get(c, 0) > 0}
        if not left:
            continue
        redirected += 1
        leftovers.append((d["u"], sum(left.values())))
        if d["u"] > 1 - switch_rate:  # follows the suggestion and brings the needed item instead
            suggestion = redirect.pick_suggestions(list(left), [n for n in open_needs if remaining[n["needId"]] > 0], 1)
            if suggestion:
                need_id = suggestion[0]["needId"]
                qty = min(d["switchQty"], remaining[need_id])
                remaining[need_id] -= qty
                usable += qty
                switched += 1
    return {"usable": usable, "wrongItem": wrong_item, "understood": understood, "told": told, "noShows": no_shows,
            "switched": switched, "redirected": redirected, "leftovers": leftovers, "remaining": remaining}


def run_once(donors=400, seed=61, ignore_rate=0.15, switch_rate=0.25, no_show_rate=0.10) -> dict:
    donors = max(50, min(1000, int(donors)))
    ignore_rate = max(0.0, min(0.6, float(ignore_rate)))
    switch_rate = max(0.0, min(0.4, float(switch_rate)))
    no_show_rate = max(0.0, min(0.5, float(no_show_rate)))
    rng = random.Random(int(seed))
    needs, people = _make_world(donors, rng)
    today = _today(needs, people)
    matched = _with_matching(needs, people, switch_rate, no_show_rate)

    def unusable_at(rate):
        return matched["wrongItem"] + sum(units for u, units in matched["leftovers"] if u < rate)

    def reduction(rate):
        return round(100 * (1 - unusable_at(rate) / today["unusable"]), 1) if today["unusable"] else 0.0

    break_even = None  # the ignore rate at which the reduction would drop below the target
    for u, _ in sorted(matched["leftovers"]):
        if u > 1 - switch_rate:
            break
        if reduction(u + 1e-9) < TARGET:
            break_even = round(100 * u)
            break
    bad = unusable_at(ignore_rate)
    offered = sum(sum(d["items"].values()) for d in people)
    return {
        "donors": donors, "seed": int(seed), "offeredUnits": offered,
        "assumptions": {"ignoreRatePercent": round(100 * ignore_rate), "switchRatePercent": round(100 * switch_rate),
                        "noShowRatePercent": round(100 * no_show_rate), "camps": len(CAMPS), "needs": len(needs)},
        "offersUnderstood": matched["understood"],
        "today": {
            "deliveredUnits": today["usable"] + today["unusable"], "unusableUnits": today["unusable"],
            "unusablePercent": round(100 * today["unusable"] / max(1, today["usable"] + today["unusable"]), 1),
            "highPriorityCoveragePercent": _coverage(needs, today["remaining"], "HIGH"),
            "allCoveragePercent": _coverage(needs, today["remaining"]), "donorsToldWhere": 0,
        },
        "matched": {
            "deliveredUnits": matched["usable"] + bad, "unusableUnits": bad,
            "unusablePercent": round(100 * bad / max(1, matched["usable"] + bad), 1),
            "highPriorityCoveragePercent": _coverage(needs, matched["remaining"], "HIGH"),
            "allCoveragePercent": _coverage(needs, matched["remaining"]), "donorsToldWhere": matched["told"],
            "donorsRedirectedOnly": donors - matched["told"],
            "redirectedDonors": matched["redirected"], "switchedDonors": matched["switched"],
            "noShowDonors": matched["noShows"],
        },
        "reductionPercent": reduction(ignore_rate), "targetPercent": TARGET, "targetMet": reduction(ignore_rate) >= TARGET,
        "sensitivity": [{"ignoreRatePercent": round(100 * r), "reductionPercent": reduction(r)} for r in SENSITIVITY],
        "breakEvenIgnorePercent": break_even,
    }


def run(donors=400, seed=61, ignore_rate=0.15, switch_rate=0.25, no_show_rate=0.10, repeats=5) -> dict:
    """The detailed result for `seed`, plus the same measures over several different synthetic worlds,
    so that one lucky draw cannot carry the conclusion."""
    result = run_once(donors, seed, ignore_rate, switch_rate, no_show_rate)
    others = [result] + [run_once(donors, int(seed) + i, ignore_rate, switch_rate, no_show_rate)
                         for i in range(1, max(1, min(10, int(repeats))))]
    reductions = [r["reductionPercent"] for r in others]

    def avg(path):
        return round(sum(r[path[0]][path[1]] for r in others) / len(others), 1)

    result["repeat"] = {
        "runs": len(others), "reductionPercents": reductions,
        "averageReductionPercent": round(sum(reductions) / len(reductions), 1),
        "minReductionPercent": min(reductions),
        "highPriorityCoverageToday": avg(("today", "highPriorityCoveragePercent")),
        "highPriorityCoverageMatched": avg(("matched", "highPriorityCoveragePercent")),
        "unusableShareToday": avg(("today", "unusablePercent")),
        "unusableShareMatched": avg(("matched", "unusablePercent")),
    }
    result["targetMet"] = min(reductions) >= TARGET
    return result
