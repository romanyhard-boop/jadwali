// Date/number formatting honouring the user's settings (12/24h, Western / Arabic-Indic digits).

const INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export const toArabicDigits = (s: string): string => s.replace(/\d/g, (d) => INDIC[+d]);

export const localizeDigits = (s: string, arabicDigits: boolean): string =>
  arabicDigits ? toArabicDigits(s) : s;

const p2 = (n: number) => String(n).padStart(2, '0');

export interface DateFormatOptions {
  hour12: boolean;
  arabicDigits: boolean;
  am: string;
  pm: string;
}

/** yyyy/MM/dd HH:mm (or hh:mm AM/PM) in the device's local time zone. */
export function formatDateTime(ts: number, o: DateFormatOptions): string {
  const d = new Date(ts);
  const date = `${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())}`;
  let time: string;
  if (o.hour12) {
    const h = d.getHours();
    const h12 = h % 12 === 0 ? 12 : h % 12;
    time = `${p2(h12)}:${p2(d.getMinutes())} ${h < 12 ? o.am : o.pm}`;
  } else {
    time = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  }
  return localizeDigits(`${date} ${time}`, o.arabicDigits);
}

/** yyyy/MM/dd only. */
export function formatDate(ts: number, arabicDigits: boolean): string {
  const d = new Date(ts);
  return localizeDigits(`${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())}`, arabicDigits);
}
