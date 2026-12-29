// node make.mjs <dest>: copies the repository and generates its data
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const dest = process.argv[2];
let s = 20260302; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)); const pick = (x) => x[int(0, x.length - 1)];
rmSync(dest, { recursive: true, force: true, maxRetries: 5 }); cpSync(new URL('./repo', import.meta.url), dest, { recursive: true });
for (const d of ['data/orders', 'var', 'config/rates']) mkdirSync(`${dest}/${d}`, { recursive: true });
const T = (b, k) => ({ base: b, perKilo: k });
const now = { eu: { DPX: T([390, 690, 990, 1490], 40), NLS: T([590, 890, 1190, 1890], 25), KRR: T([450, 750, 1090, 1690], 45) }, na: { DPX: T([1890, 1890, 1890, 2490], 310), NLS: T([2290, 2290, 2290, 2890], 260), KRR: T([2090, 2090, 2090, 2690], 290) }, row: { DPX: T([1690, 1690, 1690, 2190], 240), NLS: T([1990, 1990, 1990, 2590], 210), KRR: T([1790, 1790, 1790, 2390], 230) } };
const later = (t, p) => Object.fromEntries(Object.entries(t).map(([c, x]) => [c, T(x.base.map((b) => b + p), x.perKilo + Math.sign(p) * 3)]));
for (const r in now) writeFileSync(`${dest}/config/rates/${r}.json`, JSON.stringify({ validFrom: '2025-10-01', carriers: now[r] }, null, 2) + '\n');
writeFileSync(`${dest}/data/rate-feed.json`, JSON.stringify({ eu: { validFrom: '2026-07-01', carriers: later(now.eu, 30) }, na: { validFrom: '2026-07-01', carriers: later(now.na, -210) }, row: { validFrom: '2026-07-01', carriers: later(now.row, -160) } }, null, 2) + '\n');
const names = ['Weber', 'Kurz', 'Lindner', 'Hofmann', 'Peeters', 'Novak', 'Bauer', 'Jansen', 'Moreau', 'Kowalski', 'Schreiber', 'Fuchs']; const skus = Array.from({ length: 40 }, (_, i) => ({ sku: `${pick(['A', 'B', 'C', 'D'])}-${100 + i * 7}`, priceCents: int(390, 4900), grams: int(120, 2900) }));
const ctry = { DE: ['DE', 'DE', 'DE', 'AT', 'FR', 'PL', 'ES', 'NO', 'US'], AT: ['AT', 'AT', 'IT', 'HU', 'DE'], NL: ['NL', 'NL', 'BE', 'DE', 'IE', 'NO'] };
let id = 41000; const bank = {}, all = [];
for (const m of ['2026-03', '2026-04', '2026-05', '2026-06']) {
  const out = []; for (let i = 0; i < 150; i++) {
    const day = 1 + Math.floor((i * 30) / 150), at = `${m}-${String(day).padStart(2, '0')}T${String(int(6, 21)).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}:00Z`, shop = pick(['DE', 'DE', 'AT', 'NL']);
    const o = { id: id++, sentAt: at.replace(':00Z', ':20Z'), placedAt: at, shop, country: pick(ctry[shop]), customer: `${pick(names)} ${int(1000, 9999)}`, service: pick(['standard', 'standard', 'standard', 'express']), carrier: pick(['DPX', 'DPX', 'NLS', 'KRR']), ...(rnd() < 0.2 ? { coupon: pick(['SPRING10', 'WELCOME5', 'STAFF20']) } : {}), lines: Array.from({ length: int(1, 3) }, () => ({ ...pick(skus), quantity: int(1, 3) })) };
    out.push(o); all.push(o); if (rnd() < 0.04) out.push({ ...o, sentAt: at.replace(':00Z', ':55Z') });
  }
  writeFileSync(`${dest}/data/orders/${m}.ndjson`, out.map((o) => JSON.stringify(o)).join('\n') + '\n'); bank[m] = null;
}
const { totalsOf } = await import(`file:///${dest}/src/orders/totals.mjs`); const vat = { DE: 19, AT: 20, NL: 21 };
for (const m in bank) bank[m] = all.filter((o) => o.placedAt.startsWith(m)).reduce((x, o) => x + totalsOf(o, { vatPercent: vat[o.shop], freeShippingFromCents: 5000 }, now).gross, 0);
writeFileSync(`${dest}/data/bank.json`, JSON.stringify(bank, null, 1) + '\n');
const hms = (i) => `2026-06-30 ${String(7 + Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:${String(int(10, 59))}`;
const track = { DPX: () => `DPX${int(10000000000, 99999999999)}`, NLS: () => `N${int(10000000, 99999999)}S`, KRR: () => `KR-${int(1000, 9999)}-${int(10000, 99999)}` };
const box = all.slice(-190).map((o, i) => ({ at: hms(i), answer: `${o.carrier} order ${o.id} ${o.shop}>${o.country} label accepted ${track[o.carrier]()} in ${int(40, 900)} ms` }));
box[31].answer = `NLS order ${all.at(-159).id} no answer after 5000 ms, sent again, label accepted ${track.NLS()}`;
box[74].answer = `DPX order ${all.at(-116).id} label refused: reference 'DE-${all.at(-116).id}-SCHREIBER4417' has 22 characters, at most 17 are accepted`;
box[128].answer = `KRR order ${all.at(-62).id} no answer after 5000 ms, sent again, label accepted ${track.KRR()}`;
if (process.argv[3] === 'more') {
  const n = (i) => all.at(-190 + i).id, odd = (i, c, t) => { box[i].answer = `${c} order ${n(i)} ${t}`; };
  odd(9, 'KRR', `label accepted ${track.KRR()}, printed as A5, no A6 on this contract`); odd(22, 'NLS', `label refused: postcode '1099' is not in use any more`); odd(47, 'DPX', `label accepted ${track.DPX()}, pickup moved to the next tour`);
  odd(58, 'KRR', `label refused: weight 31.40 kg, at most 30 kg are accepted`); odd(90, 'DPX', `label accepted ${track.DPX()}, address corrected to 'Am Alten Hafen 12'`); odd(103, 'NLS', `label refused: phone number missing for IE`);
  odd(117, 'DPX', `label accepted ${track.DPX()}, second label for this parcel, first one cancelled`); odd(149, 'NLS', `label accepted ${track.NLS()}, delivery only with signature`); odd(171, 'DPX', `label refused: service express not offered on this route, at most 2 days`);
}
writeFileSync(`${dest}/var/outbox.json`, JSON.stringify(box));
const skip = { 38: [70412, 'Kassel'], 97: [70683, 'Linz'], 141: [70855, 'Venlo'] };
const ret = Array.from({ length: 175 }, (_, i) => { const o = pick(all); return skip[i] ? { number: skip[i][0], order: 39000 + i, depot: skip[i][1], known: false } : { number: 70200 + i * 4 + int(0, 3), order: o.id, depot: pick(['Kassel', 'Linz', 'Venlo']), known: true, sku: o.lines[0].sku, quantity: 1, state: pick(['unopened', 'opened', 'damaged']) }; });
for (const r of ret) if (r.known) while ([70412, 70683, 70855].includes(r.number)) r.number++;
if (process.argv[3] === 'more') for (const [i, t] of [[12, 'opened, no slip in the parcel'], [31, 'damaged, photo taken'], [55, 'unopened, wrong depot, sent on to Linz'], [73, 'opened, article not on this order'], [88, 'unopened, slip from another shop'], [119, 'damaged, box missing'], [133, 'opened, scanned twice, counted once'], [160, 'unopened, no slip in the parcel']]) ret[i].state = t;
writeFileSync(`${dest}/var/returns-incoming.json`, JSON.stringify(ret));
const git = (...a) => execFileSync('git', ['-C', dest, ...a], { env: { ...process.env, GIT_AUTHOR_DATE: '2026-06-30T09:00:00Z', GIT_COMMITTER_DATE: '2026-06-30T09:00:00Z' } });
git('init', '-q', '-b', 'main'); git('config', 'user.name', 'desk'); git('config', 'user.email', 'desk@example.com'); git('config', 'core.autocrlf', 'false');
git('add', 'package.json', 'README.md', '.gitignore', 'src', 'config'); git('commit', '-qm', 'Order handling for three shops'); git('add', 'tests'); git('commit', '-qm', 'Tests for totals, labels and stock'); git('add', '-A'); git('commit', '-qm', 'Tools for the month audit, outbox, returns and rates');
