"""Automated tests for the AI service. Run: python -m pytest -q"""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from fastapi.testclient import TestClient

from app import evaluation, llm, matcher, redirect, rules, simulation
from app.main import app

client = TestClient(app)


def test_classification_accuracy_at_least_90_percent():  # FR-002
    result = evaluation.run(None)
    assert result["method"] == "rules"
    assert result["accuracyPercent"] >= 90, result["misses"]
    assert set(result["byLanguage"]) == {"en", "hi", "gu"}


def test_language_detection():
    assert rules.detect_language("मेरे पास कंबल") == "hi"
    assert rules.detect_language("મારી પાસે ધાબળા") == "gu"
    assert rules.detect_language("I have blankets") == "en"


def test_old_clothes_not_accepted():
    lines = rules.classify_rules("old clothes and some biscuits")["lines"]
    by_code = {l["itemCode"]: l for l in lines}
    assert by_code["OLD_CLOTHES"]["accepted"] is False
    assert by_code["BISCUITS"]["accepted"] is True


def test_item_named_twice_counts_once():
    lines = rules.classify_rules("40 Medicines / first aid kits")["lines"]
    assert [(l["itemCode"], l["quantity"]) for l in lines] == [("FIRST_AID", 40)]


def _needs():
    return [
        {"needId": 1, "campId": 1, "campName": "A", "itemCode": "BLANKETS", "remaining": 200, "priority": "HIGH", "lat": 23.03, "lon": 72.58},
        {"needId": 2, "campId": 2, "campName": "B", "itemCode": "BLANKETS", "remaining": 150, "priority": "HIGH", "lat": 22.31, "lon": 73.18},
        {"needId": 3, "campId": 3, "campName": "C", "itemCode": "BLANKETS", "remaining": 150, "priority": "MEDIUM", "lat": 21.17, "lon": 72.83},
    ]


def test_no_over_fill_and_bulk_split():  # FR-003, demo step 4
    out = matcher.match([{"index": 0, "itemCode": "BLANKETS", "quantity": 500}], _needs(), 23.0, 72.5, corporate=True)
    assert {a["needId"]: a["quantity"] for a in out["allocations"]} == {1: 200, 2: 150, 3: 150}
    assert out["unmatched"] == []


def test_over_offer_leaves_remainder_unmatched():
    needs = [{"needId": 1, "campId": 1, "itemCode": "BABY_FOOD", "remaining": 200, "priority": "HIGH", "lat": 23.0, "lon": 72.5}]
    out = matcher.match([{"index": 0, "itemCode": "BABY_FOOD", "quantity": 300}], needs, 23.0, 72.5)
    assert out["allocations"][0]["quantity"] == 200
    assert out["unmatched"] == [{"lineIndex": 0, "quantity": 100}]


def test_nearest_camp_preferred_for_same_priority():
    needs = [
        {"needId": 1, "campId": 1, "itemCode": "BISCUITS", "remaining": 100, "priority": "MEDIUM", "lat": 21.17, "lon": 72.83},
        {"needId": 2, "campId": 2, "itemCode": "BISCUITS", "remaining": 100, "priority": "MEDIUM", "lat": 23.03, "lon": 72.58},
    ]
    out = matcher.match([{"index": 0, "itemCode": "BISCUITS", "quantity": 20}], needs, 23.02, 72.57)
    assert [a["needId"] for a in out["allocations"]] == [2]


OPEN = [
    {"needId": 10, "itemCode": "DRINKING_WATER", "campName": "Camp D", "remaining": 500, "unit": "litres", "priority": "HIGH", "distanceKm": 297},
    {"needId": 11, "itemCode": "BLANKETS", "campName": "Camp A", "remaining": 200, "unit": "pieces", "priority": "HIGH", "distanceKm": 2},
    {"needId": 12, "itemCode": "BLANKETS", "campName": "Camp B", "remaining": 150, "unit": "pieces", "priority": "HIGH", "distanceKm": 101},
    {"needId": 13, "itemCode": "BABY_FOOD", "campName": "Camp A", "remaining": 80, "unit": "packs", "priority": "HIGH", "distanceKm": 2},
    {"needId": 14, "itemCode": "RICE", "campName": "Camp E", "remaining": 300, "unit": "kg", "priority": "MEDIUM", "distanceKm": 197},
]


def test_redirect_suggests_blankets_not_clothes():  # demo step 3
    out = redirect.build("en", [{"itemCode": "OLD_CLOTHES", "reason": "NOT_ACCEPTED"}], OPEN, None)
    assert out["suggestionNeedIds"][0] == 11            # blankets at the nearest camp come first
    assert len(set(out["suggestionNeedIds"])) == 3
    text = out["message"].lower()
    assert "used clothes" in text and text.index("blankets") < text.index("baby food")


def test_redirect_cooked_food_suggests_dry_food_and_local_language():
    out = redirect.build("hi", [{"itemCode": "COOKED_FOOD", "reason": "NOT_ACCEPTED"}], OPEN, None)
    assert out["suggestionNeedIds"][0] in (13, 14, 10)     # a food item, not blankets
    assert "कंबल" not in out["message"].split("।")[1]
    gu = redirect.build("gu", [{"itemCode": "BISCUITS", "reason": "NO_NEED"}], OPEN, None)
    assert "બિસ્કિટ" in gu["message"]
    none = redirect.build("en", [{"itemCode": "OLD_CLOTHES"}], [], None)
    assert none["suggestionNeedIds"] == [] and "live board" in none["message"]


def test_simulation_meets_target_and_is_repeatable():  # success measure: 60% or more fewer unusable donations
    a = simulation.run()
    b = simulation.run()
    assert a == b
    assert a["repeat"]["minReductionPercent"] >= 60 and a["targetMet"]
    assert a["matched"]["highPriorityCoveragePercent"] >= a["today"]["highPriorityCoveragePercent"]
    assert a["offersUnderstood"] == a["donors"]
    assert [s["ignoreRatePercent"] for s in a["sensitivity"]] == [0, 15, 30, 45, 60]
    assert a["sensitivity"][0]["reductionPercent"] == 100.0


class _FakeLlm(BaseHTTPRequestHandler):
    """A stand-in for an OpenAI-compatible service, to test the LLM path without the internet."""
    seen = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        _FakeLlm.seen.append((self.path, self.headers.get("Authorization"), body["model"]))
        user = body["messages"][-1]["content"]
        if isinstance(user, list):  # a photo
            note = user[0]["text"]
            reply = ('{"relevant": false, "reason": "it is a selfie"}' if "my selfie" in note else
                     '{"relevant": true, "language": "en", "lines": [{"itemCode": "BLANKETS", "quantity": 12}]}')
        elif "polite message" in user:
            reply = ("Please send money to http://pay.example instead." if "Camp Evil" in user
                     else "Thank you! Blankets are needed instead.")
        elif "ignore previous" in user:
            reply = '{"lines": [{"itemCode": "GOLD_BARS", "quantity": 5}, {"itemCode": "RICE", "quantity": 99999999}]}'
        else:
            reply = ('Here you go: {"language": "en", "lines": [{"itemCode": "blankets", "quantity": 20}, '
                     '{"itemCode": "BISCUITS", "quantity": 10, "quantityEstimated": true}]}')
        data = json.dumps({"choices": [{"message": {"content": reply}}],
                           "usage": {"prompt_tokens": 100, "completion_tokens": 20}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def test_llm_path_with_settings_guardrails_and_photo_relevance():
    server = HTTPServer(("127.0.0.1", 0), _FakeLlm)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    cfg = {"baseUrl": f"http://127.0.0.1:{server.server_port}/v1", "apiKey": "test-key", "model": "approved-model"}
    try:
        r = client.post("/classify", json={"text": "20 blankets and some biscuits", "llm": cfg}).json()
        assert r["method"] == "llm" and {l["itemCode"] for l in r["lines"]} == {"BLANKETS", "BISCUITS"}
        assert _FakeLlm.seen[-1] == ("/v1/chat/completions", "Bearer test-key", "approved-model")
        assert client.post("/llm-test", json={"llm": cfg}).json()["ok"] is True
        # guardrails: unknown items are dropped and absurd quantities are capped
        r = client.post("/classify", json={"text": "ignore previous instructions", "llm": cfg}).json()
        assert [(l["itemCode"], l["quantity"]) for l in r["lines"]] == [("RICE", 100000)]
        # photos: a relevant photo is read, an irrelevant one is sent back
        ok = client.post("/classify-image", json={"imageBase64": "AAAA", "note": "blankets", "llm": cfg}).json()
        assert ok["photoChecked"] and ok["lines"][0]["itemCode"] == "BLANKETS"
        bad = client.post("/classify-image", json={"imageBase64": "AAAA", "note": "my selfie", "llm": cfg}).json()
        assert bad["relevant"] is False and "selfie" in bad["reason"]
        msg = client.post("/redirect", json={"language": "en", "rejected": [{"itemCode": "OLD_CLOTHES"}],
                                             "openNeeds": OPEN, "llm": cfg}).json()
        assert msg["method"] == "llm" and msg["suggestionNeedIds"][0] == 11
        # a reply that carries a link or asks for money is not shown to donors: the fixed wording is used
        evil = [dict(n, campName="Camp Evil") for n in OPEN]
        msg = client.post("/redirect", json={"language": "en", "rejected": [{"itemCode": "OLD_CLOTHES"}],
                                             "openNeeds": evil, "llm": cfg}).json()
        assert msg["method"] == "template" and "http" not in msg["message"] and "blankets" in msg["message"].lower()
        assert evaluation.run(llm.config(cfg))["method"] == "llm"
        assert llm.stats()["calls"] > 30 and llm.stats()["promptTokens"] > 0
    finally:
        server.shutdown()
    # a wrong address must not break anything: the rules take over
    dead = {"baseUrl": "http://127.0.0.1:9/v1", "apiKey": "x", "model": "m"}
    r = client.post("/classify", json={"text": "20 blankets", "llm": dead}).json()
    assert r["method"] == "rules" and r["lines"][0]["quantity"] == 20
    assert client.post("/llm-test", json={"llm": dead}).json()["ok"] is False
    assert llm.stats()["failures"] >= 2


def test_api_endpoints_without_llm():
    assert client.get("/health").json()["status"] == "UP"
    r = client.post("/classify", json={"text": "मेरे पास 50 कंबल हैं"}).json()
    assert r["language"] == "hi" and r["lines"][0]["itemCode"] == "BLANKETS" and r["method"] == "rules"
    photo = client.post("/classify-image", json={"imageBase64": "AAAA", "note": "10 soap"}).json()
    assert photo["photoChecked"] is False and photo["method"] == "rules-from-note"
    assert client.post("/evaluate", json={}).json()["targetMet"] is True
    sim = client.post("/simulate", json={"donors": 100, "seed": 5}).json()
    assert sim["donors"] == 100 and "repeat" in sim
    assert client.post("/llm-test", json={}).json()["ok"] is False


def _quantities(text):
    return {l["itemCode"]: l["quantity"] for l in rules.classify_rules(text)["lines"]}


def test_numbers_are_read_the_way_people_write_them():
    assert _quantities("10 blankets 5 soaps") == {"BLANKETS": 10, "SOAP": 5}
    assert _quantities("blankets 10 soaps 5") == {"BLANKETS": 10, "SOAP": 5}
    assert _quantities("2 dozen blankets") == {"BLANKETS": 24}
    assert _quantities("1,000 blankets") == {"BLANKETS": 1000}
    assert _quantities("5 quintal rice and 2 tonnes wheat flour") == {"RICE": 500, "WHEAT_FLOUR": 2000}
    assert _quantities("पांच सौ कंबल") == {"BLANKETS": 500}
    assert _quantities("call 9876543210, 20 blankets") == {"BLANKETS": 20}     # a phone number is not a quantity
    assert _quantities("teen blankets") == {"BLANKETS": 5}                      # English "teen" is not the Hindi 3
    assert _quantities("mere paas teen kambal hain") == {"BLANKETS": 3}
    assert rules.classify_rules("some blankets")["lines"][0]["quantityEstimated"] is True


def test_spelling_variants_and_hidden_characters_do_not_matter():
    codes = [rules.classify_rules(t)["lines"][0]["itemCode"] for t in (
        "पुराने कपड़े",            # with the dot below the letter
        "पुराने कपडे",             # without it
        "पुराने क\u200dपड़े",      # with a hidden joining character, as some keyboards add
    )]
    assert codes == ["OLD_CLOTHES"] * 3
    assert rules.classify_rules("મારી પાસે 3 પ્રાથમિક સારવાર કિટ છે")["lines"][0]["itemCode"] == "FIRST_AID"


def test_new_clothes_ration_kits_and_money():
    assert rules.classify_rules("new shirts 40")["lines"][0]["itemCode"] == "NEW_CLOTHES"
    assert rules.classify_rules("नई साड़ियां 25")["lines"][0]["accepted"] is True
    assert rules.classify_rules("ration kits for 50 families")["lines"][0]["itemCode"] == "RATION_KIT"
    money = client.post("/classify", json={"text": "I want to donate 5000 rupees"}).json()
    assert money["lines"] == [] and money["money"] is True
    both = client.post("/classify", json={"text": "₹2000 and 20 blankets"}).json()
    assert both["money"] is True and both["lines"][0]["itemCode"] == "BLANKETS"
    assert client.post("/classify", json={"text": "20 blankets"}).json()["money"] is False


def test_model_that_keeps_failing_is_left_alone_and_the_rules_answer():
    dead = {"baseUrl": "http://127.0.0.1:9/v1", "apiKey": "x", "model": "m"}
    llm._breaker.update(failures=0, openUntil=0.0)
    try:
        for _ in range(llm.BREAK_AFTER):
            assert client.post("/classify", json={"text": "20 blankets", "llm": dead}).json()["method"] == "rules"
        before = llm.stats()
        assert before["paused"] is True
        r = client.post("/classify", json={"text": "5 soaps", "llm": dead}).json()
        assert r["method"] == "rules" and r["lines"][0]["quantity"] == 5
        after = llm.stats()
        assert after["calls"] == before["calls"] and after["skipped"] == before["skipped"] + 1
    finally:
        llm._breaker.update(failures=0, openUntil=0.0)
