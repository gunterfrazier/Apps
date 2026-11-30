// Redesign regression checks: links people already have must keep opening the same passage, translation and verse.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashForReference, parseReadParts, readHash } from "../src/app/routes";

test("reader links: existing hash forms keep their meaning", () => {
  assert.deepEqual(parseReadParts("john-3"), { book: 43, chapter: 3, verse: undefined, verseEnd: undefined, translation: undefined });
  assert.deepEqual(parseReadParts("john-3-14-15"), { book: 43, chapter: 3, verse: 14, verseEnd: 15, translation: undefined });
  assert.deepEqual(parseReadParts("john-3-16-kjv"), { book: 43, chapter: 3, verse: 16, verseEnd: undefined, translation: "KJV" });
  assert.equal(parseReadParts("1john-4-8")?.book, 62);
  assert.equal(parseReadParts("songofsolomon-2")?.book, 22);
  // A book with no chapter opens its first chapter; an unknown book is not a reader link.
  assert.equal(parseReadParts("genesis")?.chapter, 1);
  assert.equal(parseReadParts("notabook-1"), null);
});

test("reader links: readHash and parseReadParts round-trip", () => {
  for (const r of [{ book: 43, chapter: 3, verse: 14, verseEnd: 15 }, { book: 1, chapter: 3 }, { book: 44, chapter: 28, verse: 3, verseEnd: 6 }, { book: 66, chapter: 20, verse: 10 }]) {
    const back = parseReadParts(readHash(r).slice(5))!;
    assert.equal(back.book, r.book); assert.equal(back.chapter, r.chapter);
    assert.equal(back.verse, r.verse); assert.equal(back.verseEnd, r.verseEnd);
  }
});

test("references typed in Search open the right passage", () => {
  assert.equal(hashForReference("John 3:14–15"), "read-john-3-14-15");
  assert.equal(hashForReference("Acts 28:3-6"), "read-acts-28-3-6");
  assert.equal(hashForReference("Num 21:8-9"), "read-numbers-21-8-9");
  assert.equal(hashForReference("Genesis 3"), "read-genesis-3");
  assert.equal(hashForReference("Rev 20:10"), "read-revelation-20-10");
  assert.equal(hashForReference("not a reference"), null);
});
