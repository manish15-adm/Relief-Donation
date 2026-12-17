"""Redirect messages: when camps cannot use what a donor has, suggest what is needed instead.

Suggestions are chosen in this order:
  1. items related to what the donor has (old clothes -> blankets; cooked food -> dry food),
  2. the highest priority,
  3. the camp nearest to the donor.
The message is written in the donor's language. With an approved LLM it is worded by the model from the same
suggestions (the model is told not to invent needs) and checked before use; otherwise, or if the check fails,
a fixed template is used. The suggestions themselves always come from the system's own data, never from the model.
"""
import re

from . import llm
from .catalog import BY_CODE, CATEGORY, RELATED, local_name, local_unit

# The model's wording is shown to donors. Camp names typed by volunteers go into the request, so the reply is
# checked before use: no links, phone numbers or payment words, and it must name the first suggested item.
_UNSAFE = re.compile(r"https?://|www\.|@|\d{7,}|₹|\b(upi|paytm|gpay|phonepe|bank|account|ifsc|rupees?|password|otp)\b", re.I)


def _usable(text, suggestions, lang) -> bool:
    if not text or len(text) < 20 or len(text) > 600 or _UNSAFE.search(text):
        return False
    if suggestions:
        code = suggestions[0]["itemCode"]
        names = {BY_CODE[code]["name"].lower(), local_name(code, lang).lower(), local_name(code, "en").lower()}
        if not any(n in text.lower() for n in names):
            return False
    return True

PRIORITY_RANK = {"HIGH": 0, "MEDIUM": 1, "LOW": 2}

TEMPLATES = {
    "en": {
        "not_accepted": "Thank you for wanting to help! Camps cannot use {items} at the moment.",
        "no_need": "Thank you! There is no open need for {items} right now.",
        "instead": " What is needed instead: {first}.",
        "also": " Also needed: {others}.",
        "none": " Please check the live board later for new needs.",
        "need": "{item} ({qty} {unit} at {camp}{dist})",
        "dist": ", {km} km from you",
        "join": ", ",
    },
    "hi": {
        "not_accepted": "मदद करने के लिए धन्यवाद! अभी शिविरों में {items} का उपयोग नहीं हो सकता।",
        "no_need": "धन्यवाद! अभी {items} की कोई खुली ज़रूरत नहीं है।",
        "instead": " इसके बदले ज़रूरत है: {first}।",
        "also": " और भी ज़रूरत है: {others}।",
        "none": " नई ज़रूरतों के लिए कृपया बाद में लाइव बोर्ड देखें।",
        "need": "{item} ({camp} में {qty} {unit}{dist})",
        "dist": ", आपसे {km} किमी",
        "join": ", ",
    },
    "gu": {
        "not_accepted": "મદદ કરવા બદલ આભાર! હાલમાં કેમ્પમાં {items} નો ઉપયોગ થઈ શકતો નથી.",
        "no_need": "આભાર! હાલમાં {items} ની કોઈ ખુલ્લી જરૂરિયાત નથી.",
        "instead": " તેના બદલે જરૂર છે: {first}.",
        "also": " બીજી જરૂરિયાતો: {others}.",
        "none": " નવી જરૂરિયાતો માટે કૃપા કરીને પછી લાઇવ બોર્ડ જુઓ.",
        "need": "{item} ({camp} માં {qty} {unit}{dist})",
        "dist": ", તમારાથી {km} કિમી",
        "join": ", ",
    },
}


def pick_suggestions(rejected_codes, open_needs, limit=3):
    """open_needs: [{needId, itemCode, campName, remaining, unit, priority, distanceKm}] -> best `limit` needs."""
    rejected = set(rejected_codes)

    def relatedness(need):
        best = 0
        for code in rejected:
            if need["itemCode"] in RELATED.get(code, []):
                best = max(best, 2)
            elif CATEGORY.get(need["itemCode"]) == CATEGORY.get(code):
                best = max(best, 1)
        return best

    candidates = [n for n in open_needs if n.get("remaining", 0) > 0 and n["itemCode"] not in rejected
                  and BY_CODE.get(n["itemCode"], {}).get("accepted")]
    candidates.sort(key=lambda n: (-relatedness(n), PRIORITY_RANK.get(n.get("priority"), 1),
                                   n.get("distanceKm") if n.get("distanceKm") is not None else 1e9))
    picked, seen_items = [], set()
    for n in candidates:  # one camp per item first, so the donor sees different things they could give
        if n["itemCode"] not in seen_items:
            picked.append(n)
            seen_items.add(n["itemCode"])
        if len(picked) == limit:
            return picked
    for n in candidates:
        if n not in picked:
            picked.append(n)
        if len(picked) == limit:
            break
    return picked


def _need_text(n, lang):
    t = TEMPLATES[lang]
    dist = t["dist"].format(km=round(n["distanceKm"])) if n.get("distanceKm") is not None else ""
    return t["need"].format(item=local_name(n["itemCode"], lang), qty=n["remaining"],
                            unit=local_unit(n.get("unit") or BY_CODE[n["itemCode"]]["unit"], lang),
                            camp=n.get("campName", ""), dist=dist)


def build(language, rejected, open_needs, cfg=None):
    """rejected: [{itemCode, reason: NOT_ACCEPTED | NO_NEED}] -> {"message", "suggestionNeedIds"}"""
    lang = language if language in TEMPLATES else "en"
    rejected = [r for r in rejected if r.get("itemCode") in BY_CODE]
    suggestions = pick_suggestions([r["itemCode"] for r in rejected], open_needs)
    def name(code):
        text = local_name(code, lang)
        return text.lower() if lang == "en" else text

    not_accepted = [name(r["itemCode"]) for r in rejected if r.get("reason") != "NO_NEED"]
    no_need = [name(r["itemCode"]) for r in rejected if r.get("reason") == "NO_NEED"]
    ids = [n["needId"] for n in suggestions]

    if cfg and llm.enabled(cfg):
        listing = "; ".join(f"{BY_CODE[n['itemCode']]['name']}: {n['remaining']} {n.get('unit', '')} at "
                            f"{n.get('campName', '')}" + (f", {round(n['distanceKm'])} km away"
                                                          if n.get("distanceKm") is not None else "")
                            for n in suggestions)
        prompt = (
            f"Write a short, warm, polite message (at most 3 sentences) in language code '{lang}' to a disaster-relief "
            f"donor. Items camps cannot use: {', '.join(BY_CODE[r['itemCode']]['name'] for r in rejected if r.get('reason') != 'NO_NEED') or 'none'}. "
            f"Items with no open need right now: {', '.join(BY_CODE[r['itemCode']]['name'] for r in rejected if r.get('reason') == 'NO_NEED') or 'none'}. "
            f"Say what is needed instead, starting with the first of these and using only these: {listing or 'nothing at the moment'}. "
            "Do not invent other needs. Reply with the message only."
        )
        text = llm.write_message(prompt, cfg)
        if _usable(text, suggestions, lang):
            return {"message": text, "suggestionNeedIds": ids, "method": "llm"}

    t = TEMPLATES[lang]
    parts = []
    if not_accepted:
        parts.append(t["not_accepted"].format(items=t["join"].join(not_accepted)))
    if no_need:
        parts.append(t["no_need"].format(items=t["join"].join(no_need)))
    message = " ".join(parts)
    if suggestions:
        message += t["instead"].format(first=_need_text(suggestions[0], lang))
        if len(suggestions) > 1:
            message += t["also"].format(others=t["join"].join(_need_text(n, lang) for n in suggestions[1:]))
    else:
        message += t["none"]
    return {"message": message.strip(), "suggestionNeedIds": ids, "method": "template"}
