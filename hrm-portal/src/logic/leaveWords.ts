// The leave rules in plain words, for the worker (My leave and Home). Built from the LIVE settings (the worker-readable copy hrm_policy_public/leave), never typed numbers.
// English, and Urdu (a DRAFT from the approved mock, not yet reviewed by a native speaker: flagged in the PR). Pure: no store, no clock beyond the day passed in.
import { AUTO_ORDER, annualStart, leaveYearRange, leaveYearOf, type LeavePolicy, type LeaveType } from './leave'

export type Lang = 'en' | 'ur'
export interface RuleRow {
  /** icon name (Icon.vue) */
  ico: string
  h: string
  p: string[]
}
export interface RuleWords {
  title: string
  intro: string
  year: string
  days: string
  rulesH: string
  perYear: string
  tn: Record<LeaveType, string>
  tx: Record<LeaveType, string>
  /** When Annual leave has not started for this person: the one line with their start date (the Annual tile is then not shown); '' otherwise. */
  annualLine: string
  rows: RuleRow[]
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONF = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const URDU_MONTHS = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر']
export const URDU_TYPE: Record<LeaveType, string> = { annual: 'سالانہ چھٹی', casual: 'اتفاقیہ چھٹی', sick: 'بیماری کی چھٹی' }
const EN_TYPE: Record<LeaveType, string> = { annual: 'Annual', casual: 'Casual', sick: 'Sick' }

/** "1 Jan 2027" / "1 جنوری 2027" */
export function dayWords(iso: string, lang: Lang = 'en'): string {
  return +iso.slice(8, 10) + ' ' + (lang === 'ur' ? URDU_MONTHS : MON)[+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4)
}
/** "1 January 2027" */
export const dayLong = (iso: string) => +iso.slice(8, 10) + ' ' + MONF[+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4)
export function daysWords(n: number, lang: Lang = 'en'): string {
  const s = String(Math.round(n * 2) / 2)
  return lang === 'ur' ? s + ' دن' : s + (n === 1 ? ' day' : ' days')
}

/** What "now" means for the year line: the leave year that holds `today`, or the first one when leave has not opened. */
export function yearOfWords(pol: LeavePolicy, today: string): { from: string; to: string } {
  const base = pol.from && today < pol.from ? pol.from : today
  return leaveYearRange(leaveYearOf(base, pol.yearStart), pol.yearStart)
}

export function ruleWords(pol: LeavePolicy, lang: Lang, today: string, join = ''): RuleWords {
  const A = pol.allowance
  const y = yearOfWords(pol, today)
  const auto = pol.autoDeduct
  const aStart = annualStart(pol, join)
  const held = !!aStart && today < aStart && !!A.annual
  const am = pol.annualAfter
  const names = AUTO_ORDER.filter((t) => t !== 'annual' || !held).map((t) => (lang === 'ur' ? URDU_TYPE[t] : EN_TYPE[t]))
  const cap = pol.halfDayMonthlyCap
  const full = pol.halfDayValue === 1
  if (lang === 'en') {
    return {
      title: 'How leave works at GRVY',
      intro: 'Leave is paid time off. This is what you get and how it works. The numbers here are the company leave rules.',
      year: 'Your leave year runs from ' + dayWords(y.from) + ' to ' + dayWords(y.to) + '.',
      days: 'Your days a year',
      rulesH: 'The rules',
      perYear: 'days a year',
      tn: { annual: 'Annual leave', casual: 'Casual leave', sick: 'Sick leave' },
      annualLine: held ? 'Annual leave starts on ' + dayWords(aStart) + ', after ' + am + (am === 1 ? ' month' : ' months') + ' of service.' : '',
      tx: {
        annual: A.annual ? 'For rest, travel and time with family.' : 'Not available.',
        casual: A.casual ? 'For small things that come up, like a family errand or a bank visit.' : 'Not available.',
        sick: A.sick ? 'For when you are ill. Only by request, it is never taken for you.' : 'Not available.',
      },
      rows: [
        ...(A.annual && am > 0
          ? [
              {
                ico: 'cal',
                h: 'When Annual leave starts',
                p: held
                  ? ['Annual leave starts after ' + am + (am === 1 ? ' month' : ' months') + ' of continuous service. Yours starts on ' + dayWords(aStart) + '.', 'Casual and Sick leave are available from your first day.' + (auto ? ' Until Annual starts, an absence with no request comes off Casual first.' : '')]
                  : ['Annual leave starts after ' + am + (am === 1 ? ' month' : ' months') + ' of continuous service. You have passed this, so Annual leave is open to you. Casual and Sick leave are available from your first day.'],
              },
            ]
          : []),
        { ico: 'half', h: 'Half-days', p: [cap ? 'A half-day counts as ' + (full ? '1 full day' : 'half a day') + '. You can take ' + (cap === 1 ? 'only 1 half-day a month' : cap + ' half-days a month') + '.' : 'Half-days are not available.'] },
        { ico: 'coins', h: 'No unpaid leave', p: ['GRVY has no unpaid leave. When your paid days are finished, a day off is an absence.'] },
        {
          ico: 'alert',
          h: 'If you are absent and sent no request',
          p: auto
            ? [
                'You do not need to do anything. 1 day comes off ' + names[0] + '. ' + (names[1] ? 'When ' + names[0] + ' is finished, it comes off ' + names[1] + '. When both are finished' : 'When ' + names[0] + ' is finished') + ', the day is an absence and the pay for that day is cut.',
                'Sick leave is only by request. If you send a request first and it is approved, the days come off the type you chose.',
                'If an absence was taken by mistake, ask Ammar, Afnan or Mustafa. They can reverse it and the day goes back to your leave.',
              ]
            : ['The day is an absence and the pay for that day is cut. No leave day is used.', 'If you send a request first and it is approved, the days come off the type you chose.'],
        },
        { ico: 'cal', h: 'Sundays and holidays', p: ['Sundays and approved holidays are normal days off. They never count as leave, even in the middle of a request.'] },
        { ico: 'clock', h: 'At the end of the year', p: ['Unused days do not carry over to next year.'] },
      ],
    }
  }
  return {
    title: 'GRVY میں چھٹی کیسے کام کرتی ہے',
    intro: 'چھٹی تنخواہ کے ساتھ آرام کا حق ہے۔ یہاں بتایا گیا ہے کہ آپ کو کتنی چھٹیاں ملتی ہیں اور یہ کیسے کام کرتی ہیں۔ یہ دن کمپنی کے چھٹی کے اصولوں کے مطابق ہیں۔',
    year: 'آپ کا چھٹی کا سال ' + dayWords(y.from, 'ur') + ' سے ' + dayWords(y.to, 'ur') + ' تک ہے۔',
    days: 'آپ کی سالانہ چھٹیاں',
    rulesH: 'اصول',
    perYear: 'دن ہر سال',
    tn: URDU_TYPE,
    annualLine: held ? 'سالانہ چھٹی ' + dayWords(aStart, 'ur') + ' سے شروع ہوگی، ' + am + ' مہینے کی ملازمت کے بعد۔' : '',
    tx: {
      annual: A.annual ? 'آرام، سفر اور گھر والوں کے ساتھ وقت کے لیے۔' : 'دستیاب نہیں۔',
      casual: A.casual ? 'چھوٹے اچانک کاموں کے لیے، جیسے گھر کا کوئی کام یا بینک جانا۔' : 'دستیاب نہیں۔',
      sick: A.sick ? 'بیماری کے لیے۔ صرف آپ کی درخواست پر، یہ خود بخود نہیں کٹتی۔' : 'دستیاب نہیں۔',
    },
    rows: [
      ...(A.annual && am > 0
        ? [
            {
              ico: 'cal',
              h: 'سالانہ چھٹی کب شروع ہوتی ہے',
              p: held
                ? ['سالانہ چھٹی ' + am + ' مہینے مسلسل ملازمت کے بعد شروع ہوتی ہے۔ آپ کی سالانہ چھٹی ' + dayWords(aStart, 'ur') + ' سے شروع ہوگی۔', 'اتفاقیہ اور بیماری کی چھٹی پہلے دن سے ملتی ہے۔' + (auto ? ' جب تک سالانہ چھٹی شروع نہیں ہوتی، درخواست کے بغیر غیر حاضری پہلے اتفاقیہ چھٹی میں سے کٹتی ہے۔' : '')]
                : ['سالانہ چھٹی ' + am + ' مہینے مسلسل ملازمت کے بعد شروع ہوتی ہے۔ آپ یہ مدت پوری کر چکے ہیں، اس لیے سالانہ چھٹی آپ کے لیے کھلی ہے۔ اتفاقیہ اور بیماری کی چھٹی پہلے دن سے ملتی ہے۔'],
            },
          ]
        : []),
      { ico: 'half', h: 'آدھے دن کی چھٹی', p: [cap ? 'آدھے دن کی چھٹی ' + (full ? 'پورا 1 دن' : 'آدھا دن') + ' گنی جاتی ہے۔ ایک مہینے میں ' + (cap === 1 ? 'صرف 1' : cap) + ' آدھے دن کی چھٹی لی جا سکتی ہے۔' : 'آدھے دن کی چھٹی دستیاب نہیں۔'] },
      { ico: 'coins', h: 'بغیر تنخواہ چھٹی نہیں', p: ['GRVY میں بغیر تنخواہ کی چھٹی نہیں ہوتی۔ جب آپ کی چھٹیاں ختم ہو جائیں تو چھٹی کا دن غیر حاضری شمار ہوتا ہے۔'] },
      {
        ico: 'alert',
        h: 'اگر آپ غیر حاضر ہوں اور درخواست نہ دی ہو',
        p: auto
          ? [
              'آپ کو کچھ کرنے کی ضرورت نہیں۔ ہر ایسے دن کے بدلے 1 دن ' + names[0] + ' میں سے کٹتا ہے۔ ' + (names[1] ? names[0] + ' ختم ہو جائے تو ' + names[1] + ' میں سے کٹتا ہے۔ دونوں ختم ہو جائیں تو' : names[0] + ' ختم ہو جائے تو') + ' وہ دن غیر حاضری شمار ہوتا ہے اور اس دن کی تنخواہ کٹتی ہے۔',
              'بیماری کی چھٹی صرف درخواست پر ملتی ہے۔ اگر آپ پہلے درخواست دیں اور وہ منظور ہو جائے تو دن اسی چھٹی میں سے کٹتے ہیں جو آپ نے چُنی۔',
              'اگر کوئی غیر حاضری غلطی سے لگ گئی ہو تو اپنے منظور کنندہ سے کہیں۔ وہ اسے واپس کر سکتے ہیں اور دن آپ کی چھٹی میں واپس آ جاتا ہے۔',
            ]
          : ['وہ دن غیر حاضری شمار ہوتا ہے اور اس دن کی تنخواہ کٹتی ہے۔ آپ کی چھٹیوں میں سے کوئی دن نہیں کٹتا۔', 'اگر آپ پہلے درخواست دیں اور وہ منظور ہو جائے تو دن اسی چھٹی میں سے کٹتے ہیں جو آپ نے چُنی۔'],
      },
      { ico: 'cal', h: 'اتوار اور تعطیلات', p: ['اتوار اور منظور شدہ تعطیلات عام چھٹی کے دن ہیں۔ یہ آپ کی چھٹیوں میں شمار نہیں ہوتے، چاہے آپ کی درخواست کے بیچ میں آئیں۔'] },
      { ico: 'clock', h: 'سال کے آخر میں', p: ['جو چھٹیاں بچ جائیں وہ اگلے سال میں شامل نہیں ہوتیں۔'] },
    ],
  }
}

/** The one-line rule for Home: "No unpaid leave. If you are absent without a request, 1 day comes off Annual, then Casual." */
export function homeRule(pol: LeavePolicy, annualHeld = false): string {
  return pol.autoDeduct ? 'No unpaid leave. If you are absent without a request, 1 day comes off ' + (annualHeld ? 'Casual.' : 'Annual, then Casual.') : 'No unpaid leave. An absence without a request is cut from pay.'
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** "Tue 14 Dec" */
export const dayShort = (iso: string) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()] + ' ' + +iso.slice(8, 10) + ' ' + MON[+iso.slice(5, 7) - 1]

/** Why a day was (or was not) taken from leave, in the worker's words. `left` = which types still had days (names), empty when nothing was left. */
export function autoReason(e: { d: string; taken: Array<{ type: LeaveType; days: number }>; reversed: boolean; reason?: string; reversedBy?: string; backOn?: LeaveType | '' }, pol: LeavePolicy): string {
  if (e.reversed) return 'Reversed' + (e.reversedBy ? ' by ' + e.reversedBy : '') + (e.reason ? ', ' + e.reason : '') + '.' + (e.backOn ? ' The day is back on ' + EN_TYPE[e.backOn] + '.' : '')
  const w = 'Absent on ' + dayShort(e.d) + ', no request'
  if (e.taken.length) return w + ', ' + e.taken.reduce((a, t) => a + t.days, 0) + ' ' + EN_TYPE[e.taken[0].type] + ' day' + (e.taken.reduce((a, t) => a + t.days, 0) === 1 ? '' : 's') + ' used'
  return w + ', no ' + AUTO_ORDER.map((t) => EN_TYPE[t]).join(' or ') + ' left. Pay cut for that day.'
}
