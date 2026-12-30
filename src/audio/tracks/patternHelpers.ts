/** Pure note and pattern helpers shared by the track definitions and compiler. */
const PITCH_CLASS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'] as const;

/** `C4` = 60, `F#3`, `Bb2`, … → MIDI number, or null if not a note. */
export function parseNoteName(token: string): number | null {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(token);
  if (!m) return null;
  const pc = PITCH_CLASS[m[1] as string];
  if (pc === undefined) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + pc + acc;
}

export function midiToName(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  return `${NAMES[pc] as string}${Math.floor(midi / 12) - 1}`;
}

/** MIDI number of pitch class `name` (`D`, `Bb`, `F#`) placed in the octave window `[low, low + 11]`. */
export function pitchIn(name: string, low: number): number {
  const base = parseNoteName(`${name}0`);
  if (base === null) throw new Error(`bad pitch class '${name}'`);
  const pc = base % 12;
  return low + ((pc - (low % 12) + 12) % 12);
}

/** Bass register A1..G#2. */
export const bassLo = (root: string): number => pitchIn(root, 33);
/** Power-chord register C2..B2. */
export const chordLo = (root: string): number => pitchIn(root, 36);

export const join = (...bars: string[]): string => bars.join(' | ');
