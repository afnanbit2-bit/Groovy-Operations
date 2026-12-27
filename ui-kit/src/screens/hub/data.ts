// Made-up sample data for the Hub screen (phase 0: view only). No customer names, phone numbers, addresses or pay figures.
// A message is { id, a (sender key), t ('HH:MM'), ... }; day / sys rows are dividers. There is no "seen" state in Hub.
export type Voice = { len: string; secs: number; tr: string }
export type Photo = { kind: 'hoodie' | 'tee' | 'cargo' | 'jacket'; tone: string; ring?: boolean }
export type CM = {
  id: string; a: string; t: string; day?: string; x?: string; q?: string; voice?: Voice; ph?: Photo[]; file?: [string, string]
  order?: string; card?: string; r?: [string, string[]][]; fwd?: string; sys?: boolean; agent?: string
  // live data (logic/hub-data.js docToMsg): ms = server time, at = attachments metadata, ed = edited, st = 'sending' | 'failed', why = why it failed
  ms?: number; at?: Att[]; ed?: boolean; st?: 'sending' | 'failed'; why?: string
}
export type Att = { name: string; type: string; size: number; url: string; w?: number; h?: number }
export type Grp = { id: string; n: string; m: string[]; about: string; lastRead: string | null }
export type Person = { n: string; r: string; i: string }

export const PEOPLE: Record<string, Person> = {
  ammar: { n: 'Ammar', r: 'Owner', i: 'AS' }, afnan: { n: 'Afnan', r: 'Owner', i: 'AF' },
  daniyal: { n: 'Daniyal', r: 'Performance lead', i: 'DN' }, mustafa: { n: 'Mustafa', r: 'HR and Accounts', i: 'MU' },
  saim: { n: 'Saim', r: 'Designer', i: 'SM' }, sami: { n: 'Sami', r: 'CSR lead', i: 'SA' },
  arfat: { n: 'Arfat', r: 'Team member', i: 'AR' }, abdullah: { n: 'Abdullah', r: 'CSR', i: 'AB' },
  mamjad: { n: 'Mustafa Amjad', r: 'Support calls and Instagram', i: 'MA' }, umair: { n: 'Umair', r: 'Fulfilment lead', i: 'UM' },
  raees: { n: 'Raees', r: 'Store manager', i: 'RA' }, faizan: { n: 'Faizan', r: 'QC, packing desk', i: 'FZ' },
  haris: { n: 'Haris', r: 'QC leader', i: 'HR' },
}
// Any sign-in name works, not only the sample people: an unknown one shows as its capitalised name with initials.
const cap = (k: string) => k.charAt(0).toUpperCase() + k.slice(1)
export const isAgentKey = (k: string) => /^ag(\d|-)/.test(k)   // 'ag1' (sample) and 'ag-<person>' (a post of kind agent)
export const personOf = (k: string): Person => PEOPLE[k] ?? { n: cap(k.replace(/^ag-/, '')), r: '', i: cap(k.replace(/^ag-/, '')).slice(0, 2).toUpperCase() }
export const nm = (k?: string | null) => (k && (PEOPLE[k]?.n ?? cap(k))) || 'Nobody yet'
// short names for the header line and list previews; two people are called Mustafa, so the support one keeps an initial
export const FIRST: Record<string, string> = { ...Object.fromEntries(Object.entries(PEOPLE).map(([k, p]) => [k, p.n.split(' ')[0]])), mamjad: 'Mustafa A.' }

// lastRead = the last message that person had read: the "new messages" line sits just under it.
export const GROUPS: Grp[] = [
  { id: 'csr', n: 'CSR', m: ['sami', 'abdullah', 'mamjad'], about: 'Confirmation calls, Instagram and complaints', lastRead: 'c20' },
  { id: 'perf', n: 'Performance', m: ['daniyal', 'saim'], about: 'Ads, reels and creative', lastRead: null },
  { id: 'ops', n: 'Operations', m: ['umair', 'raees', 'arfat', 'faizan', 'haris'], about: 'Packing, QC and the courier run', lastRead: 'o5' },
  { id: 'own', n: 'Owners', m: ['ammar', 'afnan', 'mustafa'], about: 'Owners and leads only', lastRead: 'w2' },
]
export const HERE = ['sami', 'umair', 'faizan', 'mamjad', 'daniyal', 'haris']
export const HERE_NOTE: Record<string, string> = { sami: 'Confirming #48177', umair: 'On the floor', faizan: 'Printing tags', mamjad: 'On calls', daniyal: 'Reviewing ads', haris: 'QC, lot HD-0412' }

const R = (e: string, ...w: string[]): [string, string[]] => [e, w]
export const CONV: Record<string, CM[]> = {
  csr: [
    { id: 'd1', a: '', t: '', day: 'Yesterday' },
    { id: 'c1', a: 'sami', t: '18:40', x: 'Aaj ke confirm calls ho gaye? Mere paas 4 pending hain' },
    { id: 'c2', a: 'abdullah', t: '18:42', x: '3 ho gaye bhai. Ek ka number band aa raha hai aur #48102 ka address adhoora hai' },
    { id: 'c3', a: 'abdullah', t: '18:42', x: 'Address wale ko message kar dun?' },
    { id: 'c4', a: 'sami', t: '18:44', q: 'c3', x: 'Haan kar do, kal subah dobara call karte hain', r: [R('👍', 'abdullah', 'mamjad')] },
    { id: 'c5', a: 'mamjad', t: '18:55', voice: { len: '0:14', secs: 14, tr: 'Instagram pe do log size chart puch rahe the, maine link bhej diya hai.' } },
    { id: 'c6', a: 'sami', t: '19:01', q: 'c5', x: 'Shukriya Mustafa 🙏' },
    { id: 'd2', a: '', t: '', day: 'Today' },
    { id: 'c7', a: 'ag1', t: '09:05', sys: true, card: 'c10' },
    { id: 'c8', a: 'sami', t: '09:12', x: 'Morning! Aaj 6 orders ko call karni hai. Pehle teen main leta hun, baqi Abdullah.', r: [R('👍', 'abdullah', 'mamjad', 'ammar'), R('🙌', 'abdullah')] },
    { id: 'c9', a: 'abdullah', t: '09:14', x: 'Theek hai. Main #48102 se start karta hun' },
    { id: 'c10', a: 'mamjad', t: '09:31', x: 'Instagram pe 9 DMs hain, zyada tar size ke sawal. Size chart story pe laga dun?' },
    { id: 'c11', a: 'sami', t: '09:33', q: 'c10', x: 'Haan laga do, highlight mein bhi daal dena', r: [R('👌', 'mamjad')] },
    { id: 'c12', a: 'ag1', agent: 'Ops agent, asked by Afnan', t: '09:41', x: 'Read 3 messages. #48177 ka pehla call connect nahi hua, dobara try karna hai. Card CSR group ko de diya.', card: 'c1' },
    { id: 'c13', a: 'sami', t: '10:02', ph: [{ kind: 'hoodie', tone: 'black', ring: true }], x: 'Complaint aya hai, zip toot gaya hai. Kya karein?' },
    { id: 'c14', a: 'sami', t: '10:02', x: 'Lot HD-0398 ka hi lag raha hai' },
    { id: 'c15', a: 'abdullah', t: '10:05', x: 'Is lot ka pehle bhi aya tha. QC ko batana chahiye' },
    { id: 'c16', a: 'ag1', agent: 'Ops agent, asked by Afnan', t: '10:10', q: 'c13', x: 'PO-2446 lot 3 pe QC ka card pehle se khula hai (Haris). Isko wahan jod diya.', card: 'c2' },
    { id: 'c17', a: 'sami', t: '10:14', x: 'Isko exchange de dete hain. Order dekho', order: '48190' },
    { id: 'c18', a: 'mamjad', t: '10:20', voice: { len: '0:23', secs: 23, tr: 'Customer ko bol diya hai exchange ke liye ready hai, delivery paanch baje ke baad chahiye.' } },
    { id: 'c19', a: 'abdullah', t: '10:22', x: 'Zabardast 👏', r: [R('🔥', 'sami')] },
    { id: 'c20', a: 'sami', t: '14:30', x: 'Naye joiners ke liye confirmation call ka script', file: ['confirmation-script.pdf', 'PDF, 84 KB'], fwd: 'Forwarded from Owners' },
    { id: 'c21', a: 'abdullah', t: '14:40', x: 'Script mil gaya, shukriya' },
    { id: 'c22', a: 'sami', t: '15:10', x: 'Lunch se pehle 12 confirm ho gaye ✔', r: [R('🔥', 'abdullah', 'ammar')] },
    { id: 'c23', a: 'ammar', t: '15:22', x: 'Great work. Exchange wale ko pehle bata dena delivery after 5 pm hai' },
  ],
  perf: [
    { id: 'd3', a: '', t: '', day: 'Today' },
    { id: 'p1', a: 'daniyal', t: '10:15', x: 'Reel hook v3 ready hai. Pehle 3 second mein hoodie close-up' },
    { id: 'p2', a: 'saim', t: '10:18', ph: [{ kind: 'hoodie', tone: 'navy' }, { kind: 'tee', tone: 'white' }], x: 'Thumbnail options' },
    { id: 'p3', a: 'saim', t: '10:18', x: 'Left wala mujhe zyada pasand hai' },
    { id: 'p4', a: 'daniyal', t: '10:21', q: 'p3', x: 'Agree. Left wala chalate hain, caption short rakho' },
    { id: 'p5', a: 'ammar', t: '10:40', x: 'Eid drop ke liye teaser kab tak?' },
    { id: 'p6', a: 'daniyal', t: '10:44', voice: { len: '0:31', secs: 31, tr: 'Kal shaam tak teaser ready, Sunday ko main reel nikalte hain.' } },
    { id: 'p7', a: 'ammar', t: '10:46', x: 'Perfect 🙌', r: [R('👍', 'daniyal', 'saim')] },
  ],
  ops: [
    { id: 'd4', a: '', t: '', day: 'Today' },
    { id: 'o1', a: 'faizan', t: '08:50', x: 'Eid batch ke tags kal tak print ho jayenge. Sticker roll kam hai, naya mangwana hai?' },
    { id: 'o2', a: 'raees', t: '08:55', q: 'o1', x: 'Roll aaj shaam tak aa jayega, maine order kar diya hai', r: [R('👍', 'faizan', 'umair')] },
    { id: 'o3', a: 'umair', t: '09:30', ph: [{ kind: 'hoodie', tone: 'black' }, { kind: 'tee', tone: 'white' }], x: 'Aaj ki pehli batch pack ho gayi' },
    { id: 'o4', a: 'umair', t: '09:30', x: 'Courier pickup 4 baje hai' },
    { id: 'o5', a: 'haris', t: '10:10', voice: { len: '0:19', secs: 19, tr: 'Zip wale lot ke 7 piece alag rakhe hain, QC ka card khol diya hai.' }, card: 'c2' },
    { id: 'o6', a: 'arfat', t: '13:15', x: 'Mujhe bhi dekhna hai, main aa raha hun' },
    { id: 'o7', a: 'ag1', agent: 'Ops agent, asked by Afnan', t: '14:00', x: 'Trade Unleashed aur Shopify mein #48190 ka status alag hai. Card bana diya.', card: 'c3' },
  ],
  own: [
    { id: 'd5', a: '', t: '', day: 'Today' },
    { id: 'w1', a: 'afnan', t: '09:00', x: 'PO tag ka sticker decide karna hai: QR ya PO code?' },
    { id: 'w2', a: 'ammar', t: '09:12', q: 'w1', x: 'Pehle Faizan se pooch lo tag pe space kitna hai' },
    { id: 'w3', a: 'mustafa', t: '09:20', x: 'Jan payroll ka check Afnan karega, main prepare kar raha hun' },
    { id: 'w4', a: 'afnan', t: '09:22', q: 'w3', x: 'Ok 👍' },
    { id: 'w5', a: 'mustafa', t: '15:05', x: 'Hub ka look aaj final karte hain?', r: [R('🙌', 'afnan')] },
  ],
}
export const REPLIES: Record<string, [string, string][]> = {
  csr: [['sami', 'Theek hai 👍'], ['abdullah', 'Done, dekhta hun'], ['sami', 'Samajh gaya, abhi karta hun']],
  perf: [['daniyal', 'Noted, kal tak kar dete hain'], ['saim', 'Theek hai 👌']],
  ops: [['umair', 'Ji, ho jayega'], ['raees', 'Okay, main dekh leta hun'], ['haris', 'Samajh gaya']],
  own: [['mustafa', 'Theek hai, dekhta hun'], ['ammar', 'Ok 👍']],
}

// Order and card previews. State: cleared (green), pending (yellow), idle = not started (grey). Never red.
export type Tone = 'cleared' | 'pending' | 'idle'
export const ORDERS: Record<string, { id: string; kind: string; items: string; word: string; tone: Tone }> = {
  '48213': { id: '48213', kind: 'COD', items: 'Hoodie black L, tee white M', word: 'Packing', tone: 'pending' },
  '48190': { id: '48190', kind: 'Exchange', items: 'Hoodie navy XL', word: 'To hand over', tone: 'pending' },
  '48177': { id: '48177', kind: 'COD', items: 'Cargo grey 32', word: 'Confirming', tone: 'idle' },
}
export const CARDS: Record<string, { id: string; src: string; t: string; who: string; ref: string; word: string; tone: Tone }> = {
  c1: { id: 'c1', src: 'CSR', t: 'Call back #48177', who: 'sami', ref: '#48177', word: 'Pending', tone: 'pending' },
  c2: { id: 'c2', src: 'QC', t: 'Zip failures on lot HD-0398', who: 'haris', ref: 'PO-2446', word: 'Pending', tone: 'pending' },
  c3: { id: 'c3', src: 'Ops agent', t: 'Status differs between Trade Unleashed and Shopify', who: 'umair', ref: '#48190', word: 'Not started', tone: 'idle' },
  c10: { id: 'c10', src: 'CSR', t: 'Six confirmation calls for today', who: 'sami', ref: 'Today', word: 'Cleared', tone: 'cleared' },
}

// ---- Today (made up). The clock of the sample day: Saturday, 15:41. Order numbers and counts are invented. ----
export const DEMO_NOW = { min: 15 * 60 + 41, label: 'Sat 26 Dec, 15:41 Karachi', packedAt: '14:10' }
export type TodayCol = { k: string; n: string; o: string; c: number; t: string; passed: number; g: string; orders: string[] }
export const TODAY_COLS: TodayCol[] = [
  { k: 'confirm', n: 'Confirm', o: 'sami', c: 12, t: 'Ideal 4 working hours', passed: 2, g: 'csr', orders: ['48177', '48102', '48061'] },
  { k: 'pack', n: 'Pick and pack', o: 'umair', c: 38, t: 'Ideal 13:00', passed: 1, g: 'ops', orders: ['48213', '48190', '47955'] },
  { k: 'book', n: 'Book', o: 'umair', c: 9, t: 'Ideal 16:00', passed: 3, g: 'ops', orders: ['48044', '48031'] },
  { k: 'hand', n: 'Hand to courier', o: 'umair', c: 41, t: 'Same day', passed: 0, g: 'ops', orders: ['47988', '47971', '47950'] },
  { k: 'out', n: 'On the way', o: '', c: 27, t: 'Courier feed, every 15 min', passed: 0, g: 'own', orders: ['47902', '47889'] },
]
export const ORDER_LINE: Record<string, string> = {
  '48177': 'Cargo grey 32', '48102': 'Jacket olive M', '48061': 'Tee white L', '48213': 'Hoodie black L', '48190': 'Hoodie navy XL', '47955': 'Hoodie black M',
  '48044': 'Tee white S', '48031': 'Cargo grey 30', '47988': 'Hoodie navy L', '47971': 'Jacket olive L', '47950': 'Tee white M', '47902': 'Hoodie black XL', '47889': 'Cargo grey 34',
}
export const WINS: { k: string; t: string }[] = [
  { k: 'umair', t: 'Packed 41 parcels, a Saturday best' },
  { k: 'haris', t: 'Cleared the zip-fault lot with QC' },
  { k: 'sami', t: 'Confirmed 12 orders before lunch' },
]
export const NEEDS_YES = {
  q: 'Faizan asked to join \u201cPO tag code on every Eid batch\u201d. Accept the setup?',
  choices: [
    { v: 'yes', t: 'Yes, go ahead', d: 'He gets the cards today' },
    { v: 'date', t: 'Change the date first', d: 'Currently 10 Jan' },
    { v: 'no', t: 'Not now', d: 'It stays in Objectives' },
  ],
}
export const TODAY_CARDS = ['c1', 'c2', 'c3']

export const firstOf = (k: string) => FIRST[k] ?? cap(k)
// small written line under a group's name (only the four sample groups have one; real groups carry only a name and members)
export const ABOUT: Record<string, string> = Object.fromEntries(GROUPS.map((g) => [g.id, g.about]))
