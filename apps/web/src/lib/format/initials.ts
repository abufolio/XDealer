/**
 * Derive compact company initials from a display name.
 *
 * Supports Latin, Cyrillic and other Unicode scripts. Uses the first letter of
 * up to the first two meaningful words, for example:
 *   "Alpha Dealer" -> "AD"
 *   "Beta Savdo" -> "BS"
 *   "Альфа Дистрибуция" -> "АД"
 *
 * Returns an empty string when no letter-like characters exist.
 */
export function companyInitials(name: string | null | undefined, maxLetters = 2): string {
  if (typeof name !== 'string') {
    return '';
  }
  const words = name
    .trim()
    .split(/[\s\-_/.,()[\]]+/u)
    .filter((word) => word.length > 0);
  const letters: string[] = [];
  for (const word of words) {
    if (letters.length >= maxLetters) {
      break;
    }
    const first = Array.from(word)[0];
    if (first === undefined) {
      continue;
    }
    if (/\p{L}/u.test(first)) {
      letters.push(first.toLocaleUpperCase());
    }
  }
  if (letters.length === 0) {
    // Fall back to the first alphanumeric characters of the raw value.
    for (const char of Array.from(name.trim())) {
      if (/\p{L}|\p{N}/u.test(char)) {
        letters.push(char.toLocaleUpperCase());
        if (letters.length >= maxLetters) {
          break;
        }
      }
    }
  }
  return letters.join('');
}
