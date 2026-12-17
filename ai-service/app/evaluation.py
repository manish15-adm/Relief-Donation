"""Accuracy check for offer understanding (requirement FR-002: 90% or more).

OFFERS is the labelled test set: synthetic donor offers in three languages with the correct items.
run() classifies every offer with the method in use (approved LLM if connected, otherwise the rules) and
counts an item as correct when the right standard item is found with the right quantity (where a quantity
was stated). An extra wrong item counts as a mistake.
"""
from concurrent.futures import ThreadPoolExecutor

from . import llm, rules

OFFERS = [
    # English
    ("I have 50 packets of biscuits", {"BISCUITS": 50}),
    ("old clothes and some biscuits", {"OLD_CLOTHES": None, "BISCUITS": None}),
    ("We can give 20 blankets and 10 mosquito nets", {"BLANKETS": 20, "MOSQUITO_NETS": 10}),
    ("2 boxes of sanitary pads", {"SANITARY_PADS": 2}),
    ("Twenty litres of drinking water", {"DRINKING_WATER": 20}),
    ("baby food 30 packs, diapers 15 packs", {"BABY_FOOD": 30, "DIAPERS": 15}),
    ("25 kg rice and 10 kg dal", {"RICE": 25, "DAL": 10}),
    ("first aid kits 5", {"FIRST_AID": 5}),
    ("I want to donate cooked food for 100 people", {"COOKED_FOOD": 100}),
    ("5 tarpaulin sheets, 4 buckets and soap", {"TARPAULIN": 5, "BUCKETS": 4, "SOAP": None}),
    # Hindi (Devanagari and romanised)
    ("मेरे पास 50 कंबल हैं", {"BLANKETS": 50}),
    ("पुराने कपड़े और कुछ बिस्कुट", {"OLD_CLOTHES": None, "BISCUITS": None}),
    ("20 किलो चावल और 10 किलो दाल", {"RICE": 20, "DAL": 10}),
    ("बच्चों का खाना 10 पैकेट", {"BABY_FOOD": 10}),
    ("सैनिटरी पैड 40 पैकेट", {"SANITARY_PADS": 40}),
    ("पानी की 100 बोतलें", {"DRINKING_WATER": 100}),
    ("दस मच्छरदानी", {"MOSQUITO_NETS": 10}),
    ("mere paas 30 kambal aur 20 kg atta hai", {"BLANKETS": 30, "WHEAT_FLOUR": 20}),
    ("purane kapde dena chahta hoon", {"OLD_CLOTHES": None}),
    ("दवाई और साबुन", {"FIRST_AID": None, "SOAP": None}),
    # Gujarati (script and romanised)
    ("મારી પાસે 25 ધાબળા છે", {"BLANKETS": 25}),
    ("જૂના કપડાં અને બિસ્કિટ", {"OLD_CLOTHES": None, "BISCUITS": None}),
    ("10 કિલો ચોખા અને 5 કિલો દાળ", {"RICE": 10, "DAL": 5}),
    ("બેબી ફૂડ 20 પેકેટ", {"BABY_FOOD": 20}),
    ("સેનિટરી પેડ 30 પેકેટ", {"SANITARY_PADS": 30}),
    ("પાણી 50 લિટર", {"DRINKING_WATER": 50}),
    ("પાંચ ડોલ અને સાબુ", {"BUCKETS": 5, "SOAP": None}),
    ("maari pase 40 dhabla che", {"BLANKETS": 40}),
    ("દવા અને મચ્છરદાની", {"FIRST_AID": None, "MOSQUITO_NETS": None}),
    ("૧૫ ટોર્ચ", {"TORCH": 15}),
    # Harder ones: several items in one breath, dozens and hundreds, bulk units, new versus old clothes
    ("We have 2 dozen blankets and a hundred water bottles", {"BLANKETS": 24, "DRINKING_WATER": 100}),
    ("1,000 packets of biscuits from our factory", {"BISCUITS": 1000}),
    ("10 blankets 5 soaps", {"BLANKETS": 10, "SOAP": 5}),
    ("ration kits for 50 families", {"RATION_KIT": 50}),
    ("new shirts 40 pieces", {"NEW_CLOTHES": 40}),
    ("5 quintal rice", {"RICE": 500}),
    ("warm jackets and shawls, about 30", {"WARM_CLOTHES": 30}),
    ("12 solar lamps and 6 emergency lights", {"TORCH": 18}),
    ("sanitizer 20 bottles, hand wash 10", {"SANITIZER": 30}),
    ("3 cartons of milk powder", {"MILK_POWDER": 3}),
    ("पांच सौ कंबल", {"BLANKETS": 500}),
    ("नई साड़ियां 25", {"NEW_CLOTHES": 25}),
    ("राशन किट 40", {"RATION_KIT": 40}),
    ("गरम कपड़े 30 और 10 स्वेटर", {"WARM_CLOTHES": 30, "SWEATERS": 10}),
    ("प्राथमिक उपचार किट 12", {"FIRST_AID": 12}),
    ("दो दर्जन बिस्कुट के पैकेट", {"BISCUITS": 24}),
    ("garam kapde 30 aur 10 kambal", {"WARM_CLOTHES": 30, "BLANKETS": 10}),
    ("खाने का तेल 15 लीटर", {"COOKING_OIL": 15}),
    ("हमारे पास 200 तिरपाल हैं", {"TARPAULIN": 200}),
    ("mere paas teen balti aur sabun hai", {"BUCKETS": 3, "SOAP": None}),
    ("મારી પાસે 3 પ્રાથમિક સારવાર કિટ છે", {"FIRST_AID": 3}),
    ("20 ધાબળા અને 10 સ્વેટર", {"BLANKETS": 20, "SWEATERS": 10}),
    ("રાશન કિટ 30", {"RATION_KIT": 30}),
    ("ગરમ કપડાં 50 નંગ", {"WARM_CLOTHES": 50}),
    ("નવા કપડાં 15", {"NEW_CLOTHES": 15}),
    ("તાડપત્રી 25 અને મચ્છરદાની 40", {"TARPAULIN": 25, "MOSQUITO_NETS": 40}),
    ("બિસ્કિટના 100 પેકેટ", {"BISCUITS": 100}),
    ("પીવાનું પાણી 200 લિટર", {"DRINKING_WATER": 200}),
    ("ઘઉંનો લોટ 50 કિલો અને તેલ 10 લિટર", {"WHEAT_FLOUR": 50, "COOKING_OIL": 10}),
    ("mari pase juna kapda ane 5 dhabla che", {"OLD_CLOTHES": None, "BLANKETS": 5}),
]


def _classify(text, cfg):
    result = llm.classify_text(text, cfg) if cfg and llm.enabled(cfg) else None
    if result and result["lines"]:
        return result
    return rules.classify_rules(text)


def run(cfg=None) -> dict:
    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(lambda offer: _classify(offer[0], cfg), OFFERS))
    by_lang = {lang: {"total": 0, "correct": 0} for lang in ("en", "hi", "gu")}
    misses, methods = [], set()
    correct = total = 0
    for (text, expected), result in zip(OFFERS, results):
        methods.add(result.get("method", "rules"))
        lang = rules.detect_language(text)
        got = {l["itemCode"]: l["quantity"] for l in result["lines"]}
        good = sum(1 for code, qty in expected.items() if code in got and (qty is None or got[code] == qty))
        items = len(expected) + len(set(got) - set(expected))
        correct += good
        total += items
        by_lang[lang]["total"] += items
        by_lang[lang]["correct"] += good
        if good != items:
            show = lambda d: [f"{code}" + (f" x{qty}" if qty is not None else "") for code, qty in d.items()]
            misses.append({"text": text, "expected": show(expected), "got": show(got)})
    return {
        "offers": len(OFFERS), "total": total, "correct": correct,
        "accuracyPercent": round(100 * correct / total, 1), "targetPercent": 90,
        "targetMet": correct / total >= 0.9, "method": "llm" if "llm" in methods else "rules",
        "byLanguage": by_lang, "misses": misses[:10],
    }
