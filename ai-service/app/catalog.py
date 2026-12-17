"""Standard relief item list with keywords in English, Hindi and Gujarati.

The item codes here must match the `items` table in the backend database
(backend/src/main/resources/data.sql).

accepted = False means camps do not take this item (e.g. used clothes,
cooked food) and the donor is politely redirected.
default_qty is the estimate used when the donor does not say a number
("some biscuits").
"""

CATALOG = [
    {"code": "BABY_FOOD", "name": "Baby food", "unit": "packs", "accepted": True, "default_qty": 5,
     "keywords": ["baby food", "infant food", "baby cereal", "cerelac", "baby formula", "infant formula",
                  "बेबी फूड", "बच्चों का खाना", "शिशु आहार", "baby khana", "bacchon ka khana", "bachcho ka khana",
                  "બેબી ફૂડ", "બાળકોનો ખોરાક", "બાળ આહાર", "balako no khorak", "bal aahar",
                  "baby foods", "शिशु भोजन", "बच्चे का खाना", "बच्चों के लिए खाना", "bachon ka khana", "baccho ka khana", "બાળકો માટે ખોરાક", "બાળકોનું ખાવાનું"]},
    {"code": "DIAPERS", "name": "Diapers", "unit": "packs", "accepted": True, "default_qty": 5,
     "keywords": ["diapers", "diaper", "nappies", "nappy", "डायपर", "ડાયપર",
                  "pampers", "डायपर्स", "ડાયપર્સ", "બાળોતિયાં", "balotiya"]},
    {"code": "SANITARY_PADS", "name": "Sanitary pads", "unit": "packs", "accepted": True, "default_qty": 10,
     "keywords": ["sanitary pads", "sanitary pad", "sanitary napkins", "sanitary napkin", "pads",
                  "सैनिटरी पैड", "सेनेटरी पैड", "पैड", "sanitary pad", "સેનિટરી પેડ", "સેનેટરી પેડ", "પેડ",
                  "sanitary towels", "menstrual pads", "period pads", "सैनिटरी नैपकिन", "सेनेटरी नैपकिन", "સેનિટરી નેપકિન", "સેનેટરી નેપકિન"]},
    {"code": "BLANKETS", "name": "Blankets", "unit": "pieces", "accepted": True, "default_qty": 5,
     "keywords": ["blankets", "blanket", "quilts", "quilt", "razai", "rajai", "kambal",
                  "कंबल", "कम्बल", "रजाई", "ધાબળા", "ધાબળો", "રજાઈ", "dhabla", "dhablo",
                  "kambali", "ધાબળી", "ગોદડી", "ગોદડા", "godadi", "godda", "गुदड़ी"]},
    {"code": "MATS", "name": "Sleeping mats", "unit": "pieces", "accepted": True, "default_qty": 5,
     "keywords": ["sleeping mats", "sleeping mat", "mats", "mat", "chatai", "dari",
                  "चटाई", "दरी", "ચટાઈ", "સાદડી", "sadadi",
                  "floor mats", "floor mat", "शतरंजी", "શેતરંજી", "પાથરણું", "પાથરણા", "pathranu"]},
    {"code": "TARPAULIN", "name": "Tarpaulin sheets", "unit": "pieces", "accepted": True, "default_qty": 2,
     "keywords": ["tarpaulins", "tarpaulin", "tarps", "tarp", "plastic sheets", "plastic sheet", "tirpal",
                  "तिरपाल", "તાડપત્રી", "tadpatri",
                  "tirpaal", "tarpal", "taadpatri", "plastic covers", "plastic cover", "ત્રિપાલ", "તાલપત્રી", "त्रिपाल", "प्लास्टिक शीट", "પ્લાસ્ટિક શીટ"]},
    {"code": "DRINKING_WATER", "name": "Drinking water", "unit": "litres", "accepted": True, "default_qty": 20,
     "keywords": ["drinking water", "water bottles", "water bottle", "mineral water", "water", "pani", "paani",
                  "पीने का पानी", "पानी", "પીવાનું પાણી", "પાણી",
                  "water cans", "water can", "water jars", "water jar", "packaged water", "पानी की बोतल", "पेयजल", "પાણીની બોટલ", "પાણીની બોટલો"]},
    {"code": "RICE", "name": "Rice", "unit": "kg", "accepted": True, "default_qty": 10,
     "keywords": ["rice", "chawal", "chaval", "chokha", "चावल", "ચોખા",
                  "chaawal", "chawl"]},
    {"code": "WHEAT_FLOUR", "name": "Wheat flour (atta)", "unit": "kg", "accepted": True, "default_qty": 10,
     "keywords": ["wheat flour", "flour", "atta", "aata", "आटा", "ઘઉંનો લોટ", "લોટ",
                  "gehu ka atta", "gehun ka atta", "ghau no lot", "गेहूं का आटा", "गेहूँ का आटा", "आटे"]},
    {"code": "DAL", "name": "Dal (pulses)", "unit": "kg", "accepted": True, "default_qty": 5,
     "keywords": ["lentils", "pulses", "dal", "daal", "दाल", "દાળ",
                  "toor dal", "tur dal", "moong dal", "mung dal", "chana dal", "chana", "दालें", "तुअर", "मूंग", "चना", "તુવેર", "મગ", "ચણા"]},
    {"code": "RATION_KIT", "name": "Dry ration kits", "unit": "kits", "accepted": True, "default_qty": 2,
     "keywords": ["dry ration kits", "dry ration kit", "ration kits", "ration kit", "grocery kits", "grocery kit",
                  "dry rations", "dry ration", "rations", "ration", "groceries", "grocery", "kirana", "rashan", "raashan",
                  "food grains", "foodgrains", "grains", "anaj", "राशन किट", "सूखा राशन", "राशन", "किराना", "अनाज",
                  "રાશન કિટ", "રાશન કીટ", "સૂકું રાશન", "રાશન", "કરિયાણું", "અનાજ કિટ", "અનાજ"]},
    {"code": "BISCUITS", "name": "Biscuits", "unit": "packs", "accepted": True, "default_qty": 10,
     "keywords": ["biscuits", "biscuit", "cookies", "biskut", "बिस्कुट", "बिस्किट", "બિસ્કિટ", "બિસ્કીટ", "બિસ્કુટ",
                  "parle g", "parle-g", "parle", "biskit"]},
    {"code": "COOKING_OIL", "name": "Cooking oil", "unit": "litres", "accepted": True, "default_qty": 5,
     "keywords": ["cooking oil", "edible oil", "oil", "tel", "तेल", "તેલ",
                  "groundnut oil", "sunflower oil", "mustard oil", "khane ka tel", "खाने का तेल", "खाद्य तेल", "ખાદ્ય તેલ", "ખાવાનું તેલ", "સીંગતેલ"]},
    {"code": "MILK_POWDER", "name": "Milk powder", "unit": "packs", "accepted": True, "default_qty": 5,
     "keywords": ["milk powder", "powdered milk", "doodh powder", "दूध पाउडर", "दूध", "દૂધ પાવડર", "દૂધ", "milk",
                  "milk packets", "doodh", "dudh", "દૂધનો પાવડર", "दूध का पाउडर"]},
    {"code": "FIRST_AID", "name": "Medicines / first aid kits", "unit": "kits", "accepted": True, "default_qty": 5,
     "keywords": ["first aid kits", "first aid kit", "first aid", "medicines", "medicine", "bandages", "bandage",
                  "dawai", "dawa", "davai", "दवाइयाँ", "दवाई", "दवा", "पट्टी", "દવાઓ", "દવા", "dava",
                  "first-aid kits", "first-aid kit", "first-aid", "medical kits", "medical kit", "medical supplies", "tablets", "paracetamol", "ors packets", "ors", "antiseptic", "प्राथमिक उपचार", "प्राथमिक चिकित्सा", "फर्स्ट एड", "फर्स्ट ऐड", "मेडिकल किट", "दवाइयां", "दवाएं", "ओआरएस", "मरहम", "પ્રાથમિક સારવાર", "ફર્સ્ટ એઇડ", "ફર્સ્ટ એડ", "મેડિકલ કિટ", "મેડિકલ કીટ", "ઓઆરએસ", "પાટા", "prathmik sarvar", "prathmik upchar"]},
    {"code": "SOAP", "name": "Soap", "unit": "pieces", "accepted": True, "default_qty": 10,
     "keywords": ["soaps", "soap", "sabun", "साबुन", "સાબુ", "sabu",
                  "bathing soap", "soap bars", "soap bar", "नहाने का साबुन", "નહાવાનો સાબુ"]},
    {"code": "HYGIENE_KIT", "name": "Hygiene kits", "unit": "kits", "accepted": True, "default_qty": 5,
     "keywords": ["hygiene kits", "hygiene kit", "toothpaste", "toothbrushes", "toothbrush",
                  "टूथपेस्ट", "टूथब्रश", "ટૂથપેસ્ટ", "ટૂથબ્રશ",
                  "toiletries", "dental kits", "dental kit", "shampoo", "combs", "हाइजीन किट", "स्वच्छता किट", "शैम्पू", "હાઇજીન કિટ", "સ્વચ્છતા કિટ", "શેમ્પૂ"]},
    {"code": "MOSQUITO_NETS", "name": "Mosquito nets", "unit": "pieces", "accepted": True, "default_qty": 5,
     "keywords": ["mosquito nets", "mosquito net", "machhardani", "macchardani", "मच्छरदानी", "મચ્છરદાની",
                  "bed nets", "bed net", "machchhardani", "macchar dani", "machhar dani", "मच्छर दानी", "મચ્છર દાની"]},
    {"code": "TORCH", "name": "Torches / solar lamps", "unit": "pieces", "accepted": True, "default_qty": 5,
     "keywords": ["solar lamps", "solar lamp", "flashlights", "flashlight", "torches", "torch", "lanterns", "lantern",
                  "टॉर्च", "लालटेन", "ટોર્ચ", "ફાનસ",
                  "emergency lights", "emergency light", "solar lights", "solar light", "सोलर लैंप", "सोलर लाइट", "સોલાર લેમ્પ", "સોલાર લાઇટ"]},
    {"code": "BUCKETS", "name": "Buckets", "unit": "pieces", "accepted": True, "default_qty": 5,
     "keywords": ["buckets", "bucket", "balti", "बाल्टी", "ડોલ",
                  "baldi", "बाल्टियां", "बाल्टियाँ", "बाल्टि", "ડોલો", "બાલદી"]},
    {"code": "UTENSILS", "name": "Utensil sets", "unit": "sets", "accepted": True, "default_qty": 5,
     "keywords": ["utensils", "utensil", "vessels", "plates", "bartan", "बर्तन", "વાસણ", "vasan",
                  "cooking vessels", "cookware", "steel plates", "thali", "थाली", "थालियां", "થાળી", "વાસણો", "बर्तनों"]},
    {"code": "SANITIZER", "name": "Sanitizer", "unit": "bottles", "accepted": True, "default_qty": 10,
     "keywords": ["hand sanitizer", "sanitizers", "sanitizer", "sanitiser", "hand wash", "handwash",
                  "सैनिटाइज़र", "सैनिटाइजर", "સેનિટાઇઝર",
                  "sanitizer bottles", "सेनेटाइजर", "સેનિટાઈઝર", "સેનેટાઇઝર", "हैंड वॉश", "હેન્ડ વોશ"]},
    {"code": "NEW_CLOTHES", "name": "New clothes", "unit": "pieces", "accepted": True, "default_qty": 10,
     "keywords": ["new clothes", "naye kapde", "naye kapade", "नए कपड़े", "नये कपड़े", "નવા કપડાં", "નવાં કપડાં", "nava kapda",
                  "new clothing", "brand new clothes", "unused clothes", "fresh clothes", "नए कपडे", "नया कपड़ा", "નવા કપડા", "નવાં કપડા", "naya kapda"]},
    {"code": "SWEATERS", "name": "Sweaters", "unit": "pieces", "accepted": True, "default_qty": 10,
     "keywords": ["sweaters", "sweater", "pullovers", "pullover", "cardigans", "cardigan", "svetar",
                  "स्वेटर", "સ્વેટર",
                  "woolen sweaters", "woollen sweaters", "jerseys", "jersey", "sweter"]},
    {"code": "WARM_CLOTHES", "name": "Warm clothes (jackets, shawls, thermals)", "unit": "pieces", "accepted": True,
     "default_qty": 10,
     "keywords": ["warm clothes", "warm clothing", "warm cloth", "winter clothes", "winter wear", "woollen clothes",
                  "woollens", "woolens", "hot clothes", "hot cloth", "jackets", "jacket", "shawls", "shawl",
                  "thermals", "garam kapde", "garam kapade", "garam kapda", "गरम कपड़े", "गर्म कपड़े", "ऊनी कपड़े",
                  "शॉल", "जैकेट", "ગરમ કપડાં", "ગરમ કપડા", "શાલ", "જેકેટ",
                  "coats", "coat", "mufflers", "muffler", "woolen caps", "woollen caps", "monkey caps", "gloves", "woollen socks", "woolen socks", "thermal wear", "ऊनी", "गरम वस्त्र", "मफलर", "थर्मल", "ઊની", "ગરમ વસ્ત્રો", "મફલર", "garam vastra"]},
    {"code": "BREAD", "name": "Bread", "unit": "packs", "accepted": True, "default_qty": 10,
     "keywords": ["bread packets", "bread loaves", "bread", "breads", "pav", "paav", "buns", "bun", "rusk", "toast packets",
                  "ब्रेड", "पाव", "डबल रोटी", "બ્રેડ", "પાઉં", "પાંઉ"]},
    {"code": "READY_MEALS", "name": "Ready-to-eat meal packs", "unit": "packs", "accepted": True, "default_qty": 10,
     "keywords": ["ready to eat meals", "ready to eat food", "ready to eat", "ready-to-eat meals", "ready-to-eat",
                  "ready meals", "ready meal", "packed meals", "sealed food packets", "sealed meal packs", "meal packs",
                  "thepla packets", "theplas", "thepla", "instant food", "energy bars", "protein bars",
                  "तैयार भोजन", "रेडी टू ईट", "पैक्ड भोजन", "थेपला", "તૈયાર ભોજન", "રેડી ટુ ઈટ", "થેપલાં", "થેપલા"]},
    {"code": "DRY_SNACKS", "name": "Dry snacks (khakhra, chivda, roasted chana)", "unit": "packs", "accepted": True,
     "default_qty": 10,
     "keywords": ["dry snacks", "snack packets", "snacks", "namkeen", "chivda", "chevdo", "chevda", "khakhra", "khakhras",
                  "roasted chana", "roasted peanuts", "peanuts", "puffed rice", "murmura", "mamra", "sev", "gathiya",
                  "dry fruits", "chikki", "नमकीन", "चिवड़ा", "चिवडा", "मुरमुरा", "भुना चना", "मूंगफली", "खाखरा", "चिक्की",
                  "નમકીન", "ચેવડો", "ખાખરા", "મમરા", "શેકેલા ચણા", "સીંગદાણા", "ગાંઠિયા", "ચીકી"]},
    {"code": "FRUIT", "name": "Fresh fruit", "unit": "kg", "accepted": True, "default_qty": 10,
     "keywords": ["fresh fruits", "fresh fruit", "fruits", "fruit", "bananas", "banana", "apples", "apple", "oranges",
                  "orange", "kela", "kele", "फल", "केले", "केला", "सेब", "संतरे", "ફળ", "ફળો", "કેળાં", "કેળા", "સફરજન"]},
    {"code": "WATER_TABLETS", "name": "Water purification tablets", "unit": "strips", "accepted": True, "default_qty": 10,
     "keywords": ["water purification tablets", "water purifying tablets", "purification tablets", "chlorine tablets",
                  "water tablets", "chlorine drops", "water purifier tablets", "क्लोरीन की गोलियां", "क्लोरीन की गोलियाँ",
                  "क्लोरीन टैबलेट", "पानी साफ करने की गोलियां", "ક્લોરિન ટેબ્લેટ", "ક્લોરિનની ગોળીઓ", "ક્લોરિન ગોળી"]},
    {"code": "CANDLES", "name": "Candles / matchboxes", "unit": "packs", "accepted": True, "default_qty": 10,
     "keywords": ["candles and matchboxes", "candles", "candle", "matchboxes", "matchbox", "match boxes", "match box",
                  "mombatti", "maachis", "machis", "मोमबत्तियां", "मोमबत्तियाँ", "मोमबत्ती", "माचिस", "મીણબત્તીઓ", "મીણબત્તી",
                  "માચીસ", "બાકસ"]},
    {"code": "POWER_BANK", "name": "Power banks and batteries", "unit": "pieces", "accepted": True, "default_qty": 5,
     "keywords": ["power banks", "power bank", "powerbanks", "powerbank", "batteries", "battery", "battery cells",
                  "mobile chargers", "phone chargers", "पावर बैंक", "बैटरी", "बैटरियां", "सेल", "પાવર બેંક", "બેટરી"]},
    {"code": "OLD_CLOTHES", "name": "Old / used clothes", "unit": "pieces", "accepted": False, "default_qty": 10,
     "keywords": ["old clothes", "used clothes", "clothes", "clothing", "purane kapde", "purane kapade", "kapde", "kapda",
                  "पुराने कपड़े", "कपड़े", "कपडे", "જૂના કપડાં", "જુના કપડાં", "કપડાં", "કપડા", "juna kapda",
                  "second hand clothes", "secondhand clothes", "second-hand clothes", "worn clothes", "used clothing", "old clothing", "garments", "sarees", "saree", "sari", "shirts", "shirt", "trousers", "pants", "jeans", "dresses", "kurtas", "kurta", "कपड़", "साड़ी", "साड़ियां", "કપડ", "સાડી", "સાડીઓ"]},
    {"code": "COOKED_FOOD", "name": "Cooked food", "unit": "plates", "accepted": False, "default_qty": 20,
     "keywords": ["cooked food", "food packets", "khana", "khaana", "पका हुआ खाना", "खाना", "રાંધેલો ખોરાક", "જમવાનું", "ભોજન",
                  "meals", "meal", "tiffins", "tiffin", "khichdi", "roti", "rotis", "puri", "sabzi", "food", "भोजन", "रोटी", "रोटियां", "खिचड़ी", "ખીચડી", "રોટલી", "જમણ", "ખાવાનું"]},
]

BY_CODE = {item["code"]: item for item in CATALOG}

# ---- Version 0.6: categories, related items and local names (used for suggestions and the simulation) ----
CATEGORY = {
    "BREAD": "Ready to eat", "BISCUITS": "Ready to eat", "READY_MEALS": "Ready to eat", "DRY_SNACKS": "Ready to eat",
    "FRUIT": "Ready to eat", "COOKED_FOOD": "Ready to eat",
    "DRINKING_WATER": "Water", "WATER_TABLETS": "Water",
    "RICE": "Dry rations", "WHEAT_FLOUR": "Dry rations", "DAL": "Dry rations", "RATION_KIT": "Dry rations",
    "COOKING_OIL": "Dry rations",
    "BABY_FOOD": "Baby care", "MILK_POWDER": "Baby care", "DIAPERS": "Baby care",
    "SANITARY_PADS": "Hygiene", "SOAP": "Hygiene", "HYGIENE_KIT": "Hygiene", "BUCKETS": "Hygiene", "SANITIZER": "Hygiene",
    "BLANKETS": "Shelter", "MATS": "Shelter", "TARPAULIN": "Shelter", "UTENSILS": "Shelter",
    "TORCH": "Light and power", "CANDLES": "Light and power", "POWER_BANK": "Light and power",
    "FIRST_AID": "Health", "MOSQUITO_NETS": "Health",
    "NEW_CLOTHES": "Clothing", "OLD_CLOTHES": "Clothing", "SWEATERS": "Clothing", "WARM_CLOTHES": "Clothing",
}

# If a donor has the item on the left and camps cannot use it, these are the closest things camps may need.
RELATED = {
    "OLD_CLOTHES": ["BLANKETS", "SWEATERS", "WARM_CLOTHES", "NEW_CLOTHES", "MATS"],
    "NEW_CLOTHES": ["BLANKETS", "SWEATERS", "WARM_CLOTHES", "MATS"],
    "COOKED_FOOD": ["READY_MEALS", "BREAD", "DRY_SNACKS", "BISCUITS", "RATION_KIT", "FRUIT", "RICE", "WHEAT_FLOUR", "DAL",
                    "MILK_POWDER", "BABY_FOOD", "COOKING_OIL", "DRINKING_WATER"],
}

UNIT_NAMES = {
    "hi": {"packs": "पैकेट", "pieces": "नग", "litres": "लीटर", "kg": "किलो", "kits": "किट", "sets": "सेट",
           "bottles": "बोतल", "plates": "प्लेट", "strips": "पत्ते"},
    "gu": {"packs": "પેકેટ", "pieces": "નંગ", "litres": "લિટર", "kg": "કિલો", "kits": "કિટ", "sets": "સેટ",
           "bottles": "બોટલ", "plates": "પ્લેટ", "strips": "પત્તાં"},
}
_LOCAL_OVERRIDES = {("HYGIENE_KIT", "hi"): "हाइजीन किट", ("HYGIENE_KIT", "gu"): "હાઇજીન કિટ",
                    ("OLD_CLOTHES", "hi"): "पुराने कपड़े", ("OLD_CLOTHES", "gu"): "જૂના કપડાં"}
_SCRIPT = {"hi": ("\u0900", "\u097f"), "gu": ("\u0a80", "\u0aff")}


def local_name(code: str, lang: str) -> str:
    """Item name in the donor's language (first catalog keyword written in that script)."""
    item = BY_CODE[code]
    if (code, lang) in _LOCAL_OVERRIDES:
        return _LOCAL_OVERRIDES[(code, lang)]
    if lang in _SCRIPT:
        lo, hi = _SCRIPT[lang]
        for kw in item["keywords"]:
            if any(lo <= ch <= hi for ch in kw):
                return kw
    return item["name"]


def local_unit(unit: str, lang: str) -> str:
    return UNIT_NAMES.get(lang, {}).get(unit, unit)


# Near matches: need item -> offered items that may stand in for it once a coordinator approves.
# The same list is kept in the database (table item_substitute), where it is used for the real matching.
SUBSTITUTES = {
    "READY_MEALS": ["BREAD", "DRY_SNACKS"],
    "BREAD": ["READY_MEALS"],
    "SWEATERS": ["WARM_CLOTHES"],
    "WARM_CLOTHES": ["SWEATERS"],
    "RICE": ["WHEAT_FLOUR"],
    "WHEAT_FLOUR": ["RICE"],
    "BABY_FOOD": ["MILK_POWDER"],
}
