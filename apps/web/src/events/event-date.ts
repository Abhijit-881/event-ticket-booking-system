const utcDateTime = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'UTC', timeZoneName: 'short',
})

const indiaCardDateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  hour12: true, timeZone: 'Asia/Kolkata',
})

export function formatUtcDateTime(date: string) {
  return utcDateTime.format(new Date(date))
}

export function formatCardDateTime(date: string) {
  return indiaCardDateTime.format(new Date(date)) + ' IST'
}
