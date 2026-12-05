export function localDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

// Each calendar anniversary clamps to the last day of shorter months.
function addMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const end = new Date(next);
  end.setMonth(end.getMonth() + 1, 0);
  next.setDate(Math.min(date.getDate(), end.getDate()));
  return next;
}

export function elapsedSince(value: string, now: Date) {
  const start = localDate(value);
  if (now < start) return [0, 0, 0, 0, 0, 0];
  let months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (addMonths(start, months) > now) months--;
  const anchor = addMonths(start, months);
  const dayStart = new Date(anchor);
  let days = 0;
  for (;;) {
    const tomorrow = new Date(dayStart);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (tomorrow > now) break;
    days++;
    dayStart.setTime(tomorrow.getTime());
  }
  const seconds = Math.floor((now.getTime() - dayStart.getTime()) / 1000);
  return [Math.floor(months / 12), months % 12, days, Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
}

export function greeting(hour: number) {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Up late';
}
