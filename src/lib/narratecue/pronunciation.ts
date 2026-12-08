/**
 * Pronunciation Override Dictionary (ported from NarrateCue shared/pronunciation.ts).
 * Controls how the TTS voice speaks a word or phrase (e.g. "GTA6" -> "G T A six",
 * "ZeroRun" -> "Zero Run", "NVIDIA" -> "En-vidia") while NEVER mutating the written script.
 */

export interface Pronunciation {
  /** The word or phrase as written (matched as whole words, case-insensitive). */
  word: string;
  /** Phonetic / plain-spelling replacement fed to the TTS engine. */
  sayAs: string;
}

const STORAGE_KEY = 'zerorun_pronunciation_dict_v1';

export const DEFAULT_PRONUNCIATIONS: Pronunciation[] = [
  { word: 'ZeroRun', sayAs: 'Zero Run' },
  { word: 'GTA6', sayAs: 'G T A six' },
  { word: 'NVIDIA', sayAs: 'En-vidia' },
  { word: 'RTX', sayAs: 'R T X' },
];

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Preserves the first letter's case: "Bows" -> "Bowz". */
function matchCase(found: string, replacement: string): string {
  if (!found || !replacement) return replacement;
  const upper =
    found[0] === found[0].toUpperCase() && found[0] !== found[0].toLowerCase();
  return upper ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
}

function speak(
  text: string,
  list: Pronunciation[]
): { text: string; used: Set<string> } {
  const used = new Set<string>();
  const entries = list
    .map((p) => ({
      word: p.word.trim().replace(/\s+/g, ' '),
      sayAs: p.sayAs.trim(),
    }))
    .filter((p) => p.word && p.sayAs)
    .sort((a, b) => b.word.length - a.word.length);

  if (!entries.length) return { text, used };

  const pattern = new RegExp(
    entries
      .map(
        (p) =>
          `(?<![\\p{L}\\p{N}])${escapeRegex(p.word).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}])`
      )
      .join('|'),
    'giu'
  );

  const out = text.replace(pattern, (found) => {
    const norm = found.replace(/\s+/g, ' ').toLowerCase();
    const hit = entries.find((p) => p.word.toLowerCase() === norm);
    if (!hit) return found;
    used.add(hit.word.toLowerCase());
    return matchCase(found, hit.sayAs);
  });

  return { text: out, used };
}

/**
 * Returns the text the voice should speak.
 * Longer phrases win ("bows his head" before "bows"); each match is replaced at most once.
 */
export function applyPronunciations(text: string, list: Pronunciation[]): string {
  return speak(text, list).text;
}

/** Returns only the pronunciation entries that actually match inside `text`. */
export function pronunciationsIn<T extends Pronunciation>(
  text: string,
  list: T[]
): T[] {
  const used = speak(text, list).used;
  return list.filter((p) =>
    used.has(p.word.trim().replace(/\s+/g, ' ').toLowerCase())
  );
}

/** Loads the user's pronunciation dictionary from localStorage (with sensible defaults). */
export function loadPronunciations(): Pronunciation[] {
  if (typeof window === 'undefined') return DEFAULT_PRONUNCIATIONS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PRONUNCIATIONS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_PRONUNCIATIONS;
    return parsed
      .filter(
        (x): x is Pronunciation =>
          typeof x === 'object' &&
          x !== null &&
          typeof (x as Pronunciation).word === 'string' &&
          typeof (x as Pronunciation).sayAs === 'string'
      )
      .map((x) => ({ word: x.word.trim(), sayAs: x.sayAs.trim() }))
      .filter((x) => x.word.length > 0 && x.sayAs.length > 0);
  } catch {
    return DEFAULT_PRONUNCIATIONS;
  }
}

/** Persists the user's pronunciation dictionary to localStorage. */
export function savePronunciations(list: Pronunciation[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}
