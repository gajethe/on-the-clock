/** A name without accents, dots and capitals, so that two spellings of one player meet. */
export const plain = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/gi, 'o').replace(/ı/g, 'i').replace(/ł/gi, 'l').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
