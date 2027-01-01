const arabicDate = new Intl.DateTimeFormat('ar-EG', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const arabicTime = new Intl.DateTimeFormat('ar-EG', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

export function formatDate(date: Date): string {
  return arabicDate.format(date);
}

export function formatTime(date: Date): string {
  return arabicTime.format(date);
}
