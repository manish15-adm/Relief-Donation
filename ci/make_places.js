// Builds frontend/src/data/places-in.json: towns and cities of India with state and position.
// Source: GeoNames (CC BY 4.0) through the npm package "all-the-cities" (MIT). Run once when the list should be refreshed:
//   mkdir /tmp/places && cd /tmp/places && npm install all-the-cities pbf@3 && node <repo>/ci/make_places.js <repo>/frontend/src/data/places-in.json
const path = require('path');
const cities = require(path.join(process.cwd(), 'node_modules', 'all-the-cities'));
const out = process.argv[2];
const STATE = {
  '01': 'Andaman and Nicobar Islands', '02': 'Andhra Pradesh', '03': 'Assam', '05': 'Chandigarh',
  '06': 'Dadra and Nagar Haveli and Daman and Diu', '32': 'Dadra and Nagar Haveli and Daman and Diu', '52': 'Dadra and Nagar Haveli and Daman and Diu',
  '07': 'Delhi', '09': 'Gujarat', '10': 'Haryana', '11': 'Himachal Pradesh', '12': 'Jammu and Kashmir', '13': 'Kerala', '14': 'Lakshadweep',
  '16': 'Maharashtra', '17': 'Manipur', '18': 'Meghalaya', '19': 'Karnataka', '20': 'Nagaland', '21': 'Odisha', '22': 'Puducherry', '23': 'Punjab',
  '24': 'Rajasthan', '25': 'Tamil Nadu', '26': 'Tripura', '28': 'West Bengal', '29': 'Sikkim', '30': 'Arunachal Pradesh', '31': 'Mizoram', '33': 'Goa',
  '34': 'Bihar', '35': 'Madhya Pradesh', '36': 'Uttar Pradesh', '37': 'Chhattisgarh', '38': 'Jharkhand', '39': 'Uttarakhand', '40': 'Telangana', '41': 'Ladakh',
};
// Present-day names where the source still has the older spelling
const RENAME = {
  Allahabad: 'Prayagraj (Allahabad)', Cochin: 'Kochi (Cochin)', Mysore: 'Mysuru (Mysore)', Hubli: 'Hubballi (Hubli)', Bhubaneshwar: 'Bhubaneswar',
  'Dehra Dun': 'Dehradun', Haora: 'Howrah', Gurgaon: 'Gurugram (Gurgaon)', Raurkela: 'Rourkela', Trichur: 'Thrissur', Calicut: 'Kozhikode',
  Belgaum: 'Belagavi (Belgaum)', Mangalore: 'Mangaluru (Mangalore)', Gulbarga: 'Kalaburagi (Gulbarga)', Shimoga: 'Shivamogga (Shimoga)',
  Tumkur: 'Tumakuru (Tumkur)', Bellary: 'Ballari (Bellary)', Bijapur: 'Vijayapura (Bijapur)', Pondicherry: 'Puducherry', Baroda: 'Vadodara',
  Trivandrum: 'Thiruvananthapuram', Benares: 'Varanasi', Vishakhapatnam: 'Visakhapatnam', Panjim: 'Panaji',
};
// Population figures in the source that are clearly a district total or a mistake: shown as ordinary towns on the map
const NOT_BIG = new Set(['Gorakhpur|Haryana', 'Nowrangapur|Odisha', 'Teni|Tamil Nadu', 'Bilimora|Gujarat', 'Najafgarh|Delhi', 'Narela|Delhi']);
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

const states = [...new Set(Object.values(STATE))].sort();
const seen = new Set();
const places = [];
for (const c of cities) {
  if (c.country !== 'IN' || !STATE[c.adminCode]) continue;
  const state = STATE[c.adminCode];
  const base = plain(c.name);
  const name = RENAME[base] || base;
  const key = name + '|' + state;
  if (seen.has(key)) continue;
  seen.add(key);
  const [lon, lat] = c.loc.coordinates;
  const capital = c.featureCode === 'PPLC' || c.featureCode === 'PPLA';
  const section = c.featureCode === 'PPLX' || NOT_BIG.has(base + '|' + state);
  const pop = c.population;
  // 0 capital or over a million, 1 over 300,000, 2 over 100,000, 3 over 30,000, 4 smaller
  const tier = section ? 3 : capital || pop >= 1000000 ? 0 : pop >= 300000 ? 1 : pop >= 100000 ? 2 : pop >= 30000 ? 3 : 4;
  places.push([name, states.indexOf(state), Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, tier]);
}
places.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
require('fs').writeFileSync(out, JSON.stringify({ source: 'GeoNames (CC BY 4.0) via all-the-cities (MIT)', states, places }));
console.log(states.length + ' states and union territories, ' + places.length + ' places, tiers: ' + [0, 1, 2, 3, 4].map((t) => places.filter((p) => p[4] === t).length).join(' / '));
