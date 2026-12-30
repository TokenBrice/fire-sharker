interface Pin<Value extends number | string> {
  name: string;
  value: Value;
  literal: string;
  start: number;
}

export function readSimPins(contentText: string, goldenText: string): {
  content: Pin<number>;
  sectors: Pin<number>[];
  classicStages: Pin<number>[];
};

export function readArtPins(sourceText: string, pack: string): Pin<string>[];

export function docPinReminder(pin: Pin<number>, current: number): string | null;

export function rewritePins(source: string, rows: readonly (
  { pin: Pin<number>; current: number } | { pin: Pin<string>; current: string }
)[]): string;
