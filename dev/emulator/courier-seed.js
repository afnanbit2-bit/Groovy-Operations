'use strict';
/* dev/emulator/courier-seed.js: made-up Courier Performance data for the browser tests (EMULATOR only, Bearer owner token): 100 days of daily reports
   (some days not recorded, some with returns not recorded, a renamed brand), the settings document, 400 PostEx parcels and the sync meta. */
const kitlib = require('./kit-lib');
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const daysAgo = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return iso(d); };
async function seedCourier() {
  await kitlib.authUser('arfat@groovy.op', 'Arfat');
  const jobs = [];
  const br = ['GROOVY', 'AGAINST', 'Groovy/Against/Culture'], co = ['POST-EX', 'TCS', 'BYKIA'];
  let days = 0;
  for (let i = 1; i <= 100; i++) {
    if (i % 7 === 0) continue;
    const dd = [], rr = [];
    br.forEach((b, bi) => co.forEach((c, ci) => { if ((bi + ci) % 2 === 0) { dd.push({ brand: b, courier: c, shipments: 10 + ((i * 7 + bi * 3 + ci) % 40), amount: 25000 + ((i * 131 + bi * 17) % 60000) }); rr.push({ brand: b, courier: c, shipments: (i * 3 + bi + ci) % 8, amount: ((i * 53 + ci * 29) % 9000) }); } }));
    dd.push({ brand: 'Old Brand', courier: 'LEOPARDS', shipments: 5, amount: 9000 });
    const sum = (l, k) => l.reduce((a, x) => a + x[k], 0);
    const rec = i % 11 !== 0;
    jobs.push(kitlib.put('fulfillment_reports', daysAgo(i), { date: daysAgo(i), dispatched: dd, returns: rec ? rr : [], dispatchedTotal: { shipments: sum(dd, 'shipments'), amount: sum(dd, 'amount') }, returnsTotal: { shipments: rec ? sum(rr, 'shipments') : 0, amount: rec ? sum(rr, 'amount') : 0 }, returnsRecorded: rec, enteredBy: i % 3 ? 'Umair' : 'Mustafa', enteredByU: i % 3 ? 'umair' : 'mustafa', updatedBy: i % 3 ? 'Umair' : 'Mustafa', updatedAt: 1700000000000 + i, fake: true }));
    days++;
  }
  const cats = ['delivered', 'delivered', 'delivered', 'returned', 'in_transit', 'pending', 'cancelled'];
  const st = { delivered: 'Delivered', returned: 'Returned', in_transit: 'In Transit', pending: 'Unbooked', cancelled: 'Cancelled' };
  for (let i = 0; i < 400; i++) {
    const c = cats[i % cats.length], d = new Date(2026, 5, 1 + (i % 190));
    jobs.push(kitlib.put('postex_orders', 'P' + String(i).padStart(4, '0'), { trackingNumber: 'T' + i, statusCategory: c, status: st[c], dispatched: i % 9 !== 0, cod: 1000 + (i % 13) * 100, transactionDate: iso(d) + 'T10:00:00', orderPickupDate: iso(d), fake: true }));
  }
  jobs.push(kitlib.put('postex_sync_meta', 'last_run', { lastRun: Date.now() - 4 * 3600e3, written: 400, fetched: 400, fake: true }));
  await kitlib.putAll(jobs);
  return days + ' made-up daily reports, 400 PostEx parcels';
}
module.exports = { seedCourier, daysAgo };
