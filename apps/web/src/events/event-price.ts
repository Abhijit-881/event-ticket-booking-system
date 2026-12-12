export function displayEventPrice(price: string) {
  if (/^0+(?:\.0+)?$/.test(price)) return 'Free'
  const [whole, fraction = ''] = price.split('.')
  return whole + '.' + fraction.padEnd(2, '0')
}
