"""Rule-based offer classifier (used when the approved LLM is not connected, busy or unreachable).

How it works, in plain words:
1. Detect the language from the script (Devanagari = Hindi, Gujarati script = Gujarati) or from common
   romanised words.
2. Tidy the text: the same letter typed in different ways (with or without the dot below, hidden joining
   characters added by phone keyboards and speech-to-text) is made the same.
3. Split the sentence into parts at "and", commas, "aur", "और", "અને", "ane".
4. In each part, find the catalog items whose keywords match (longest keyword first).
5. Give each item the number written nearest to it ("10 blankets 5 soaps", "baby food 20 packets"), reading
   digits in any script, number words, and "dozen", "hundred", "thousand", "quintal", "tonne". If there is no
   number, use the item's default estimate and say that it is an estimate.
"""
import re
import unicodedata

from .catalog import BY_CODE, CATALOG

DIGIT_MAP = str.maketrans("०१२३४५६७८९૦૧૨૩૪૫૬૭૮૯", "01234567890123456789")
# hidden joiners and the dot below (nukta): typed by some keyboards and left out by others
_DROP = dict.fromkeys(map(ord, "\u200c\u200d\u093c\u0abc\u00ad"), None)


def normalise(text: str) -> str:
    t = unicodedata.normalize("NFC", text).lower().translate(DIGIT_MAP).translate(_DROP)
    return t.replace("\u0901", "\u0902").replace("\u0a81", "\u0a82")   # chandrabindu -> anusvara


NUMBER_WORDS = {normalise(k): v for k, v in {
    # English
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60,
    "seventy": 70, "eighty": 80, "ninety": 90,
    # Hindi (Devanagari and romanised)
    "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10,
    "ग्यारह": 11, "बारह": 12, "पंद्रह": 15, "बीस": 20, "पच्चीस": 25, "तीस": 30, "चालीस": 40, "पचास": 50, "साठ": 60,
    "सत्तर": 70, "अस्सी": 80, "नब्बे": 90,
    "ek": 1, "do": 2, "teen": 3, "char": 4, "paanch": 5, "panch": 5, "chhah": 6, "saat": 7, "aath": 8, "nau": 9,
    "das": 10, "bees": 20, "tees": 30, "chalis": 40, "pachas": 50,
    # Gujarati (script and romanised)
    "બે": 2, "ત્રણ": 3, "ચાર": 4, "પાંચ": 5, "છ": 6, "સાત": 7, "આઠ": 8, "નવ": 9, "દસ": 10, "અગિયાર": 11,
    "બાર": 12, "પંદર": 15, "વીસ": 20, "પચ્ચીસ": 25, "ત્રીસ": 30, "ચાલીસ": 40, "પચાસ": 50, "સાઠ": 60, "એક": 1,
    "be": 2, "tran": 3, "pach": 5, "vees": 20, "tris": 30,
}.items()}
# words that multiply the number before them ("2 dozen", "पांच सौ", "3 quintal") or stand alone ("a dozen")
MULTIPLIERS = {normalise(k): v for k, v in {
    "dozen": 12, "dozens": 12, "hundred": 100, "thousand": 1000, "quintal": 100, "quintals": 100,
    "ton": 1000, "tons": 1000, "tonne": 1000, "tonnes": 1000,
    "दर्जन": 12, "सौ": 100, "हजार": 1000, "हज़ार": 1000, "क्विंटल": 100, "टन": 1000, "sau": 100, "hazar": 1000, "hajar": 1000,
    "ડઝન": 12, "સો": 100, "હજાર": 1000, "ક્વિન્ટલ": 100, "ટન": 1000, "so": 100,
}.items()}
AMBIGUOUS_IN_ENGLISH = {"be", "so", "do", "ek", "das", "teen", "char", "ton", "nau", "tran", "saat"}

SPLIT_PATTERN = re.compile(r",|;|\.|\n|&|\+|\band\b|\baur\b|\bane\b|\balso\b|\bplus\b|और|तथा|એવમ|અને|તથા")
WORD = re.compile(r"\d+(?:·\d+)?|[^\W\d_]+(?:[\u0900-\u097F\u0A80-\u0AFF]+)?|[\u0900-\u097F\u0A80-\u0AFF]+")

HINDI_ROMAN = {"aur", "hai", "hain", "mere", "mera", "paas", "kuch", "thoda", "dena", "chahta", "chahti", "kapde", "kambal",
               "naye", "garam", "purane"}
GUJARATI_ROMAN = {"ane", "che", "chhe", "maari", "mari", "pase", "aapvu", "apvu", "kapda", "dhabla", "nava", "juna"}

NEW_MARK = re.compile(r"(?<![a-z])(brand new|new|unused|naye|naya|nayi|nava|navi|navu)(?![a-z])|नए|नये|नया|नई|નવા|નવાં|નવી|નવું|નવો")
MONEY = re.compile(r"₹|(?<![a-z])(rs|inr|rupees?|rupiya|money|cash|funds?|cheque|upi|paisa|paise)(?![a-z])"
                   r"|रुपय|रुपए|रूपय|रूपए|पैसे|पैसा|રૂપિયા|રુપિયા|પૈસા")

# Keywords sorted longest first so "baby food" wins over "food", "old clothes" over "clothes".
_KEYWORDS = sorted(
    {(normalise(kw), item["code"]) for item in CATALOG for kw in item["keywords"]},
    key=lambda pair: (-len(pair[0]), pair[0]),
)


def detect_language(text: str) -> str:
    if re.search(r"[\u0A80-\u0AFF]", text):
        return "gu"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    words = set(re.findall(r"[a-z]+", text.lower()))
    if words & GUJARATI_ROMAN - HINDI_ROMAN:
        return "gu"
    if words & HINDI_ROMAN:
        return "hi"
    return "en"


def _is_latin(s: str) -> bool:
    return bool(re.fullmatch(r"[a-z0-9 \-]+", s))


def _find(keyword: str, text: str) -> int:
    """Position of keyword in text, using word boundaries for English letters."""
    if _is_latin(keyword):
        m = re.search(r"(?<![a-z])" + re.escape(keyword) + r"(?![a-z])", text)
        return m.start() if m else -1
    return text.find(keyword)


def _numbers(part: str, language: str):
    """Every quantity written in this part of the sentence, as [start, end, value]."""
    out = []
    tokens = [(m.start(), m.end(), m.group()) for m in WORD.finditer(part)]
    i = 0
    while i < len(tokens):
        start, end, tok = tokens[i]
        value = None
        if tok[0].isdigit():
            whole = tok.split("·")[0]
            if len(whole) <= 6:               # longer runs of digits are phone numbers or PIN codes, not quantities
                value = float(tok.replace("·", "."))
        elif tok in NUMBER_WORDS and not (language == "en" and tok in AMBIGUOUS_IN_ENGLISH):
            value = float(NUMBER_WORDS[tok])
        elif tok in MULTIPLIERS and not (language == "en" and tok in AMBIGUOUS_IN_ENGLISH):
            value = 1.0                        # "a dozen", "सौ": the multiplier is applied just below
            i -= 1
            end = start
        if value is not None:
            while i + 1 < len(tokens) and tokens[i + 1][2] in MULTIPLIERS \
                    and not (language == "en" and tokens[i + 1][2] in AMBIGUOUS_IN_ENGLISH):
                value *= MULTIPLIERS[tokens[i + 1][2]]
                end = tokens[i + 1][1]
                i += 1
            out.append([start, end, value])
        i += 1
    return out


def classify_rules(text: str):
    language = detect_language(text)
    clean = normalise(text)
    clean = re.sub(r"(?<=\d),(?=\d{2,3}(?!\d))", "", clean)      # 1,000 and 1,00,000 are one number
    clean = re.sub(r"(?<=\d)\.(?=\d)", "·", clean)               # 2.5 stays one number
    lines = []
    for part in SPLIT_PATTERN.split(clean):
        part = part.strip()
        if not part:
            continue
        remaining = part
        found = []
        for kw, code in _KEYWORDS:
            pos = _find(kw, remaining)
            while pos >= 0:
                # the same item named twice in one part ("medicines / first aid kits") counts once
                if all(f[2] != code for f in found):
                    found.append([pos, pos + len(kw), code])
                # blank out the match so a shorter keyword cannot match it again
                remaining = remaining[:pos] + " " * len(kw) + remaining[pos + len(kw):]
                pos = _find(kw, remaining)
        found.sort()
        if not found:
            continue
        if NEW_MARK.search(part):
            # "new shirts", "नई साड़ियां": clothes said to be new are new clothes, which camps do accept
            for f in found:
                if f[2] == "OLD_CLOTHES" and all(g[2] != "NEW_CLOTHES" for g in found):
                    f[2] = "NEW_CLOTHES"
        numbers = _numbers(part, language)
        used = set()
        for idx, (pos, end, code) in enumerate(found):
            lo = found[idx - 1][1] if idx > 0 else 0
            hi = found[idx + 1][0] if idx + 1 < len(found) else len(part)
            best = None
            for n, (ns, ne, value) in enumerate(numbers):
                if n in used or ns < lo or ns >= hi:
                    continue
                gap = (pos - ne) if ne <= pos else (ns - end) + 0.5     # a number just before the item wins a tie
                if best is None or gap < best[0]:
                    best = (gap, n, value)
            item = BY_CODE[code]
            if best is not None:
                used.add(best[1])
            quantity = int(best[2] + 0.5) if best is not None else item["default_qty"]
            lines.append({
                "itemCode": code,
                "itemName": item["name"],
                "unit": item["unit"],
                "quantity": max(1, min(100000, quantity)),
                "quantityEstimated": best is None,
                "accepted": item["accepted"],
                "confidence": 0.8,
            })
    # merge duplicates of the same item
    merged = {}
    for line in lines:
        if line["itemCode"] in merged:
            first = merged[line["itemCode"]]
            if first["quantityEstimated"] != line["quantityEstimated"]:
                # "40 candles and matchboxes": the item was named twice but the number was given once, so the
                # stated number is the quantity and no estimate is added on top of it
                first["quantity"] = line["quantity"] if first["quantityEstimated"] else first["quantity"]
                first["quantityEstimated"] = False
            else:
                first["quantity"] = min(100000, first["quantity"] + line["quantity"])
        else:
            merged[line["itemCode"]] = line
    return {"language": language, "method": "rules", "lines": list(merged.values())[:10],
            "money": bool(MONEY.search(clean))}
