"""Matching engine: decides which camp gets how much of each offered item.

Uses Google OR-Tools (CP-SAT solver). In plain words it:
  - never gives a camp more than its remaining need (no over-filling),
  - never gives away more than the donor offered,
  - fills HIGH priority needs first, then MEDIUM, then LOW,
  - among equal priorities, prefers the nearest camp,
  - keeps an individual donor to at most 2 camps per item (one trip is easier);
    corporate bulk offers may be split across as many camps as needed.
The backend re-checks the no-over-fill rule inside a database transaction.
"""
import math

from ortools.sat.python import cp_model

PRIORITY_WEIGHT = {"HIGH": 3, "MEDIUM": 2, "LOW": 1}


def haversine_km(lat1, lon1, lat2, lon2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def match(lines, needs, donor_lat, donor_lon, corporate=False, workers=2):
    """lines: [{index, itemCode, quantity}]
    needs: [{needId, campId, campName, itemCode, remaining, priority, lat, lon, distanceKm?}]
    returns {allocations:[{lineIndex, needId, quantity, distanceKm}], unmatched:[{lineIndex, quantity}]}"""
    for n in needs:
        if n.get("distanceKm") is None:
            n["distanceKm"] = haversine_km(donor_lat, donor_lon, n["lat"], n["lon"])

    model = cp_model.CpModel()
    x, used = {}, {}
    for line in lines:
        for n in needs:
            if n["itemCode"] != line["itemCode"] or n["remaining"] <= 0:
                continue
            key = (line["index"], n["needId"])
            cap = min(line["quantity"], n["remaining"])
            x[key] = model.NewIntVar(0, cap, f"x_{key[0]}_{key[1]}")
            used[key] = model.NewBoolVar(f"u_{key[0]}_{key[1]}")
            model.Add(x[key] <= cap * used[key])

    if not x:
        return {"allocations": [], "unmatched": [{"lineIndex": l["index"], "quantity": l["quantity"]} for l in lines]}

    for line in lines:  # do not give more than offered
        keys = [k for k in x if k[0] == line["index"]]
        if keys:
            model.Add(sum(x[k] for k in keys) <= line["quantity"])
            if not corporate:
                model.Add(sum(used[k] for k in keys) <= 2)
    for n in needs:  # never over-fill a need
        keys = [k for k in x if k[1] == n["needId"]]
        if keys:
            model.Add(sum(x[k] for k in keys) <= n["remaining"])

    need_by_id = {n["needId"]: n for n in needs}
    objective = []
    for key, var in x.items():
        n = need_by_id[key[1]]
        advanced = n.get("rankBonus") is not None
        bonus = max(0, min(2000, int(n.get("rankBonus") or 0)))
        value_per_unit = PRIORITY_WEIGHT.get(n["priority"], 1) * (100000 if advanced else 10000) - min(int(n["distanceKm"] * 10), 9999) + bonus
        objective.append(value_per_unit * var)
        objective.append(-(500 if corporate else 5000) * used[key])
    model.Maximize(sum(objective))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5
    solver.parameters.num_workers = workers
    status = solver.Solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {"allocations": [], "unmatched": [{"lineIndex": l["index"], "quantity": l["quantity"]} for l in lines]}

    allocations, given = [], {}
    for key, var in x.items():
        q = solver.Value(var)
        if q > 0:
            allocations.append({"lineIndex": key[0], "needId": key[1], "quantity": q,
                                "distanceKm": round(need_by_id[key[1]]["distanceKm"], 1)})
            given[key[0]] = given.get(key[0], 0) + q
    unmatched = [{"lineIndex": l["index"], "quantity": l["quantity"] - given.get(l["index"], 0)}
                 for l in lines if l["quantity"] - given.get(l["index"], 0) > 0]
    allocations.sort(key=lambda a: (a["lineIndex"], a["distanceKm"]))
    return {"allocations": allocations, "unmatched": unmatched, "matchingVersion": "v0.8"}
