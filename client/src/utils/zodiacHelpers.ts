// client/src/utils/zodiacHelpers.ts
import type { Language } from '../i18n/translations';

export interface ZodiacMeta {
  id: string;
  zhCN: string;
  zhTW: string;
  enUS: string;
  icon: string;
  color: string;
  range: string;
}

export const ZODIAC_LIST: ZodiacMeta[] = [
  { id: 'aries', zhCN: '白羊座', zhTW: '牡羊座', enUS: 'Aries', icon: '♈', color: 'from-rose-400 to-orange-500', range: '03.21–04.19' },
  { id: 'taurus', zhCN: '金牛座', zhTW: '金牛座', enUS: 'Taurus', icon: '♉', color: 'from-amber-500 to-yellow-600', range: '04.20–05.20' },
  { id: 'gemini', zhCN: '双子座', zhTW: '雙子座', enUS: 'Gemini', icon: '♊', color: 'from-emerald-400 to-teal-500', range: '05.21–06.21' },
  { id: 'cancer', zhCN: '巨蟹座', zhTW: '巨蟹座', enUS: 'Cancer', icon: '♋', color: 'from-sky-400 to-slate-500', range: '06.22–07.22' },
  { id: 'leo', zhCN: '狮子座', zhTW: '獅子座', enUS: 'Leo', icon: '♌', color: 'from-orange-400 to-red-500', range: '07.23–08.22' },
  { id: 'virgo', zhCN: '处女座', zhTW: '處女座', enUS: 'Virgo', icon: '♍', color: 'from-teal-400 to-emerald-600', range: '08.23–09.22' },
  { id: 'libra', zhCN: '天秤座', zhTW: '天秤座', enUS: 'Libra', icon: '♎', color: 'from-pink-400 to-rose-500', range: '09.23–10.23' },
  { id: 'scorpio', zhCN: '天蝎座', zhTW: '天蠍座', enUS: 'Scorpio', icon: '♏', color: 'from-indigo-500 to-violet-600', range: '10.24–11.22' },
  { id: 'sagittarius', zhCN: '射手座', zhTW: '射手座', enUS: 'Sagittarius', icon: '♐', color: 'from-sky-500 to-indigo-500', range: '11.23–12.21' },
  { id: 'capricorn', zhCN: '摩羯座', zhTW: '摩羯座', enUS: 'Capricorn', icon: '♑', color: 'from-slate-500 to-slate-700', range: '12.22–01.19' },
  { id: 'aquarius', zhCN: '水瓶座', zhTW: '水瓶座', enUS: 'Aquarius', icon: '♒', color: 'from-cyan-400 to-sky-500', range: '01.20–02.18' },
  { id: 'pisces', zhCN: '双鱼座', zhTW: '雙魚座', enUS: 'Pisces', icon: '♓', color: 'from-blue-400 to-indigo-400', range: '02.19–03.20' },
];

export function formatLocalDateISO(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateISO(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : new Date(value.getFullYear(), value.getMonth(), value.getDate(), 12, 0, 0);
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const parsed = new Date(year, month, day, 12, 0, 0);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0);
}

export function getZodiacByDate(value: Date | string | null | undefined): ZodiacMeta | null {
  const date = parseLocalDateISO(value);
  if (!date) return null;
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return ZODIAC_LIST[0];
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return ZODIAC_LIST[1];
  if ((month === 5 && day >= 21) || (month === 6 && day <= 21)) return ZODIAC_LIST[2];
  if ((month === 6 && day >= 22) || (month === 7 && day <= 22)) return ZODIAC_LIST[3];
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return ZODIAC_LIST[4];
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return ZODIAC_LIST[5];
  if ((month === 9 && day >= 23) || (month === 10 && day <= 23)) return ZODIAC_LIST[6];
  if ((month === 10 && day >= 24) || (month === 11 && day <= 22)) return ZODIAC_LIST[7];
  if ((month === 11 && day >= 23) || (month === 12 && day <= 21)) return ZODIAC_LIST[8];
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return ZODIAC_LIST[9];
  if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return ZODIAC_LIST[10];
  return ZODIAC_LIST[11];
}

export function findZodiacMeta(nameOrId?: string | null): ZodiacMeta | null {
  if (!nameOrId) return null;
  const norm = nameOrId.trim().toLowerCase();
  return (
    ZODIAC_LIST.find(
      (z) =>
        z.id === norm ||
        z.zhCN === nameOrId ||
        z.zhTW === nameOrId ||
        z.enUS.toLowerCase() === norm
    ) || null
  );
}

export function getLocalizedZodiacLabel(metaOrName: ZodiacMeta | string | null | undefined, lang: Language): string {
  const meta = typeof metaOrName === 'string' ? findZodiacMeta(metaOrName) : metaOrName;
  if (!meta) return typeof metaOrName === 'string' ? metaOrName : '';
  if (lang === 'en-US') return meta.enUS;
  if (lang === 'zh-TW') return meta.zhTW;
  return meta.zhCN;
}

export function formatLocalizedDate(value: Date | string | null | undefined, lang: Language): string {
  const date = parseLocalDateISO(value);
  if (!date) return '';
  try {
    return new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month: lang === 'en-US' ? 'short' : 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return formatLocalDateISO(date);
  }
}
