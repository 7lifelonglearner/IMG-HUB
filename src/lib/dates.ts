const pad = (n: number) => String(n).padStart(2, '0');

/** Date locale au format AAAA-MM-JJ (jamais toISOString : décalage d'un jour possible). */
export const isoDay = (d: Date | number = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
const parse = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => parse(day).toLocaleDateString('fr-FR', o);

export const longDay = (day: string) => {
  const sameYear = parse(day).getFullYear() === new Date().getFullYear();
  return fmt(day, { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
};
export const shortDay = (day: string) => {
  const sameYear = parse(day).getFullYear() === new Date().getFullYear();
  return fmt(day, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};
export const fullDay = (day: string) => fmt(day, { day: 'numeric', month: 'long', year: 'numeric' });
export const weekday = (day: string) => fmt(day, { weekday: 'short' });
export const dayNumber = (day: string) => parse(day).getDate();
export const monthShort = (day: string) => fmt(day, { month: 'short' });

export function ago(iso: string, now = Date.now()): string {
  const days = Math.round((parse(isoDay(now)).getTime() - parse(isoDay(new Date(iso))).getTime()) / 864e5);
  if (days <= 0) return 'aujourd’hui';
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} jours`;
  return `le ${shortDay(isoDay(new Date(iso)))}`;
}

/** Jours restants avant l'effacement définitif (corbeille de 30 jours). */
export const TRASH_DAYS = 30;
export const daysLeft = (deletedAt: string, now = Date.now()) =>
  Math.max(0, Math.ceil(TRASH_DAYS - (now - Date.parse(deletedAt)) / 864e5));
