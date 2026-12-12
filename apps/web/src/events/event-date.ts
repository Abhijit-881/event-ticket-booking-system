const utcDateTime = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'UTC', timeZoneName: 'short',
})

export function formatUtcDateTime(date: string) {
  return utcDateTime.format(new Date(date))
}
