import { load } from "./data";
import type { TaggedWord } from "./scholar";

export interface ReadingWord {
  text: string;
  key: string;
  start: number;
  end: number;
}

/** Preserve offsets so the reader can annotate words without rebuilding the published text. */
export function readingWords(text: string): ReadingWord[] {
  return Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu), (match) => ({
    text: match[0],
    key: match[0].normalize("NFC").toLowerCase().replace(/’/g, "'"),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function suffixLengths(a: ReadingWord[], b: ReadingWord[]): number[][] {
  const lengths = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i].key === b[j].key
        ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  return lengths;
}

/** Word-level differences on both sides, ignoring casing and punctuation outside words. */
export function wordDifferences(a: ReadingWord[], b: ReadingWord[]): [Set<number>, Set<number>] {
  const lengths = suffixLengths(a, b);
  const left = new Set(a.keys());
  const right = new Set(b.keys());
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i].key === b[j].key) {
      left.delete(i++);
      right.delete(j++);
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return [left, right];
}

/** Return a tag only when the selected word has the same partner in every best alignment. */
// The BSB's Strong's tags cover phrases ("had not" = H3808, "to him, but she had an Egyptian" = H4713), and the Hebrew or
// Greek word is what the phrase's meaning-bearing word translates. So inside a phrase of several words, the small words
// (articles, pronouns, helping verbs, connectives) take no tag; a tag on a single word still applies to it.
export const SMALL_WORDS = new Set(("a an the and but or nor so yet now then also even as at by for from in into of on onto to unto upon with " +
  "within without that which who whom whose what this these those it its he him his she her hers they them their theirs we us our ours " +
  "i me my mine you your yours ye thee thou thy thine is are was were be been being am do does did done had has have hath having " +
  "will shall would should may might can could let there here when while if").split(" "));
const isSmall = (key: string) => SMALL_WORDS.has(key.replace(/['’]s$/, ""));
/** The tagged wording as words, each with its tag (none for a small word inside a phrase). keyOf compares words
 * (by stem in the second pass); whether a word is small is decided on the word itself, before any stemming. */
function taggedWords(tags: TaggedWord[], keyOf: (key: string) => string = (k) => k) {
  return tags.flatMap((tag) => {
    const words = readingWords(tag.text);
    return words.map((word) => ({ ...word, key: keyOf(word.key), strong: words.length > 1 && isSmall(word.key) ? "" : tag.strong }));
  });
}
export function readingWordTag(words: ReadingWord[], index: number, tags: TaggedWord[], keyOf?: (key: string) => string): string {
  const tagged = taggedWords(tags, keyOf);
  if (keyOf) words = words.map((w) => ({ ...w, key: keyOf(w.key) }));
  if (!words[index] || !tagged.length) return "";
  const suffix = suffixLengths(words, tagged);
  const optimum = suffix[0][0];
  // Compute the LCS prefix ending just before the selected word.
  let prefix = Array<number>(tagged.length + 1).fill(0);
  for (const word of words.slice(0, index)) {
    const row = [0];
    for (let j = 0; j < tagged.length; j++) {
      row.push(word.key === tagged[j].key ? prefix[j] + 1 : Math.max(prefix[j + 1], row[j]));
    }
    prefix = row;
  }
  // If an equally good alignment skips the word, no tag can be assigned.
  if (prefix.some((n, j) => n + suffix[index + 1][j] === optimum)) return "";
  const partners = tagged.filter((word, j) =>
    word.key === words[index].key && prefix[j] + 1 + suffix[index + 1][j + 1] === optimum);
  return partners.length === 1 ? partners[0].strong : "";
}

// ---------- Any translation, through the BSB's tags ----------
// Only the BSB (and the YLT, through Clear Bible's alignment) is tagged word by word with Strong's numbers. Another
// translation borrows the BSB's tags where the two say the same English word in the same order: the same unambiguous
// alignment as above, run on the tapped verse against the BSB's tagged wording. Where the exact words differ only by an
// old or plural ending ("believeth", "heaven"), a second pass compares the words' stems. Either way a word is matched
// only when exactly one alignment fits, and the reader is told the match came through the BSB.
const NAME_KEYS: Record<string, string> = { jehovah: "lord", yahweh: "lord" };
export function stemKey(key: string): string {
  if (NAME_KEYS[key]) return NAME_KEYS[key];
  if (key.length <= 4) return key;
  return key.replace(/(?:eth|est|ing|ed|es|s)$/, "").replace(/(.)\1$/, "$1");
}
export function alignedWordTag(words: ReadingWord[], index: number, tags: TaggedWord[]): { strong: string; loose: boolean } {
  const exact = readingWordTag(words, index, tags);
  if (exact) return { strong: exact, loose: false };
  const loose = readingWordTag(words, index, tags, stemKey);
  if (loose) return { strong: loose, loose: true };
  // Word order differs between translations ("Now Sarai, Abram's wife" / "Now Abram's wife Sarai"). A meaningful word
  // that appears exactly once in the verse and once in the tagged wording is the same word, wherever it stands.
  const word = words[index];
  if (!word || isSmall(word.key)) return { strong: "", loose: false };
  for (const [keyOf, isLoose] of [[(k: string) => k, false], [stemKey, true]] as const) {
    const mine = words.filter((w) => keyOf(w.key) === keyOf(word.key));
    const theirs = taggedWords(tags, keyOf).filter((w) => w.strong && w.key === keyOf(word.key));
    if (mine.length === 1 && theirs.length === 1) return { strong: theirs[0].strong, loose: isLoose };
  }
  return { strong: "", loose: false };
}

type ChapterHeadings = Record<number, string[]>;
export async function getSectionHeadings(book: number, chapter: number): Promise<ChapterHeadings> {
  const headings = await load<Record<number, ChapterHeadings>[]>("bible/BSB-headings.json");
  return headings[book - 1]?.[chapter] ?? {};
}

/** Clear Bible's manual YLT alignment, checked against the actual words before using token positions. */
export async function yltWordTag(book: number, chapter: number, verse: number, words: ReadingWord[], index: number): Promise<string> {
  const groups = await load<Record<number, Record<string, [string, string]>>>(`aligned/YLT-${Math.floor((book - 1) / 8)}.json`);
  const record = groups[book]?.[`${chapter}:${verse}`];
  if (!record || record[0] !== words.map((word) => word.key).join(" ")) return "";
  return record[1].split(" ")[index] ?? "";
}
