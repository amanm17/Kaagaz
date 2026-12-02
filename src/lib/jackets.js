/** Book jackets: the desk background behind a book (and the spine colour on its shelf card). */
export const JACKETS = [
  { key: 'walnut', label: 'Walnut', spine: 'linear-gradient(#b08a47, #7c5730)' },
  { key: 'chestnut', label: 'Chestnut', spine: 'linear-gradient(#c98a4a, #7a4524)' },
  { key: 'oxblood', label: 'Oxblood', spine: 'linear-gradient(#a8483d, #5b1d18)' },
  { key: 'forest', label: 'Forest', spine: 'linear-gradient(#6f8f5a, #2e4326)' },
  { key: 'midnight', label: 'Midnight', spine: 'linear-gradient(#5d6a9e, #232942)' },
  { key: 'plum', label: 'Plum', spine: 'linear-gradient(#8f6a9a, #3d2240)' },
]

export function jacketStyle(jacket) {
  if (jacket?.type === 'custom' && jacket.value) {
    return { backgroundImage: `linear-gradient(rgba(20,12,6,.38), rgba(20,12,6,.55)), url(${jacket.value})` }
  }
  return undefined
}

export function jacketClass(jacket) {
  if (jacket?.type === 'custom') return jacket.value ? 'desk-custom' : 'desk-walnut'
  return `desk-${JACKETS.some((j) => j.key === jacket?.type) ? jacket.type : 'walnut'}`
}

export function spineFor(jacket) {
  return JACKETS.find((j) => j.key === jacket?.type)?.spine || JACKETS[0].spine
}
