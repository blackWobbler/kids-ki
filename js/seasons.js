// Seasonal sidebar motif: one cut-out object per month, plus holiday overrides.
// Pure date logic, no DOM. All dates are local calendar days.

const MONTHS = [
  '01-january', '02-february', '03-march', '04-april', '05-may', '06-june',
  '07-july', '08-august', '09-september', '10-october', '11-november', '12-december',
];

// File names as delivered (note the spelling "carneval").
export const HOLIDAYS = Object.freeze({
  newYear: 'newyear',
  christmas: 'christmas',
  birthday: 'birthday',
  nikolaus: 'nikolaus',
  stMartin: 'st-martin',
  halloween: 'halloween',
  mothersDay: 'mothersday',
  syttendeMai: 'syttende-mai',
  advent: ['advent-1', 'advent-2', 'advent-3', 'advent-4'],
  carnival: 'carneval',
  easter: 'easter',
});

// German occasion labels for the sidebar tooltip, keyed by motif key.
export const SEASON_LABELS = Object.freeze({
  newyear: 'Guten Rutsch und frohes neues Jahr!',
  christmas: 'Frohe Weihnachten!',
  birthday: 'Alles Gute zum Geburtstag!',
  nikolaus: 'Nikolaus',
  'st-martin': 'St. Martin',
  halloween: 'Halloween',
  mothersday: 'Muttertag',
  'syttende-mai': 'Syttende Mai (17. Mai)',
  'advent-1': '1. Advent',
  'advent-2': '2. Advent',
  'advent-3': '3. Advent',
  'advent-4': '4. Advent',
  carneval: 'Karneval',
  easter: 'Frohe Ostern!',
  '01-january': 'Januar',
  '02-february': 'Februar',
  '03-march': 'März',
  '04-april': 'April',
  '05-may': 'Mai',
  '06-june': 'Juni',
  '07-july': 'Juli',
  '08-august': 'August',
  '09-september': 'September',
  '10-october': 'Oktober',
  '11-november': 'November',
  '12-december': 'Dezember',
});

/** German occasion label for a motif key, or '' if unknown. */
export function seasonLabel(key) {
  return SEASON_LABELS[key] || '';
}

export const SEASON_DIR = 'assets/seasons/';

const DAY_MS = 86400000;

/** Day number independent of time of day and DST. */
function dayNumber(y, m, d) {
  return Math.round(Date.UTC(y, m, d) / DAY_MS);
}

/** Easter Sunday (anonymous Gregorian algorithm, Meeus/Jones/Butcher) as a local Date. */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** First Sunday of Advent: four Sundays before Christmas (between Nov 27 and Dec 3). */
export function firstAdvent(year) {
  const dec24 = new Date(year, 11, 24);
  // Fourth Advent is the last Sunday on or before Dec 24.
  return new Date(year, 11, 24 - dec24.getDay() - 21);
}

/** Mother's Day (Germany): second Sunday in May, as day of month. */
export function mothersDay(year) {
  const may1 = new Date(year, 4, 1).getDay();
  return 1 + ((7 - may1) % 7) + 7;
}

/** True if `birthDate` (YYYY-MM-DD) has its birthday on this day. Feb 29 counts on Feb 28 in other years. */
function isBirthday(birthDate, y, mo, day) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(birthDate || ''));
  if (!m) return false;
  const bm = Number(m[1]) - 1;
  let bd = Number(m[2]);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  if (bm === 1 && bd === 29 && !leap) bd = 28;
  return bm === mo && bd === day;
}

/**
 * Motif key (file name without extension) for a date.
 * Priority: New Year > Christmas > birthday > single-day holidays > Advent > carnival/Easter > month.
 */
export function seasonFor(date = new Date(), { birthDate } = {}) {
  const y = date.getFullYear();
  const mo = date.getMonth();
  const day = date.getDate();
  const today = dayNumber(y, mo, day);

  if ((mo === 11 && day === 31) || (mo === 0 && day === 1)) return HOLIDAYS.newYear;
  if (mo === 11 && day >= 24 && day <= 26) return HOLIDAYS.christmas;
  if (isBirthday(birthDate, y, mo, day)) return HOLIDAYS.birthday;
  if (mo === 11 && day === 6) return HOLIDAYS.nikolaus;
  if (mo === 10 && day >= 8 && day <= 12) return HOLIDAYS.stMartin;
  if (mo === 9 && day >= 25) return HOLIDAYS.halloween;
  if (mo === 4 && day === mothersDay(y)) return HOLIDAYS.mothersDay;
  if (mo === 4 && day === 17) return HOLIDAYS.syttendeMai;

  // Each Advent Sunday until the Saturday before the next; the 4th until Dec 23.
  // Dec 27-30 falls through to the December picture.
  const adv = firstAdvent(y);
  const a1 = dayNumber(y, adv.getMonth(), adv.getDate());
  if (mo >= 10 && today >= a1 && today <= dayNumber(y, 11, 23)) {
    return HOLIDAYS.advent[Math.min(3, Math.floor((today - a1) / 7))];
  }

  const e = easterSunday(y);
  const easter = dayNumber(y, e.getMonth(), e.getDate());
  // Weiberfastnacht (Easter -52) to Ash Wednesday (Easter -46).
  if (today >= easter - 52 && today <= easter - 46) return HOLIDAYS.carnival;
  // Two weeks before to one week after Easter Sunday.
  if (today >= easter - 14 && today <= easter + 7) return HOLIDAYS.easter;

  return MONTHS[mo];
}

/** Relative URL of the motif for a date. `dark` picks the night variant. */
export function seasonImage(date = new Date(), opts = {}) {
  const dir = opts.dark ? 'dark/' : 'light/';
  return SEASON_DIR + dir + seasonFor(date, opts) + '.webp';
}
