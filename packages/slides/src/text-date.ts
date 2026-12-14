/** The dynamic DrawingML field uses the run's language and the output instant. */
export function formatSlideDate(date: Date, field: number, language: string) {
  let locale = 'en-US';
  try {
    locale = Intl.DateTimeFormat.supportedLocalesOf([language])[0] ?? locale;
  } catch {
    // Some producers write an invalid language tag.
  }
  const format = (options: Intl.DateTimeFormatOptions) => date.toLocaleString(locale, options);
  const numeric = () => format({ year: 'numeric', month: '2-digit', day: '2-digit' });
  const time = (seconds: boolean, hour12: boolean) => format({
    hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}),
    hour12,
  });
  switch (field) {
    case 1: return numeric();
    case 2: return format({ dateStyle: 'full' });
    case 3:
    case 4:
    case 6: return format({ dateStyle: 'long' });
    case 5:
    case 7: return format({ dateStyle: 'medium' });
    case 8:
    case 9: return numeric() + ' ' + time(field === 9, true);
    case 10:
    case 11: return time(field === 11, false);
    default: return time(field === 13, true);
  }
}
