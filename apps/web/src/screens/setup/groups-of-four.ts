/** `text` in groups of four characters with a space between them, for a person to read or type. */
export function groupsOfFour(text: string): string {
  return text.match(/.{1,4}/g)?.join(' ') ?? '';
}
