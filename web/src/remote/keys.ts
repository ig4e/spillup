/** Windows virtual-key codes, which Moonlight sends whatever the host runs. */
export const VK = {
  backspace: 0x08, tab: 0x09, enter: 0x0d, escape: 0x1b, space: 0x20, pageUp: 0x21, pageDown: 0x22, end: 0x23, home: 0x24,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, insert: 0x2d, delete: 0x2e, win: 0x5b, f1: 0x70, shift: 0xa0, ctrl: 0xa2, alt: 0xa4,
} as const;

export type Modifier = "ctrl" | "alt" | "shift" | "win";
export const modifierBits: Record<Modifier, number> = { shift: 1, ctrl: 2, alt: 4, win: 8 };

/** The key that types a character on a US layout, for shortcuts such as Ctrl+C. */
export function keyFor(char: string): number | null {
  const c = char.toUpperCase();
  if (/^[A-Z0-9]$/.test(c)) return c.charCodeAt(0);
  const punctuation: Record<string, number> = {
    " ": 0x20, ";": 0xba, "=": 0xbb, "+": 0xbb, ",": 0xbc, "-": 0xbd, ".": 0xbe, "/": 0xbf, "`": 0xc0, "[": 0xdb, "\\": 0xdc, "]": 0xdd, "'": 0xde,
  };
  return punctuation[char] ?? null;
}

/**
 * What a phone's keyboard changed. It rewrites words as it corrects, predicts and swipes, so the field is
 * compared before and after instead of listening for keys, which it often doesn't send.
 */
export function typed(before: string, after: string): { back: number; text: string } {
  const a = Array.from(before), b = Array.from(after);
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same++;
  return { back: a.length - same, text: b.slice(same).join("") };
}
