-- Synthetic master data only (no real donor or client data).
-- Item codes must match ai-service/app/catalog.py
-- guide_per_person = planning guide used by the automatic verification check (configurable master data).
INSERT INTO item (code, name, unit, category, accepted, guide_per_person) VALUES
 -- Ready to eat: needs no cooking, so it is what camps ask for first when there is no gas or electricity
 ('BREAD', 'Bread', 'packs', 'Ready to eat', TRUE, 0.5),
 ('BISCUITS', 'Biscuits', 'packs', 'Ready to eat', TRUE, 2),
 ('READY_MEALS', 'Ready-to-eat meal packs', 'packs', 'Ready to eat', TRUE, 2),
 ('DRY_SNACKS', 'Dry snacks (khakhra, chivda, roasted chana)', 'packs', 'Ready to eat', TRUE, 0.5),
 ('FRUIT', 'Fresh fruit', 'kg', 'Ready to eat', TRUE, 0.3),
 ('COOKED_FOOD', 'Cooked food', 'plates', 'Ready to eat', FALSE, 0),
 ('DRINKING_WATER', 'Drinking water', 'litres', 'Water', TRUE, 3),
 ('WATER_TABLETS', 'Water purification tablets', 'strips', 'Water', TRUE, 0.5),
 ('RICE', 'Rice', 'kg', 'Dry rations', TRUE, 0.5),
 ('WHEAT_FLOUR', 'Wheat flour (atta)', 'kg', 'Dry rations', TRUE, 0.5),
 ('DAL', 'Dal (pulses)', 'kg', 'Dry rations', TRUE, 0.15),
 ('RATION_KIT', 'Dry ration kits', 'kits', 'Dry rations', TRUE, 0.25),
 ('COOKING_OIL', 'Cooking oil', 'litres', 'Dry rations', TRUE, 0.05),
 ('BABY_FOOD', 'Baby food', 'packs', 'Baby care', TRUE, 0.3),
 ('MILK_POWDER', 'Milk powder', 'packs', 'Baby care', TRUE, 0.2),
 ('DIAPERS', 'Diapers', 'packs', 'Baby care', TRUE, 0.3),
 ('SANITARY_PADS', 'Sanitary pads', 'packs', 'Hygiene', TRUE, 0.5),
 ('SOAP', 'Soap', 'pieces', 'Hygiene', TRUE, 1),
 ('HYGIENE_KIT', 'Hygiene kits', 'kits', 'Hygiene', TRUE, 0.25),
 ('BUCKETS', 'Buckets', 'pieces', 'Hygiene', TRUE, 0.25),
 ('SANITIZER', 'Sanitizer', 'bottles', 'Hygiene', TRUE, 0.25),
 ('BLANKETS', 'Blankets', 'pieces', 'Shelter', TRUE, 1),
 ('MATS', 'Sleeping mats', 'pieces', 'Shelter', TRUE, 1),
 ('TARPAULIN', 'Tarpaulin sheets', 'pieces', 'Shelter', TRUE, 0.25),
 ('UTENSILS', 'Utensil sets', 'sets', 'Shelter', TRUE, 0.25),
 ('TORCH', 'Torches / solar lamps', 'pieces', 'Light and power', TRUE, 0.25),
 ('CANDLES', 'Candles / matchboxes', 'packs', 'Light and power', TRUE, 0.25),
 ('POWER_BANK', 'Power banks and batteries', 'pieces', 'Light and power', TRUE, 0.05),
 ('FIRST_AID', 'Medicines / first aid kits', 'kits', 'Health', TRUE, 0.1),
 ('MOSQUITO_NETS', 'Mosquito nets', 'pieces', 'Health', TRUE, 0.5),
 ('NEW_CLOTHES', 'New clothes', 'pieces', 'Clothing', TRUE, 1),
 ('SWEATERS', 'Sweaters', 'pieces', 'Clothing', TRUE, 1),
 ('WARM_CLOTHES', 'Warm clothes (jackets, shawls, thermals)', 'pieces', 'Clothing', TRUE, 1),
 ('OLD_CLOTHES', 'Old / used clothes', 'pieces', 'Clothing', FALSE, 0)
ON CONFLICT (code) DO UPDATE SET guide_per_person = EXCLUDED.guide_per_person, category = EXCLUDED.category,
  name = EXCLUDED.name, unit = EXCLUDED.unit;

-- Synthetic camps. Contact numbers are placeholders, not real phone numbers.
INSERT INTO camp (name, district, address, lat, lon, people, contact_name, contact_phone) VALUES
 ('Camp A - Vasna Relief Shelter', 'Ahmedabad', 'Municipal School No. 4, Vasna, Ahmedabad', 23.0006, 72.5480, 420, 'Kiran Solanki (camp in-charge)', '98XXX XX101'),
 ('Camp B - Sayajigunj Shelter', 'Vadodara', 'Community Hall, Sayajigunj, Vadodara', 22.3119, 73.1812, 310, 'Farida Shaikh (camp in-charge)', '98XXX XX102'),
 ('Camp C - Adajan Shelter', 'Surat', 'Adajan Community Centre, Surat', 21.1959, 72.7933, 280, 'Nilesh Gamit (camp in-charge)', '98XXX XX103'),
 ('Camp D - Bhuj Town Hall', 'Kutch', 'Town Hall, Station Road, Bhuj', 23.2420, 69.6669, 500, 'Hansa Jadeja (camp in-charge)', '98XXX XX104'),
 ('Camp E - Rajkot Race Course', 'Rajkot', 'Race Course Ground Pavilion, Rajkot', 22.3039, 70.8022, 360, 'Dinesh Vaghela (camp in-charge)', '98XXX XX105')
ON CONFLICT (name) DO UPDATE SET people = EXCLUDED.people, contact_name = EXCLUDED.contact_name,
  contact_phone = EXCLUDED.contact_phone;
UPDATE camp SET state = 'Gujarat' WHERE state IS NULL AND added_by IS NULL;

-- Near matches (need item <- offered item). A coordinator approves each one. Only items counted in the same unit.
INSERT INTO item_substitute (need_item, offer_item, note) VALUES
 ('SWEATERS', 'WARM_CLOTHES', 'Warm clothes can stand in for sweaters. Check that sizes suit the people in the camp.'),
 ('WARM_CLOTHES', 'SWEATERS', 'Sweaters count as warm clothes.'),
 ('RICE', 'WHEAT_FLOUR', 'Another staple grain. Check that the camp kitchen can use it.'),
 ('WHEAT_FLOUR', 'RICE', 'Another staple grain. Check that the camp kitchen can use it.'),
 ('BABY_FOOD', 'MILK_POWDER', 'Only suitable for some age groups. Confirm with the camp before approving.'),
 ('READY_MEALS', 'BREAD', 'Bread can stand in for meal packs for a day or two. Check the date on the packs.'),
 ('READY_MEALS', 'DRY_SNACKS', 'Dry snacks keep well but are not a full meal. Confirm with the camp before approving.'),
 ('BREAD', 'READY_MEALS', 'Ready-to-eat meal packs can be given in place of bread.')
ON CONFLICT (need_item, offer_item) DO NOTHING;

-- Synthetic transport and courier partners. Phone numbers are placeholders.
INSERT INTO transport_partner (name, kind, phone, districts) VALUES
 ('Gujarat Relief Logistics (synthetic)', 'TRANSPORT', '98XXX XX301', 'Ahmedabad, Gandhinagar, Vadodara, Anand'),
 ('SwiftParcel Couriers (synthetic)', 'COURIER', '98XXX XX302', 'ALL'),
 ('Seva Trust volunteer van (synthetic)', 'NGO_VEHICLE', '98XXX XX303', 'Surat, Rajkot, Kutch')
ON CONFLICT (name) DO NOTHING;

-- Sample danger zones for the demonstration (synthetic: not a real warning from any authority).
INSERT INTO danger_zone (name, hazard, level, lat, lon, radius_km, advice) VALUES
 ('Tapi river flood belt, Surat', 'FLOOD', 'SEVERE', 21.2000, 72.8300, 16, 'Sample alert for the demonstration. Keep vehicles away from low roads near the river. Hand over supplies only at the safe point the coordinator names.'),
 ('Kutch coast cyclone alert', 'CYCLONE', 'WARNING', 22.9500, 69.5000, 55, 'Sample alert for the demonstration. Deliver before dark and follow the coordinator''s instructions on timing.'),
 ('Sabarmati riverfront flood watch', 'FLOOD', 'WATCH', 23.0100, 72.5700, 9, 'Sample alert for the demonstration. No restriction yet. Check this map again before travelling.'),
 ('Narmada flood belt, Bharuch', 'FLOOD', 'WARNING', 21.7200, 73.0000, 24, 'Sample alert for the demonstration. Water is rising near the bridges.'),
 ('Girnar slopes landslide watch', 'LANDSLIDE', 'WATCH', 21.5200, 70.5200, 14, 'Sample alert for the demonstration. Avoid the hill road after heavy rain.')
ON CONFLICT (name) DO NOTHING;
