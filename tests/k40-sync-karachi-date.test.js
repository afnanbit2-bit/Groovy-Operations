/* ───────────────────────────────────────────────────────────
   attendance-sync/sync.js files a punch under its KARACHI day (Dec 2026).

   node-adodb hands CHECKTIME over as a JSON "…Z" string (JScript Date.toJSON), so new Date(row.CHECKTIME) is a
   true instant. dt.toISOString() named the UTC day, so a punch at 00:00-04:59 Karachi (UTC+5, no DST) was filed
   under the PREVIOUS date. karachiDate() fixes it, and must not depend on the sync PC's own time zone.
   sync.js starts the sync loop and needs ADODB when required, so this test lifts karachiDate out of the source.
   Run under other zones too:  TZ=UTC / TZ=Asia/Karachi / TZ=America/Los_Angeles node tests/run.js k40-sync
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');

module.exports=async function(){
  const s=suite('k40-sync-karachi-date');
  const src=fs.readFileSync(path.join(__dirname,'..','attendance-sync','sync.js'),'utf8');
  const m=src.match(/function karachiDate\(d\) \{[\s\S]*?\n\}\n/);
  s.ok('karachiDate is defined in sync.js',!!m);
  if(!m)return s.done?s.done():s;
  const karachiDate=vm.runInNewContext('(function(){'+m[0]+';return karachiDate;})()',{Intl,Date,isNaN});

  s.section('boundary instants (PKT = UTC+5)');
  [['2026-12-17T18:59:00Z','2026-12-17','23:59 PKT 17 Dec'],
   ['2026-12-17T19:00:00Z','2026-12-18','00:00 PKT 18 Dec (was filed on 17th)'],
   ['2026-12-17T23:59:00Z','2026-12-18','04:59 PKT 18 Dec (was filed on 17th)'],
   ['2026-12-18T00:00:00Z','2026-12-18','05:00 PKT 18 Dec'],
   ['2026-12-31T19:00:00Z','2027-01-01','year rollover 00:00 PKT'],
   ['2026-11-30T20:00:00Z','2026-12-01','month rollover 01:00 PKT']
  ].forEach(([iso,want,why])=>s.eq(why,karachiDate(new Date(iso)),want));

  s.section('input shapes');
  s.eq('ISO string input (what node-adodb returns)',karachiDate('2026-12-17T21:30:00Z'),'2026-12-18');
  s.eq('invalid date gives null',karachiDate('nope'),null);
  s.ok('the old UTC derivation really was wrong for 02:30 PKT',new Date('2026-12-17T21:30:00Z').toISOString().split('T')[0]==='2026-12-17');
  s.ok('sync.js no longer derives a date with toISOString',!/dt\.toISOString\(\)\.split/.test(src));
  s.ok('today and date both use karachiDate',/const today = karachiDate\(new Date\(\)\)/.test(src)&&/const date = karachiDate\(dt\)/.test(src));
  s.note&&s.note('process TZ='+(process.env.TZ||'(unset)'));
  return s.done?s.done():s;
};
