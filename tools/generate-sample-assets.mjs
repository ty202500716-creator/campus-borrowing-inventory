// Developer tool: regenerates the SAMPLE inventory SQL seed and its images.
//   node tools/generate-sample-assets.mjs
// Requires `sharp` (npm i -D sharp) only for rendering the PNG images.
// All records are labelled "[SAMPLE DATA]" and are NOT claims that WMSU owns these items.
// Images are original illustrations generated here (no third-party artwork).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(import.meta.url);
let sharp;
try { sharp = require('sharp'); } catch { sharp = require(process.env.SHARP_PATH || 'sharp'); }

// [code, name, category, brand, model, tracking, qty/units, condition, icon, description]
const CAT = {
  it: 'Computer and IT Equipment', av: 'Audio-Visual Equipment', lab: 'Laboratory Equipment',
  off: 'Office Equipment', spt: 'Sports Equipment', pho: 'Photography and Media Equipment',
  ele: 'Electrical Equipment', oth: 'Other Campus Equipment',
};
const Q = 'quantity', I = 'individual';
const items = [
  ['SMP-CIT-DELL', 'Dell Latitude Laptop', 'it', 'Dell', 'Latitude 5440', I, 3, 'good', 'laptop', 'Business laptop for classroom activities, presentations and coding work.'],
  ['SMP-CIT-HP', 'HP ProBook Laptop', 'it', 'HP', 'ProBook 450 G10', I, 3, 'good', 'laptop', 'Laptop suitable for research, documentation and online classes.'],
  ['SMP-CIT-LEN', 'Lenovo ThinkPad Laptop', 'it', 'Lenovo', 'ThinkPad E14', I, 3, 'excellent', 'laptop', 'Durable laptop for programming and general academic use.'],
  ['SMP-CIT-DESK', 'Desktop Computer', 'it', 'Acer', 'Veriton X2690G', Q, 10, 'good', 'desktop', 'Desktop unit with keyboard and mouse for temporary workstations.'],
  ['SMP-CIT-MON', 'Monitor', 'it', 'Dell', 'P2422H 24-inch', Q, 12, 'good', 'monitor', '24-inch full HD monitor with HDMI and VGA inputs.'],
  ['SMP-CIT-KEY', 'Keyboard', 'it', 'Logitech', 'K120', Q, 20, 'good', 'keyboard', 'Standard wired USB keyboard.'],
  ['SMP-CIT-MOU', 'Mouse', 'it', 'Logitech', 'M185', Q, 20, 'good', 'mouse', 'Wireless optical mouse with USB receiver.'],
  ['SMP-CIT-WEB', 'Webcam', 'it', 'Logitech', 'C920', Q, 8, 'good', 'webcam', 'Full HD webcam for online meetings and recordings.'],
  ['SMP-CIT-HDD', 'External Hard Drive', 'it', 'Western Digital', 'My Passport 1TB', Q, 6, 'good', 'drive', 'Portable 1TB USB 3.0 hard drive.'],
  ['SMP-CIT-USB', 'USB Storage Device', 'it', 'Kingston', 'DataTraveler 64GB', Q, 25, 'good', 'usb', '64GB USB flash drive for file transfer.'],
  ['SMP-CIT-SWT', 'Network Switch', 'it', 'TP-Link', 'TL-SG1024', Q, 4, 'good', 'router', '24-port gigabit network switch for lab setups.'],
  ['SMP-CIT-RTR', 'Wireless Router', 'it', 'TP-Link', 'Archer C6', Q, 5, 'good', 'router', 'Dual-band wireless router for temporary networks.'],
  ['SMP-CIT-ETH', 'Ethernet Cable', 'it', 'Generic', 'Cat6 5m', Q, 30, 'good', 'cable', 'Cat6 patch cable, 5 meters.'],
  ['SMP-AV-PRJE', 'Epson Projector', 'av', 'Epson', 'EB-X49', I, 3, 'good', 'projector', 'XGA projector with HDMI and VGA input for classroom presentations.'],
  ['SMP-AV-PRJB', 'BenQ Projector', 'av', 'BenQ', 'MX560', I, 2, 'good', 'projector', 'Bright XGA projector for lecture halls and events.'],
  ['SMP-AV-SCR', 'Projector Screen', 'av', 'Generic', '84-inch Tripod Screen', Q, 4, 'good', 'screen', 'Portable tripod projection screen.'],
  ['SMP-AV-SPK', 'JBL Speaker', 'av', 'JBL', 'PartyBox 110', Q, 4, 'good', 'speaker', 'Portable Bluetooth party speaker with microphone input.'],
  ['SMP-AV-MICW', 'Wireless Microphone', 'av', 'Shure', 'SVX24/PG58', Q, 6, 'good', 'mic', 'Handheld wireless microphone with receiver.'],
  ['SMP-AV-MICD', 'Wired Microphone', 'av', 'Shure', 'SM58', Q, 8, 'good', 'mic', 'Wired dynamic vocal microphone with XLR cable.'],
  ['SMP-AV-MIX', 'Audio Mixer', 'av', 'Yamaha', 'MG10XU', Q, 2, 'good', 'mixer', '10-input mixing console with USB audio interface.'],
  ['SMP-AV-AMP', 'Amplifier', 'av', 'Yamaha', 'A-S301', Q, 2, 'fair', 'amp', 'Integrated stereo amplifier.'],
  ['SMP-AV-REM', 'Presentation Remote', 'av', 'Logitech', 'R400', Q, 8, 'good', 'remote', 'Wireless presenter with laser pointer.'],
  ['SMP-PHO-CAN', 'Canon Camera', 'pho', 'Canon', 'EOS 200D', I, 2, 'good', 'camera', 'DSLR camera for school events and documentation.'],
  ['SMP-PHO-NIK', 'Nikon Camera', 'pho', 'Nikon', 'D3500', I, 2, 'good', 'camera', 'Entry-level DSLR camera with kit lens.'],
  ['SMP-PHO-SON', 'Sony Camera', 'pho', 'Sony', 'Alpha a6000', I, 2, 'excellent', 'camera', 'Mirrorless camera suitable for photo and video.'],
  ['SMP-PHO-TRI', 'Tripod', 'pho', 'Manfrotto', 'Compact Action', Q, 6, 'good', 'tripod', 'Lightweight camera tripod.'],
  ['SMP-PHO-RNG', 'Ring Light', 'pho', 'Neewer', '18-inch LED', Q, 4, 'good', 'ring', '18-inch LED ring light with stand.'],
  ['SMP-PHO-CMC', 'Camera Microphone', 'pho', 'Rode', 'VideoMicro', Q, 3, 'good', 'mic', 'Compact on-camera shotgun microphone.'],
  ['SMP-LAB-MIC', 'Microscope', 'lab', 'Olympus', 'CX23', I, 4, 'good', 'microscope', 'Binocular compound microscope for biology laboratories.'],
  ['SMP-LAB-SCL', 'Digital Weighing Scale', 'lab', 'Ohaus', 'Scout SPX222', Q, 5, 'good', 'gauge', 'Digital balance, 220 g capacity, 0.01 g readability.'],
  ['SMP-LAB-GLS', 'Laboratory Glassware Set', 'lab', 'Pyrex', 'Basic Set', Q, 15, 'good', 'flask', 'Beakers and flasks for general chemistry laboratory work.'],
  ['SMP-LAB-THM', 'Thermometer', 'lab', 'Generic', 'Digital Probe', Q, 10, 'good', 'gauge', 'Digital probe thermometer.'],
  ['SMP-LAB-MUL', 'Multimeter', 'lab', 'Fluke', '101', Q, 6, 'good', 'gauge', 'Handheld digital multimeter.'],
  ['SMP-LAB-GOG', 'Safety Goggles', 'lab', '3M', 'Virtua', Q, 30, 'good', 'goggles', 'Protective eyewear for laboratory activities.'],
  ['SMP-OFF-PRB', 'Brother Printer', 'off', 'Brother', 'HL-L2370DW', I, 2, 'good', 'printer', 'Monochrome laser printer with wireless printing.'],
  ['SMP-OFF-PRE', 'Epson Printer', 'off', 'Epson', 'L3210', I, 2, 'good', 'printer', 'Ink tank all-in-one printer.'],
  ['SMP-OFF-SHR', 'Paper Shredder', 'off', 'Fellowes', 'Powershred 60Cs', Q, 2, 'good', 'shredder', 'Cross-cut paper shredder.'],
  ['SMP-OFF-EXT', 'Extension Cord', 'off', 'Generic', '4-Gang 3m', Q, 12, 'good', 'plug', '4-gang extension cord with surge protection, 3 meters.'],
  ['SMP-OFF-SCN', 'Scanner', 'off', 'Canon', 'CanoScan LiDE 300', Q, 3, 'good', 'scanner', 'Flatbed document and photo scanner.'],
  ['SMP-SPT-BSK', 'Basketball', 'spt', 'Molten', 'BG3800', Q, 10, 'good', 'ball', 'Size 7 indoor/outdoor basketball.'],
  ['SMP-SPT-VOL', 'Volleyball', 'spt', 'Mikasa', 'V200W', Q, 10, 'good', 'ball', 'Official size volleyball.'],
  ['SMP-SPT-FTB', 'Football', 'spt', 'Molten', 'F5G3000', Q, 8, 'good', 'ball', 'Size 5 football.'],
  ['SMP-SPT-BAD', 'Badminton Racket', 'spt', 'Yonex', 'Muscle Power 29', Q, 12, 'good', 'racket', 'Badminton racket with cover.'],
  ['SMP-SPT-TTE', 'Table Tennis Equipment Set', 'spt', 'Butterfly', 'Starter Set', Q, 4, 'good', 'racket', 'Paddles, balls and net for table tennis.'],
  ['SMP-SPT-STP', 'Stopwatch', 'spt', 'Casio', 'HS-3V', Q, 6, 'good', 'stopwatch', 'Digital stopwatch with lap timing.'],
  ['SMP-ELE-PWR', 'Surge Protector Power Strip', 'ele', 'Generic', '6-Outlet', Q, 10, 'good', 'plug', 'Six-outlet surge protector power strip.'],
  ['SMP-ELE-RLE', 'Heavy-Duty Extension Reel', 'ele', 'Generic', '25m Cable Reel', Q, 4, 'good', 'plug', '25-meter extension cable reel for outdoor events.'],
  ['SMP-ELE-SLD', 'Soldering Station', 'ele', 'Hakko', 'FX-888D', Q, 3, 'good', 'gauge', 'Temperature-controlled soldering station.'],
  ['SMP-OTH-TBL', 'Folding Table', 'oth', 'Generic', '6-ft Folding', Q, 6, 'good', 'table', 'Six-foot folding table for events.'],
  ['SMP-OTH-WBD', 'Portable Whiteboard', 'oth', 'Generic', '90x60 cm Easel', Q, 3, 'good', 'board', 'Portable whiteboard with easel stand.'],
];

const esc = (s) => String(s).replace(/'/g, "''");
const C = '#9E1B32', D = '#781326', G = '#3b3b42', L = '#f3e6e9', W = '#ffffff';
const R = (x, y, w, h, fill = G, rx = 8, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const E = (cx, cy, rx, ry, fill = G) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const icons = {
  laptop: () => R(210, 120, 220, 140, G, 10) + R(224, 134, 192, 112, '#cfd8e3', 4) + R(170, 262, 300, 18, D, 8),
  desktop: () => R(220, 110, 200, 130, G, 10) + R(232, 122, 176, 106, '#cfd8e3', 4) + R(300, 240, 40, 30, D, 2) + R(260, 270, 120, 12, D, 6),
  monitor: () => R(200, 110, 240, 150, G, 10) + R(212, 122, 216, 126, '#cfd8e3', 4) + R(300, 260, 40, 24, D, 2) + R(262, 284, 116, 12, D, 6),
  keyboard: () => R(150, 160, 340, 120, G, 12) + Array.from({ length: 4 }, (_, r) => Array.from({ length: 10 }, (_, c) => R(166 + c * 32, 174 + r * 24, 26, 18, '#e9ecf1', 3)).join('')).join(''),
  mouse: () => R(270, 120, 100, 160, G, 48) + R(316, 130, 8, 50, '#e9ecf1', 4),
  webcam: () => E(320, 190, 70, 70, G) + E(320, 190, 40, 40, '#cfd8e3') + E(320, 190, 16, 16, C) + R(290, 262, 60, 24, D, 4),
  drive: () => R(200, 130, 240, 130, G, 18) + R(222, 226, 60, 8, C, 4) + E(398, 160, 8, 8, '#8be28b'),
  usb: () => R(230, 150, 150, 80, G, 12) + R(380, 168, 50, 44, '#c8ccd4', 4) + R(398, 180, 8, 8, G, 2) + R(412, 180, 8, 8, G, 2),
  router: () => R(170, 190, 300, 70, G, 12) + R(200, 110, 8, 80, D, 3) + R(430, 110, 8, 80, D, 3) + [0, 1, 2, 3].map((i) => E(230 + i * 36, 225, 8, 8, i % 2 ? '#8be28b' : '#e9ecf1')).join(''),
  cable: () => `<path d="M150 260 C 230 120, 330 330, 430 170 S 500 150, 500 150" stroke="${G}" stroke-width="14" fill="none" stroke-linecap="round"/>` + R(120, 244, 40, 32, D, 6) + R(490, 134, 40, 32, D, 6),
  projector: () => R(170, 150, 300, 110, G, 20) + E(400, 205, 40, 40, '#cfd8e3') + E(400, 205, 22, 22, C) + R(200, 175, 100, 10, '#e9ecf1', 4) + R(200, 262, 20, 16, D, 3) + R(420, 262, 20, 16, D, 3),
  screen: () => R(160, 100, 320, 190, W, 6, `stroke="${G}" stroke-width="8"`) + R(150, 90, 340, 14, G, 4) + R(312, 290, 16, 70, G, 3),
  speaker: () => R(230, 90, 180, 240, G, 22) + E(320, 160, 52, 52, '#d6dae1') + E(320, 160, 20, 20, C) + E(320, 262, 38, 38, '#d6dae1') + E(320, 262, 14, 14, D),
  mic: () => E(320, 140, 48, 48, G) + R(304, 176, 32, 130, D, 10) + R(296, 298, 48, 14, G, 5),
  mixer: () => R(150, 130, 340, 150, G, 14) + [0, 1, 2, 3, 4].map((i) => R(180 + i * 62, 150, 10, 90, '#e9ecf1', 4) + R(172 + i * 62, 180 + (i % 3) * 20, 26, 14, C, 4)).join(''),
  amp: () => R(150, 150, 340, 110, G, 12) + E(230, 205, 28, 28, '#d6dae1') + E(410, 205, 28, 28, '#d6dae1') + R(290, 190, 60, 30, C, 5),
  remote: () => R(290, 100, 60, 200, G, 28) + E(320, 150, 14, 14, C) + E(320, 200, 10, 10, '#e9ecf1') + E(320, 232, 10, 10, '#e9ecf1'),
  camera: () => R(170, 150, 300, 150, G, 20) + R(240, 120, 90, 38, D, 8) + E(320, 228, 62, 62, '#cfd8e3') + E(320, 228, 40, 40, G) + E(320, 228, 16, 16, C) + R(410, 168, 40, 18, '#e9ecf1', 4),
  tripod: () => `<path d="M320 150 L230 330 M320 150 L410 330 M320 150 L320 340" stroke="${G}" stroke-width="12" stroke-linecap="round"/>` + R(280, 110, 80, 44, D, 8),
  ring: () => `<circle cx="320" cy="190" r="90" fill="none" stroke="${C}" stroke-width="26"/><circle cx="320" cy="190" r="62" fill="none" stroke="#e9ecf1" stroke-width="4"/>` + R(312, 280, 16, 70, G, 3),
  microscope: () => `<path d="M360 110 L400 230" stroke="${G}" stroke-width="30" stroke-linecap="round"/>` + `<path d="M250 300 C 250 210, 350 190, 390 250" stroke="${D}" stroke-width="16" fill="none"/>` + R(180, 306, 240, 24, G, 8) + R(250, 270, 120, 10, C, 4),
  gauge: () => E(320, 200, 100, 100, G) + E(320, 200, 80, 80, '#e9ecf1') + `<path d="M320 200 L370 160" stroke="${C}" stroke-width="8" stroke-linecap="round"/>` + E(320, 200, 10, 10, D),
  flask: () => `<path d="M290 110 H350 V190 L420 310 Q430 330 408 330 H232 Q210 330 220 310 L290 190 Z" fill="#dbe3ee" stroke="${G}" stroke-width="8"/>` + `<path d="M246 290 H394 L410 316 H230 Z" fill="${C}" opacity="0.8"/>`,
  goggles: () => R(170, 150, 300, 110, G, 40) + R(190, 168, 120, 74, '#cfd8e3', 30) + R(330, 168, 120, 74, '#cfd8e3', 30),
  printer: () => R(190, 100, 260, 70, W, 6, `stroke="${G}" stroke-width="8"`) + R(150, 165, 340, 110, G, 14) + R(210, 240, 220, 70, W, 4, `stroke="${G}" stroke-width="8"`) + E(446, 190, 8, 8, '#8be28b'),
  shredder: () => R(190, 110, 260, 60, G, 10) + R(210, 170, 220, 170, D, 14) + R(230, 128, 180, 10, '#e9ecf1', 4),
  plug: () => R(160, 190, 320, 70, G, 12) + [0, 1, 2, 3].map((i) => R(200 + i * 70, 208, 40, 34, '#e9ecf1', 6) + R(212 + i * 70, 216, 6, 14, G, 2) + R(226 + i * 70, 216, 6, 14, G, 2)).join('') + `<path d="M160 225 C 110 225, 110 300, 60 300" stroke="${G}" stroke-width="10" fill="none"/>`,
  scanner: () => R(150, 170, 340, 110, G, 12) + R(168, 186, 304, 70, '#cfd8e3', 4) + R(150, 140, 340, 34, D, 10),
  ball: () => `<circle cx="320" cy="200" r="100" fill="${C}"/><path d="M220 200 H420 M320 100 V300 M250 130 Q320 200 250 270 M390 130 Q320 200 390 270" stroke="${W}" stroke-width="6" fill="none"/>`,
  racket: () => E(300, 160, 70, 90, 'none').replace('fill="none"', `fill="none" stroke="${G}" stroke-width="12"`) + R(292, 246, 16, 100, D, 6) + `<path d="M240 130 H360 M236 160 H364 M240 190 H360 M270 80 V240 M300 72 V248 M330 80 V240" stroke="#9aa2ad" stroke-width="3"/>`,
  stopwatch: () => E(320, 210, 90, 90, G) + E(320, 210, 70, 70, '#e9ecf1') + R(304, 96, 32, 26, D, 6) + `<path d="M320 210 V160 M320 210 L350 230" stroke="${C}" stroke-width="7" stroke-linecap="round"/>`,
  table: () => R(150, 150, 340, 28, G, 6) + `<path d="M190 178 L160 330 M450 178 L480 330 M230 178 L450 330 M410 178 L190 330" stroke="${D}" stroke-width="10" stroke-linecap="round"/>`,
  board: () => R(170, 100, 300, 190, W, 6, `stroke="${G}" stroke-width="10"`) + `<path d="M210 150 H420 M210 190 H380 M210 230 H330" stroke="${C}" stroke-width="8" stroke-linecap="round"/>` + `<path d="M260 292 L220 350 M380 292 L420 350" stroke="${G}" stroke-width="10" stroke-linecap="round"/>`,
};

function svgFor(name, brand, model, icon, code) {
  const sub = [brand, model].filter((x) => x && x !== 'Generic').join(' · ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${L}"/></linearGradient></defs>
<rect width="640" height="480" fill="url(#g)"/>
<rect width="640" height="10" fill="${C}"/>
<g transform="translate(0,-10)">${(icons[icon] || icons.board)()}</g>
<text x="320" y="402" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="30" font-weight="bold" fill="#252525">${name.replace(/&/g, '&amp;')}</text>
<text x="320" y="436" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="20" fill="#737373">${sub.replace(/&/g, '&amp;')}</text>
<rect x="24" y="24" width="112" height="30" rx="15" fill="${C}"/>
<text x="80" y="45" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" font-weight="bold" fill="#fff">SAMPLE</text>
</svg>`;
}

const imgDir = path.join(root, 'server/uploads/samples');
fs.mkdirSync(imgDir, { recursive: true });

let sql = `-- 002_sample_equipment.sql  (GENERATED by tools/generate-sample-assets.mjs)
-- Clearly labelled SAMPLE inventory for demonstration and testing only.
-- These are demonstration records, NOT claims that WMSU owns these items.
-- Idempotent: re-running does not create duplicates.

`;
for (const [code, name, cat, brand, model, tracking, qty, cond, icon, desc] of items) {
  const isInd = tracking === I;
  sql += `INSERT INTO equipment (category_id, equipment_code, equipment_name, brand, model, description, tracking_method, condition_status, total_quantity, available_quantity, image_path)
SELECT category_id, '${code}', '${esc(name)}', '${esc(brand)}', '${esc(model)}', '[SAMPLE DATA] ${esc(desc)}', '${tracking}', '${cond}', ${isInd ? 0 : qty}, ${isInd ? 0 : qty}, 'samples/${code}.png'
  FROM equipment_categories WHERE category_name = '${CAT[cat]}'
ON CONFLICT (equipment_code) DO NOTHING;
`;
  if (isInd) {
    const units = Array.from({ length: qty }, (_, i) => {
      const n = String(i + 1).padStart(2, '0');
      return `('${code}-${n}', 'SN-${code.replace('SMP-', '')}-${n}')`;
    }).join(',\n       ');
    sql += `INSERT INTO equipment_units (equipment_id, asset_tag, serial_number, unit_condition)
SELECT e.equipment_id, u.tag, u.sn, '${cond}'
  FROM equipment e, (VALUES ${units}) AS u(tag, sn)
 WHERE e.equipment_code = '${code}'
ON CONFLICT (asset_tag) DO NOTHING;
SELECT sync_equipment_quantities(equipment_id) FROM equipment WHERE equipment_code = '${code}';
`;
  }
  const png = await sharp(Buffer.from(svgFor(name, brand, model, icon, code))).png({ compressionLevel: 9 }).toBuffer();
  fs.writeFileSync(path.join(imgDir, `${code}.png`), png);
}
fs.writeFileSync(path.join(root, 'database/seeds/002_sample_equipment.sql'), sql);
console.log(`Generated ${items.length} sample equipment records and images.`);
