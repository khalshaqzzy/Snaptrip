// Writes the booking samples in content/samples. They are made up and say so on every page.
// Run: node scripts/samples.mjs
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const { chromium } = createRequire(new URL('apps/web/package.json', root))('@playwright/test');
const out = new URL('content/samples/', root);

const outbound = {
  seller: 'Example Air',
  title: 'E-ticket, outbound flight',
  rows: {
    Flight: 'Example Air XA101',
    From: 'Jakarta (CGK)',
    To: 'Bali (DPS)',
    Departs: '12 Feb 2027, 09:10 WIB',
    Arrives: '12 Feb 2027, 12:05 WITA',
    Travelers: '2 adults',
    'Booking code': 'SAMPLE',
    'Total for 2, return': 'Rp 3.450.000',
    Payment: 'Paid',
  },
};
// Without "return": a file with one flight that says otherwise contradicts itself.
const { 'Total for 2, return': total, Payment, ...rest } = outbound.rows;
const oneWay = { ...outbound, rows: { ...rest, 'Total for 2': total, Payment } };
const inbound = {
  seller: 'Example Air',
  title: 'E-ticket, return flight',
  rows: {
    Flight: 'Example Air XA102',
    From: 'Bali (DPS)',
    To: 'Jakarta (CGK)',
    Departs: '15 Feb 2027, 18:30 WITA',
    Arrives: '15 Feb 2027, 19:20 WIB',
    Travelers: '2 adults',
    'Booking code': 'SAMPLE',
  },
};
const stay = {
  seller: 'Bali Courtyard Guesthouse',
  title: 'Booking confirmation',
  rows: {
    Room: '1 double room',
    'Check-in': '12 Feb 2027, from 14:00',
    'Check-out': '15 Feb 2027, until 12:00',
    Guests: '2 adults',
    'Booking code': 'STAY92',
    'Total for 3 nights': 'Rp 2.100.000',
    Payment: 'Pay at the property',
  },
};
const train = {
  seller: 'Contoh Rail',
  title: 'E-ticket kereta api',
  rows: {
    Kereta: 'Pagi Express 301',
    Dari: 'Surabaya Gubeng (SGU)',
    Ke: 'Malang (ML)',
    Berangkat: '12 Mar 2027, 07:10',
    Tiba: '12 Mar 2027, 09:25',
    Penumpang: '2 dewasa',
    'Kode booking': 'SAMPLE',
    'Total 2 penumpang': 'Rp 96.000',
    Status: 'Lunas',
  },
};
const samples = {
  'sample-flight-return.pdf': [outbound, inbound],
  'sample-hotel.pdf': [stay],
  'sample-train.pdf': [train],
  'sample-two-bookings.pdf': [oneWay, stay],
};

const sheet = ({ seller, title, rows }) => `<section>
  <p class="demo">Demo booking sample. Not a real reservation.</p>
  <h1>${seller}</h1><h2>${title}</h2>
  <dl>${Object.entries(rows)
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`)
    .join('')}</dl></section>`;
const style = `<style>
  body { margin: 0; font: 13px/1.4 Helvetica, Arial, sans-serif; color: #16181d }
  section { break-after: page } section:last-child { break-after: auto }
  .demo { margin: 0; padding: 9px 28px; background: #fff1c9; font-weight: 700; font-size: 12px }
  h1 { margin: 26px 28px 0; font-size: 23px } h2 { margin: 4px 28px 22px; font-size: 14px; font-weight: 400; color: #5e6470 }
  dl { margin: 0 28px } div { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #d9dce2 }
  dt { color: #5e6470 } dd { margin: 0; font-weight: 700 }
</style>`;

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, pages] of Object.entries(samples)) {
  await page.setContent(`<title>${name}</title>${style}${pages.map(sheet).join('')}`);
  await page.pdf({
    path: fileURLToPath(new URL(name, out)),
    format: 'A5',
    printBackground: true,
  });
}
await browser.close();
