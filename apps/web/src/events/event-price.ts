export function displayEventPrice(price: string) {
  if (/^0+(?:\.0+)?$/.test(price)) return 'Free'
  return formatDecimalAmount(price)
}

export function formatDecimalAmount(price: string) {
  const [whole, fraction = ''] = price.split('.')
  return whole + '.' + fraction.padEnd(2, '0')
}
