// Keep spaced Korean queries working while allowing terms in any order.
export function searchWords(value) {
  return value.normalize('NFKC').toLowerCase().trim().split(/[\s-]+/u).filter(Boolean);
}

export function catalogMatcher(query) {
  const words = searchWords(query);
  return index => words.every(word => index.includes(word));
}
