import { getTyndaleDictionaryArticle, getTyndaleDictionaryIndex, searchTyndaleDictionary } from "../src/core/tyndale-dictionary";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { before, test } from "node:test";
import { parseReadParts } from "../src/app/routes";
import { getChapter, getPassage, getVerse, isOffered, isOnline, localTranslation, OFFERED, onlineNotice, searchText, setOnlineSource, TRANSLATIONS } from "../src/core/bible";
import { checkReferences, coerceDraftSections, coerceInsight } from "../src/core/ai";
import { notebookEntries, notebookToMarkdown, resolveNotebook } from "../src/app/notebook-entries";
import { load, PACKED, parseData, setLoader } from "../src/core/data";
import { generateGuide, GuideInputError, guideToHtml, guideToMarkdown, resolveGuide, sanitizeGuide } from "../src/core/guide";
import { getInsights } from "../src/core/insights";
import { decodeMorph, gematria, getConcordance, getLexEntry, getVerseWords, searchLexicon } from "../src/core/lexicon";
import { getPassagePlaces, getTyndaleNotes } from "../src/core/study-resources";
import { getSectionHeadings, readingWords, readingWordTag, wordDifferences, yltWordTag } from "../src/core/reader-text";
import { parseReference } from "../src/core/references";
import { findShortestPath, getFigure } from "../src/core/figure-graph";
import { ensureFigures, getTimeline, peopleInPassage, versesOfPerson } from "../src/core/people";
import { getGlossary, searchGlossary, termById } from "../src/core/glossary";
import { creedsCiting, getChurchEvents, getCreed, getCreedIndex, getDeuterocanon, getDisputed, getApostolic, getJosephus, getSynopsis, lxxChapters, lxxPsalms, sameStrong, taggedVerse, verseVariants, vulgateChapters, getChronology, getDoctrine } from "../src/core/scholar";
import { exportAll, formatCitation, parseSourceLine } from "../src/core/cite";
import { checkResearch, checkSources } from "../src/core/research";
import { searchPassage, queryPattern } from "../src/core/passage-search";
import { echoCompare, findEchoes } from "../src/core/echoes";
import { styleProfile } from "../src/core/style";
import { coerceGenre, coerceSymbols, genrePrompt, gradeSymbols, symbolPrompt } from "../src/core/ai";
import { coerceTopicReading, topicPrompt, versesOutside, coerceExegesis, coerceExplore, emptyExegesis, exegesisPlan, exegesisStagePrompt, explorePrompt, insightPrompt, mergeExegesis, parseJsonReply, repairJson, strayWords, aiTools } from "../src/core/ai";
import { lookupDictionary } from "../src/core/scholar";
import { lensName, lensSources, shownOrigin } from "../src/core/guide";
import { LENS_IDS } from "../src/core/content";
import { guideDocumentXml, guideToDocx } from "../src/core/docx";
import { editionNote, excerptsAt, workCaution, writerTradition, writerById } from "../src/core/writings";
import { excerptByLocator, excerptsByWriter, excerptsForPassage, getWritingsIndex, searchWritings, sermonsForPassage } from "../src/core/writings";
import { ahToX, formatSpan, formatYear, getTimelineItems, parseTimelineRoute, timelineForPassage, timelineHash } from "../src/core/timeline";

before(() => setLoader(async (p) => JSON.parse(await fs.promises.readFile(path.join("public/data", p), "utf8"))));

test("data files: the app reads them packed, as published, or plain", async () => {
  const value = { a: [1, 2, "ἐν ἀρχῇ", "בְּרֵאשִׁית"] };
  const raw = JSON.stringify(value);
  // Packed as scripts/build.mjs does it: gzip, then base64 in a JSON string.
  const packed = JSON.stringify(zlib.gzipSync(raw, { level: 9 }).toString("base64"));
  assert.ok(packed.startsWith(PACKED));
  assert.deepEqual(await parseData(packed), value);
  assert.deepEqual(await parseData(raw), value);
});

test("per-book folders are read from one bundle where the build made one", async () => {
  const plain = async (p: string) => JSON.parse(await fs.promises.readFile(path.join("public/data", p), "utf8"));
  const xref = await plain("xref/43.json");
  const asked: string[] = [];
  try {
    setLoader(async (p) => {
      asked.push(p);
      if (p === "xref.bundle.json") return { "43.json": xref };
      throw new Error(`Could not load ${p} (HTTP 404)`);
    });
    assert.deepEqual(await load("xref/43.json"), xref);
    await assert.rejects(load("xref/01.json"));
    await assert.rejects(load("links/01.json"));
    await assert.rejects(load("links/02.json"));
    // One try for each bundle; a missing one isn't asked for again.
    assert.deepEqual(asked, ["xref.bundle.json", "xref/01.json", "links.bundle.json", "links/01.json", "links/02.json"]);
  } finally {
    setLoader(plain);
  }
});

test("verses are real text in each translation, never invented", async () => {
  // Spot checks against known wording, including verses the old prototype fabricated.
  assert.match(await getVerse("KJV", 43, 3, 16), /For God so loved the world/);
  assert.match(await getVerse("KJV", 43, 11, 35), /^Jesus wept\.?$/);
  assert.match(await getVerse("BSB", 40, 18, 21), /Peter came to Jesus/);
  assert.match(await getVerse("ASV", 33, 6, 8), /He hath showed thee, O man, what is good/);
  assert.match(await getVerse("YLT", 1, 1, 1), /In the beginning of God's preparing/);
  assert.match(await getVerse("NHEB", 19, 23, 1), /shepherd/i);
  for (const t of TRANSLATIONS) {
    const p = await getPassage(t.id, "Obadiah 1:3");
    assert.ok(p && !/inspired witness|canonical witness|covenantal message/.test(p.parts[0].verses[0].text));
  }
});

test("translations genuinely differ", async () => {
  const local = TRANSLATIONS.filter((t) => !isOnline(t.id));
  const texts = (await Promise.all(local.map((t) => getVerse(t.id, 1, 1, 27)))).filter(Boolean);
  assert.ok(texts.length >= 15);
  // A few KJV updates keep this verse word for word.
  assert.ok(new Set(texts).size >= texts.length - 3);
});

test("the ESV stays out of the pickers until Crossway approves its key", () => {
  assert.ok(TRANSLATIONS.some((t) => t.id === "ESV"));
  assert.ok(!OFFERED.some((t) => t.id === "ESV"));
  assert.deepEqual(OFFERED.filter((t) => t.group === "online").map((t) => t.id), ["NIV", "NLT", "NKJV"]);
  assert.equal(isOffered("ESV"), false);
  assert.equal(isOffered("NIV"), true);
  // A link to the ESV opens in the reader's own translation.
  assert.deepEqual(parseReadParts("john-3-esv"), { book: 43, chapter: 3, verse: undefined, verseEnd: undefined, translation: undefined });
  assert.equal(parseReadParts("john-3-niv")?.translation, "NIV");
});

test("added Bibles are numbered like the English ones", async () => {
  assert.match(await getVerse("DRC", 19, 23, 1), /The Lord ruleth me/);
  assert.match(await getVerse("DRC", 19, 10, 1), /Why, O Lord, hast thou retired afar off/);
  assert.match(await getVerse("CPDV", 19, 51, 19), /sacrifice/i);
  assert.match(await getVerse("DRC", 17, 10, 3), /Mardochai/);
  assert.match(await getVerse("DRC", 27, 3, 24), /Nabuchodonosor/);
  assert.match(await getVerse("JPS", 29, 2, 28), /pour out My spirit upon all flesh/);
  assert.match(await getVerse("JPS", 2, 8, 1), /Let My people go/);
  assert.match(await getVerse("JPS", 19, 23, 1), /The LORD is my shepherd/);
  assert.doesNotMatch(await getVerse("JPS", 1, 2, 4), /HaShem|G-d/);
  assert.match(await getVerse("GNV", 18, 41, 1), /Liuiathan/);
  assert.match(await getVerse("LEB", 43, 3, 16), /God loved the world/);
  assert.equal(await getVerse("TCNT", 1, 1, 1), "");
});

test("licensed translations: fetched by the reader only, kept briefly, never used elsewhere", async () => {
  const asked: string[] = [];
  setOnlineSource(async (t, b, c) => {
    asked.push(`${t} ${b}:${c}`);
    return { verses: Array.from({ length: 30 }, (_, i) => `${t} ${b}:${c}:${i + 1}`), notice: "Notice from the publisher." };
  });
  try {
    const ch = await getChapter("NIV", 43, 3);
    assert.equal(ch[15].text, "NIV 43:3:16");
    assert.equal(onlineNotice("NIV", 43, 3), "Notice from the publisher.");
    assert.equal(await getVerse("NIV", 43, 3, 16), "NIV 43:3:16");
    await getChapter("NIV", 43, 3);
    assert.equal(asked.length, 1);
    // Search, passages and AI grounding use the BSB.
    const p = await getPassage("NIV", "John 3:16");
    assert.equal(p?.translation, "BSB");
    assert.match(p!.parts[0].verses[0].text, /For God so loved the world/);
    assert.equal(localTranslation("ESV"), "BSB");
    // Only a few hundred verses stay in memory: John 3 is dropped once 15 more chapters have been read.
    for (let c = 4; c <= 18; c++) await getChapter("NIV", 43, c);
    assert.match(await getVerse("NIV", 43, 3, 16), /For God so loved the world/);
  } finally {
    setOnlineSource(null);
  }
  await assert.rejects(getChapter("ESV", 1, 1), /connector/);
});

test("references out of range are refused", async () => {
  assert.equal(await getPassage("BSB", "John 99:1"), null);
  assert.equal(await getPassage("BSB", "not a verse"), null);
  assert.equal((await getPassage("BSB", "Psalm 117"))?.parts[0].verses.length, 2);
});

test("search finds real matches", async () => {
  const { hits, total } = await searchText("KJV", "Jesus wept", { mode: "phrase" });
  assert.equal(total, 1);
  assert.equal(hits[0].ref, "John 11:35");
});

test("word data lines up with lexicon and concordance", async () => {
  const words = await getVerseWords(43, 3, 16);
  assert.ok(words.some((w) => w[3] === "G25"), "agapao in John 3:16");
  const entry = await getLexEntry("G26");
  assert.equal(entry?.l, "ἀγάπη");
  assert.equal((await getLexEntry("h0430"))?.l, "אֱלֹהִים");
  const conc = await getConcordance("G26");
  assert.equal(conc.length, entry!.v);
  assert.ok(conc.includes(46013004), "1 Corinthians 13:4 uses agape");
  assert.equal((await searchLexicon("G26"))[0][0], "G26");
  assert.equal(decodeMorph("V-AAI-3S"), "Verb · aorist, active, indicative, 3rd person, singular");
  assert.match(decodeMorph("HVqp3ms"), /Verb · qal, perfect, 3rd person, masculine, singular/);
});

test("standard gematria values", () => {
  assert.equal(gematria("יהוה").total, 26);
  assert.equal(gematria("λόγος").total, 373);
  assert.equal(gematria("אהבה").total, 13);
});

test("insights: quotations, parallels, confessions and topics, all from sources", async () => {
  const quote = await getInsights("Matthew 4:4");
  assert.ok(quote.quotes.some((q) => q.ref.startsWith("Deuteronomy 8:3")));
  const quoted = await getInsights("Habakkuk 2:4");
  assert.ok(quoted.quotedBy.some((q) => q.ref.startsWith("Romans 1:17")));
  assert.ok(quoted.quotedBy.some((q) => q.ref.startsWith("Galatians 3:11")));
  const conf = await getInsights("Romans 8:30");
  assert.ok(conf.confessions.some((c) => c.doc === "WCF"));
  const topics = await getInsights("Matthew 18:21-22");
  assert.ok(topics.topics.some((t) => t.slug === "forgiveness"));
});

test("the generator follows the request, with only real verses", async () => {
  const g = await generateGuide({ input: "Matthew 18:21-35", format: "inductive", translation: "BSB", peopleFor: peopleInPassage });
  assert.equal(g.title, "Matthew 18:21–35");
  assert.ok(g.sections.some((s) => s.kind === "passage" && s.ref === "Matthew 18:21–35"));
  assert.ok(!g.sections.some((s) => s.ref?.startsWith("Genesis 1")), "the old prototype opened every custom guide with Genesis 1");
  const r = await resolveGuide(g);
  const passage = r.sections.find((s) => s.kind === "passage")!;
  assert.equal(passage.verses!.length, 15);
  assert.match(passage.verses![0].text, /Peter/);
  assert.ok(!JSON.stringify(g).includes('"origin":"veritas"') && !JSON.stringify(g).includes('"origin":"curated"'));
  const words = r.sections.find((s) => s.kind === "words");
  assert.ok(words?.items?.length);

  const topic = await generateGuide({ input: "forgiveness", format: "smallgroup" });
  const refs = topic.sections.filter((s) => s.kind === "passage").map((s) => s.ref!);
  assert.ok(refs.length >= 2);
  for (const ref of refs) assert.ok(await getPassage("BSB", ref), `${ref} resolves`);

  for (const format of ["exegetical", "teaching"] as const) {
    const guide = await generateGuide({ input: "Romans 8:28-30", format, lens: "reformed" });
    assert.equal(guide.format, format);
    const html = guideToHtml(await resolveGuide(guide));
    assert.match(html, /foreknew/);
  }
  await assert.rejects(generateGuide({ input: "zzzqqq xyzzy" }), GuideInputError);
  await assert.rejects(generateGuide({ input: "John 99:1" }), GuideInputError);
});

test("no hand-written reference content remains in the data", () => {
  assert.ok(!fs.existsSync("public/data/notes.json"));
  assert.ok(!fs.existsSync("public/data/doctrines.json"));
  assert.ok(!fs.existsSync("public/data/cultural-notes.json"));
  assert.ok(!fs.existsSync("content"));
});

test("people: every family link cites a verse that names both people", async () => {
  await ensureFigures();
  const levi = getFigure("levi-1")!;
  assert.deepEqual(levi.parents.sort(), ["jacob-1", "leah-1"]);
  const jesus = getFigure("jesus-christ")!;
  assert.deepEqual(jesus.parentLinks!["mary-1"].refs, ["Matthew 1:16"]);
  assert.match(await getVerse("KJV", 40, 1, 16), /Mary.*Jesus/);
  assert.match(await getVerse("BSB", 42, 3, 23), /Joseph/);
  assert.ok((await versesOfPerson("jesus-christ")).length > 500);
  assert.ok((await peopleInPassage("Ruth 4:13")).some((p) => p.id === "boaz-1"));
  const { rows, events, excluded } = await getTimeline();
  // Lifespans must match what the verses say.
  for (const [id, years] of [["adam-1", 930], ["methuselah-1", 969], ["abram-1", 175], ["joseph-1", 110]] as const) {
    const r = rows.find((x) => x.id === id && x.kind === "life")!;
    assert.equal(r.to - r.from, years, id);
  }
  assert.ok(excluded.some((e) => e.name === "Noah" && e.verse === 950), "the source's 951 for Noah disagrees with Genesis 9:29");
  assert.ok(!rows.some((r) => r.id === "noah-1" && r.kind === "life"));
  assert.ok(events.some((e) => e.label === "The Exodus"));
});

test("guides from outside are cleaned", async () => {
  assert.equal(sanitizeGuide({ nope: true }), null);
  const clean = sanitizeGuide({ title: "<script>x</script>", sections: [{ kind: "evil", heading: "A", origin: "system", body: "b", items: [{ text: "t", wordId: "javascript:alert(1)", level: 99 }] }, { kind: "text", heading: "Old note", origin: "veritas", body: "removed" }], translation: "NIV", lens: "x" })!;
  assert.equal(clean.sections.length, 1, "sections from the removed notes are dropped");
  assert.equal(clean.translation, "BSB");
  assert.equal(clean.lens, "all");
  assert.equal(clean.sections[0].kind, "text");
  assert.equal(clean.sections[0].origin, "you");
  assert.equal(clean.sections[0].items![0].wordId, undefined);
  const html = guideToHtml(await resolveGuide(clean));
  assert.ok(!html.includes("<script>x"), "escaped in export");
  assert.ok(guideToMarkdown(await resolveGuide(clean)).includes("A"));
});

test("AI helpers read replies safely and catch bad references", async () => {
  assert.deepEqual(parseJsonReply('Here you go:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(parseJsonReply("no json"), null);
  const i = coerceInsight({ summary: "s", culture: [{ point: "p", detail: "d", extra: "x" }], intertext: [{ reference: "Rom 1:17", relation: "bogus" }], idioms: "not a list" })!;
  assert.equal(i.intertext[0].relation, "echoes");
  assert.deepEqual(i.idioms, []);
  assert.equal(coerceInsight({ culture: [] }), null);
  const s = coerceDraftSections({ sections: [{ heading: "Q", kind: "questions", items: ["one", { text: "two" }] }, { kind: "text" }] });
  assert.equal(s.length, 1);
  assert.equal(s[0].origin, "ai");
  const checks = await checkReferences("See John 3:16 and Jude 1:99 and John 22:1.");
  assert.deepEqual(checks.map((c) => c.ok), [true, false, false]);
});

test("BibliaTree's pathfinder works on the sourced people", async () => {
  await ensureFigures();
  const path1 = findShortestPath("abram-1", "david-1");
  assert.ok(path1 && path1.includes("jesse-1") && path1.includes("boaz-1"));
  assert.ok((await peopleInPassage("Ruth 4:18-22")).length > 0);
});

test("reference parsing", () => {
  assert.equal(parseReference("Psalm 23")?.[0].book, 19);
  assert.equal(parseReference("1 Cor 13:4-7")?.[0].verseEnd, 7);
});

test("writers: every excerpt names an edition, and modern authors are left out", async () => {
  const index = await getWritingsIndex();
  for (const banned of ["CS Lewis", "JRR Tolkien", "Douglas Wilson", "GK Chesterton"]) assert.ok(!index.authors.some((a) => a.name === banned), banned);
  const john = await excerptsForPassage("John 3:16");
  assert.ok(john.some((e) => e.writer.name === "Tertullian" && /Ante-Nicene/.test(e.source) && /only-begotten/.test(e.text)));
  assert.ok(john.every((e) => e.source && e.title));
  assert.deepEqual(john.map((e) => e.writer.year ?? 9999), john.map((e) => e.writer.year ?? 9999).sort((a, b) => a - b), "earliest first");
  // A verse lookup only returns what touches that verse.
  assert.ok(john.every((e) => e.book === 43 && e.c1 <= 3 && e.c2 >= 3));
  assert.ok(!(await excerptsForPassage("John 3:16", "comm")).some((e) => e.v1 === 0), "chapter introductions stay with the whole chapter");
  assert.ok((await excerptsForPassage("John 3", "comm")).some((e) => e.v1 === 0));
});

test("writers: commentaries, Calvin's citations and the sermon index", async () => {
  assert.ok((await excerptsForPassage("John 3:16", "comm")).some((e) => e.writer.name === "Matthew Henry"));
  assert.ok((await excerptsForPassage("Psalm 23:1", "comm")).some((e) => /Treasury/.test(e.title) && /shepherd/i.test(e.text)));
  assert.ok((await excerptsForPassage("Galatians 2:20", "comm")).some((e) => e.writer.name === "Martin Luther" && /Graebner/.test(e.source)));
  assert.ok((await excerptsForPassage("Deuteronomy 32:35", "comm")).some((e) => /Sinners in the Hands/.test(e.title) && /Their foot shall slide/.test(e.text)));
  assert.ok((await excerptsByWriter("john-calvin", 45)).length > 100);
  assert.ok((await sermonsForPassage("Song of Solomon 6:13")).some((s) => s.number === 593 && /spurgeon\.org\/sermons\/inward-conflicts$/.test(s.url)));
  assert.ok((await searchWritings("only-begotten", { book: 43, limit: 5 })).length === 5);
});

test("timeline: years convert, and each item points to real verses", async () => {
  assert.equal(formatYear(0), "1 BC");
  assert.equal(formatYear(1), "AD 1");
  assert.equal(formatYear(ahToX(3919)), "43 BC"); // BibleData's own bce_year for this row
  assert.equal(formatYear(ahToX(3969)), "AD 8");
  assert.equal(formatSpan(-1040, -970), "1041 to 971 BC");
  assert.equal(parseTimelineRoute(timelineHash(70).slice(9)), 70);
  assert.equal(parseTimelineRoute(timelineHash(-1446).slice(9)), -1446);
  const { items } = await getTimelineItems();
  const find = (label: string, band: string) => items.find((i) => i.label === label && i.band === band)!;
  assert.equal(formatYear(find("Birth of Jesus", "nt").x1), "5 BC"); // Ussher's Annals, paragraph 6059
  assert.equal(formatYear(find("Pentecost", "nt").x1), "AD 33");
  assert.equal(formatYear(find("The Exodus", "event").x1), "1447 BC");
  assert.ok(items.some((i) => i.band === "writer" && i.writerId === "augustine-of-hippo" && i.x1 === 430));
  assert.ok(items.some((i) => i.band === "confession"));
  assert.ok((await timelineForPassage("Acts 2:1")).some((i) => i.label === "Pentecost"));
});

test("writers: citations from CCEL are marked, and objections in the Summa are left out", async () => {
  const gen = await excerptsForPassage("Genesis 1:1");
  assert.ok(gen.some((e) => e.cites && /Ante-Nicene|Nicene/.test(e.source)));
  const rom = await excerptsByWriter("thomas-aquinas", 45);
  assert.ok(rom.some((e) => /Summa/.test(e.source)));
  assert.ok(rom.every((e) => !/^(… )?Objection \d/.test(e.text)));
  const verse = await excerptsForPassage("Romans 8:28", "comm");
  assert.ok(verse.some((e) => e.writer.name === "John Calvin" && /Calvin Translation Society/.test(e.source)));
  // Dates and labels: every Fathers-series quote names one exact volume.
  for (const e of await excerptsForPassage("Hebrews 11:1")) if (/Ante-Nicene|Nicene/.test(e.source)) assert.match(e.source, /vol\. \d+,/);
});

test("glossary: definitions are quoted with sources", async () => {
  const terms = await getGlossary();
  assert.ok(terms.length > 150);
  const just = (await termById("justification"))!;
  assert.ok(just.defs.some((d) => /Easton/.test(d.source) && /forensic/.test(d.text)));
  assert.ok(just.defs.some((d) => /Westminster Larger Catechism/.test(d.source) && /free grace/.test(d.text)));
  assert.ok(just.defs.every((d) => d.source && d.text));
  const peri = (await termById("perichoresis"))!;
  assert.equal(peri.defs.length, 0);
  assert.match(peri.own, /mutual indwelling/);
  assert.equal((await termById("circumincession"))!.id, "perichoresis", "other names in a heading find the same entry");
  assert.ok(terms.every((t) => t.defs.length || t.own || t.see), "every term now has text");
  assert.equal((await termById("credobaptism"))!.see, "believers-baptism");
  assert.match((await termById("priest"))!.own, /^As an office of Christ: /);
  assert.equal((await termById("tertullian"))!.writer, "tertullian");
  assert.equal((await searchGlossary("propitiation", 1))[0].id, "propitiation");
  assert.ok(!terms.some((t) => t.defs.some((d) => /Hastings/.test(d.source))), "that file's title page says it's Schaff's dictionary");
});

test("glossary: corrected entries keep the original wording and the reason", async () => {
  const terms = await getGlossary();
  const fixed = terms.filter((t) => t.corrections?.length);
  assert.ok(fixed.length >= 70);
  assert.ok(fixed.every((t) => t.corrections!.every((c) => c.original && c.why && /^(inaccurate|contested)$/.test(c.kind))));
  const tert = (await termById("tertullian"))!;
  assert.match(tert.own, /first known writer/);
  assert.match(tert.corrections![0].original, /first coined/);
  const hell = (await termById("hell"))!;
  assert.match(hell.own, /annihilation/);
  assert.equal(hell.corrections![0].kind, "contested");
  assert.equal((await termById("penal-substitution"))!.corrections!.length, 1);
  assert.ok(!(await termById("penal-substitution"))!.aliases.includes("Penal obedience"));
});

test("glossary: terms that had no definition now name a source", async () => {
  for (const id of ["consubstantiation", "dispensationalism", "doctrine", "ecclesiology", "guilt", "kenosis", "logos", "monarchianism", "monotheism", "obedience", "ordination", "paraclete", "purgatory", "rapture", "remission", "soul", "subordinationism", "theophany"]) {
    const t = (await termById(id))!;
    assert.ok(t.defs.length && t.defs.every((d) => d.source && d.text), id);
  }
  // Every definition is public domain: none is quoted from a copyrighted dictionary.
  const { terms } = await load<{ terms: { defs: { modern?: boolean }[] }[] }>("glossary.json");
  assert.ok(terms.every((t) => t.defs.every((d) => !d.modern)));
  assert.match((await termById("rapture"))!.defs[0].source, /Morrish Bible Dictionary \(1897\)/);
  assert.match((await termById("kenosis"))!.defs[0].source, /International Standard Bible Encyclopedia \(1915\)/);
  assert.match((await termById("purgatory"))!.note!, /Protestant/);
  assert.match((await termById("logos"))!.defs[0].source, /Easton/);
});

test("older works: added with dated editions, and the excluded ones stay out", async () => {
  const index = await getWritingsIndex();
  const names = index.authors.map((a) => a.name);
  for (const n of ["Jonathan Edwards", "Thomas Manton", "John Owen", "John Gill", "Charles Hodge", "J. C. Ryle", "Philip Schaff"]) assert.ok(names.includes(n), n);
  assert.ok(index.sources.some((s) => /Goold/.test(s) && /1850/.test(s)));
  assert.ok(!index.sources.some((s) => /Atherton|Bondage|Rutherford/.test(s)), "Luther's 1931 revision and the Rutherford selection are left out");
  const owen = index.authors.find((a) => a.name === "John Owen")!;
  assert.ok(!owen.works.some(([w]) => /Pneumatologia|Sermons/i.test(w)), "files marked (c) AGES Software are left out");
  assert.ok(((await termById("arianism"))!).defs.length > 0);
});

test("church history: every event has a source and valid links", async () => {
  const events = await getChurchEvents();
  assert.ok(events.length >= 90);
  assert.ok(events.every((e) => e.source && e.summary && e.y1));
  const c = events.find((e) => e.id === "chalcedon")!;
  assert.equal(c.y1, 451);
  assert.equal(c.cat, "council");
  assert.ok(events.find((e) => e.id === "great-schism")!.quote!.includes("1054"));
  for (const cat of ["council", "creed", "schism", "reform", "shift", "turning"]) assert.ok(events.some((e) => e.cat === cat), cat);
  for (const e of events) for (const r of e.refs ?? []) assert.ok(parseReference(r), r);
});

test("creeds: traditions are covered, with original text and page marks", async () => {
  const { docs } = await getCreedIndex();
  for (const t of ["Roman Catholic", "Eastern Orthodox", "Lutheran", "Reformed", "Anglican", "Baptist", "Methodist"]) assert.ok(docs.some((d) => d.tradition === t), t);
  const nicene = (await getCreed("nicene-creed"))!;
  assert.ok(nicene.blocks.some((b) => b[0] === "2" && /ΠΑΤΕΡΑ/.test(b[1])));
  assert.ok(nicene.blocks.some((b) => b[0] === "pg"));
  assert.ok((await creedsCiting(43, 1, 3)).length > 0);
});

test("ancient texts: Septuagint Psalm numbers shift, and the Vulgate follows them", async () => {
  assert.deepEqual(lxxPsalms(23), [22]);
  assert.deepEqual(lxxPsalms(116), [114, 115]);
  const [p] = await lxxChapters(19, 23);
  assert.equal(p.chapter, 22);
  assert.ok(p.verses[0][1].includes("Κύριος ποιμαίνει"));
  assert.ok((await vulgateChapters(1, 1))[0].verses[0][1].startsWith("In principio"));
  assert.equal((await lxxChapters(21, 1)).length, 0, "this digital Swete has no Ecclesiastes");
});

test("word links: the BSB is tagged to the same Strong's numbers as the Greek", async () => {
  const tags = await taggedVerse(43, 3, 16);
  const son = tags.find((t) => t.text.startsWith("Son"))!;
  assert.ok(sameStrong(son.strong, "G5207"));
  assert.ok(sameStrong("G0026", "G26a"));
  assert.ok((await taggedVerse(1, 1, 1)).some((t) => t.strong === "H430"));
});

test("editions: known differences show up", async () => {
  const comma = await verseVariants(62, 5, 7);
  assert.ok(comma.some((w) => w[3] === "TR"), "the Comma Johanneum is only in the TR");
  const jn = await verseVariants(43, 1, 18);
  assert.ok(jn.some((w) => /huios/.test(w[4])));
  assert.ok((await getDisputed()).some((d) => d.ref === "1 John 5:7-8"));
});

test("deuterocanon, primary texts and synopsis load", async () => {
  const dc = await getDeuterocanon();
  const tob = dc.books.find((b) => b.id === "tobit")!;
  assert.ok(tob.dra && tob.kjv && tob.lxx);
  const af = await getApostolic();
  const clem = af.works.find((w) => w.id === "1-clement")!;
  assert.ok(clem.chapters.find((c) => c.n === "1")!.eng.length > 100);
  assert.ok(clem.chapters.find((c) => c.n === "1")!.greek.length > 1);
  const jo = await getJosephus();
  assert.equal(jo.works.find((w) => w.id === "antiquities")!.books.length, 20);
  const syn = await getSynopsis();
  assert.ok(syn.pericopes.length > 300);
});

test("citations: series, volume and page are read from the source line", () => {
  const parsed = parseSourceLine("Ante-Nicene Fathers, vol. 3, ed. Roberts and Donaldson (1885–96)");
  assert.equal(parsed.container, "Ante-Nicene Fathers");
  assert.equal(parsed.volume, "3");
  assert.equal(parsed.editors, "Roberts and Donaldson");
  const rec = { id: "x", kind: "section" as const, author: "Tertullian", title: "Against Praxeas", ...parsed, pages: "598" };
  assert.match(formatCitation(rec, "sbl"), /ANF 3:598/);
  assert.match(formatCitation(rec, "chicago"), /Tertullian, “Against Praxeas,” in Ante-Nicene Fathers, vol\. 3/);
  assert.match(formatCitation(rec, "bibtex"), /@incollection/);
  assert.match(formatCitation(rec, "ris"), /TY  - CHAP/);
  assert.match(exportAll([rec], "ris"), /ER  - /);
});

test("excerpts carry print pages, and doubtful works are flagged", async () => {
  const shards = await getDoctrine();
  assert.ok(shards["arianism"]);
  const some = Object.values(shards["arianism"].s)[0];
  const ex = await excerptsAt(some.slice(0, 1));
  assert.ok(ex[0].text.length > 0);
  assert.ok(workCaution("Epistle of Pseudo-Ignatius to the Tarsians"));
  assert.equal(workCaution("Against Praxeas"), "");
  assert.match(editionNote("Ante-Nicene Fathers, vol. 3, ed. Roberts and Donaldson (1885–96)"), /Modern critical editions/);
  assert.equal(writerTradition((await writerById("martin-luther"))!), "Lutheran");
});

test("research mode: quotes are checked word for word and made-up ones fail", async () => {
  const a = await checkResearch({
    summary: "s",
    claims: [
      { text: "real creed", sources: [{ type: "creed", doc: "westminster-shorter", quote: "is to glorify God, and to enjoy him forever" }] },
      { text: "fake creed", sources: [{ type: "creed", doc: "westminster-shorter", quote: "this sentence was never written in the catechism at all" }] },
      { text: "bad verse", sources: [{ type: "scripture", ref: "John 99:1" }] },
      { text: "good verse", sources: [{ type: "scripture", ref: "John 3:16" }] },
      { text: "event", sources: [{ type: "event", event: "nicaea-1" }] },
      { text: "no source", sources: [] },
    ],
    gaps: ["g"],
  }, "BSB");
  assert.deepEqual(a!.claims.map((c) => c.supported), [true, false, false, true, true, false]);
  assert.equal(await checkResearch("not json", "BSB"), null);
});

test("guides carry five honest source labels, and old guides are relabeled", async () => {
  const g = await generateGuide({ input: "Matthew 18:21-35", format: "smallgroup", lens: "reformed", translation: "BSB", includeViews: true, includeCrossRefs: true });
  const by = (k: string) => g.sections.filter((s) => s.kind === k).map((s) => s.origin);
  assert.ok(by("passage").every((o) => o === "quoted"));
  assert.ok(by("questions").every((o) => o === "prompt"));
  assert.ok(by("crossrefs").every((o) => o === "found"));
  assert.ok(!g.sections.some((s) => s.origin === "assembled"));
  const md = guideToMarkdown(await resolveGuide(g));
  assert.match(md, /Quoted from a source/);
  assert.match(md, /Question we wrote/);
  const old = sanitizeGuide({ id: "x", title: "Old", format: "sermon", lens: "all", translation: "BSB", sections: [
    { id: "a", kind: "questions", heading: "Q", origin: "assembled", items: [{ text: "Why?" }] },
    { id: "b", kind: "crossrefs", heading: "R", origin: "assembled" },
    { id: "c", kind: "views", heading: "V", origin: "assembled" },
  ] })!;
  assert.deepEqual(old.sections.map((s) => s.origin), ["prompt", "found", "quoted"]);
  assert.equal(shownOrigin({ origin: "assembled", kind: "passage" }), "quoted");
});

test("lens picker knows which traditions have sources for a passage", async () => {
  const s = await lensSources("John 3:16");
  assert.ok(Object.keys(s).length > 0);
  for (const v of Object.values(s)) assert.ok(v!.confessions + v!.writers > 0);
  assert.deepEqual(await lensSources("not a passage"), {});
});

test("Word export has real footnotes", () => {
  const g: any = { title: "T & G", subtitle: "s", translation: "BSB", notice: "n", sections: [
    { id: "1", kind: "passage", heading: "John 3:16", origin: "assembled", ref: "John 3:16", verses: [{ verse: 16, text: "For God so loved" }] },
    { id: "2", kind: "views", heading: "Augustine", origin: "assembled", items: [{ label: "Augustine, City of God. Nicene and Post-Nicene Fathers, Series 1, vol. 2 (1886–89)", text: "Two loves" }] },
    { id: "3", kind: "text", heading: "Draft", origin: "ai", body: "A draft" },
  ] };
  const { document, footnotes } = guideDocumentXml(g);
  assert.equal((document.match(/w:footnoteReference /g) ?? []).length, 2);
  assert.match(footnotes, /City of God/);
  assert.match(document, /T &amp; G/);
  const zip = guideToDocx(g);
  assert.equal(new TextDecoder().decode(zip.slice(0, 2)), "PK");
});

test("dating: disputed items name their sources", async () => {
  const c = await getChronology();
  const ex = c.items.find((i) => i.id === "exodus")!;
  assert.equal(ex.views.length, 2);
  assert.ok(ex.views.every((v) => v.source));
  assert.ok(c.books.some((b) => b.book === "Daniel"));
});

test("covenant lens: it's offered, and prompts explain it", async () => {
  assert.ok(LENS_IDS.includes("covenant"));
  assert.equal(lensName("covenant"), "Covenant / Federal");
  const guide = await generateGuide({ input: "Genesis 15:1-6", format: "exegetical", lens: "covenant" });
  assert.equal(guide.lens, "covenant");
  assert.match(JSON.stringify(guide.sections), /Covenant \/ Federal teachers/);
  assert.match(await insightPrompt("Genesis 15:6", "BSB", "covenant"), /federal heads/);
  assert.match(await exegesisStagePrompt("Genesis 15:6", "BSB", "covenant", { id: "overview", label: "" }), /federal heads/);
});

test("exegesis: the prompt carries the original language, and replies are checked", async () => {
  const prompt = await exegesisStagePrompt("John 1:1", "BSB", "reformed", { id: "verses", label: "", from: 0, to: 1 });
  assert.match(prompt, /\[G3056 /);
  assert.equal(coerceExegesis("nope"), null);
  const e = coerceExegesis({ thesis: "t", verses: [{ ref: "John 1:1", comment: "c" }], words: [{ word: "x", strong: "G3056" }], sources: [] })!;
  assert.equal(e.verses.length, 1);
  assert.deepEqual(await strayWords("John 1:1", [{ strong: "G3056" }, { strong: "G26" }]), ["G26"]);
});

test("explore: the prompt holds the section and lens, and sources are checked", async () => {
  const p = await explorePrompt({ heading: "Background to research", kind: "text", text: "Who wrote this?", refs: ["Romans 8"], lens: "covenant", translation: "BSB" }, "Expand");
  assert.match(p, /Who wrote this/);
  assert.match(p, /lookup_dictionary/);
  assert.equal(coerceExplore({}), null);
  assert.equal(coerceExplore({ body: "b", gaps: ["g"] })!.gaps.length, 1);
  const hits = await lookupDictionary("Pharisees");
  assert.ok(hits.length >= 1 && hits[0].text.length > 100);
  const quote = hits[0].text.split(/\s+/).slice(3, 12).join(" ");
  const checked = await checkSources([{ type: "dictionary", name: "Pharisees", quote }, { type: "dictionary", name: "Pharisees", quote: "these words are not in the entry at all" }, { type: "josephus", quote: "the family from which I am derived is not an ignoble one" }], "BSB");
  assert.deepEqual(checked.map((c) => c.ok), [true, false, true]);
  const tools = aiTools("BSB").map((t) => t.name);
  for (const t of ["lookup_dictionary", "search_josephus", "book_background"]) assert.ok(tools.includes(t), t);
});

test("exegesis steps: long passages split up, and parts fold together", async () => {
  const plan = await exegesisPlan("Romans 8", "BSB");
  assert.equal(plan[0].id, "overview");
  assert.equal(plan.at(-1)!.id, "theology");
  const middle = plan.filter((x) => x.id === "verses");
  assert.ok(middle.length >= 3);
  assert.equal(middle.at(-1)!.to, 39);
  const short = await exegesisPlan("John 3:16", "BSB");
  assert.equal(short.length, 3);
  let e = mergeExegesis(emptyExegesis(), { thesis: "t", structure: [{ verses: "1", point: "p" }] });
  e = mergeExegesis(e, { verses: [{ ref: "John 3:16", comment: "c" }], words: [{ word: "a", strong: "G26" }] });
  e = mergeExegesis(e, { verses: [{ ref: "John 3:17", comment: "d" }], words: [{ word: "a", strong: "G26" }] });
  assert.equal(e.thesis, "t");
  assert.equal(e.verses.length, 2);
  assert.equal(e.words.length, 1, "a repeated word appears once");
  assert.doesNotMatch(await exegesisStagePrompt("John 3:16", "BSB", "all", { id: "overview", label: "" }, "", false), /You can look things up/);
});

test("AI replies: notes from lookups and cut-off replies can still be read", () => {
  assert.deepEqual(parseJsonReply('I will check that.\n\n{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonReply('Looking at {this} first.\n\n{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonReply('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(repairJson('{"a":"one","b":[{"c":"two"},{"c":"thr'), { a: "one", b: [{ c: "two" }, { c: "thr" }] });
  assert.deepEqual(repairJson('{"a":"one","b":'), { a: "one" });
  assert.equal(repairJson("no json here"), null);
});

test("AI tools stay inside the platform's rules", () => {
  for (const t of aiTools("BSB")) {
    assert.match(t.name, /^[A-Za-z0-9_-]{1,128}$/);
    assert.ok(new TextEncoder().encode(t.description).length <= 1024, t.name);
    assert.ok(new TextEncoder().encode(JSON.stringify(t.inputSchema ?? {})).length <= 4096, t.name);
  }
});

test("passage search: finds the word, its forms, and the Hebrew or Greek behind it", async () => {
  const love = (await searchPassage("1 John 4:7-12", "love", "BSB", "reformed"))!;
  assert.ok(love.direct);
  assert.ok(love.verses.length >= 3);
  assert.ok(love.originals.some((o) => o.strong === "G25"), "agapaō");
  assert.ok(love.originals.some((o) => o.strong === "G26"), "agapē");
  assert.ok(love.originals.find((o) => o.strong === "G26")!.uses[0].ref.startsWith("1 John 4"));
  const re = queryPattern("law")!;
  assert.ok(re.test("the law of God"));
  assert.ok(re.test("laws"));
  assert.ok(!re.test("lawyer"), "a longer word isn't a match");
  assert.ok(queryPattern("righteousness")!.test("the righteous"));
  assert.ok(queryPattern("love")!.test("loving"));
  assert.equal(queryPattern("a"), null);
});

test("passage search: a different tag gloss still points to the likely word", async () => {
  const mercy = (await searchPassage("Psalm 136:1-9", "mercy", "KJV"))!;
  assert.equal(mercy.originals[0].strong, "H2617");
  assert.equal(mercy.originals[0].how, "likely");
  const law = (await searchPassage("Romans 8:1-11", "law", "BSB"))!;
  assert.equal(law.originals[0].how, "here");
  assert.ok(!law.originals.some((o) => o.how === "likely"), "a verse already explained by its tag adds no guesses");
});

test("passage search: searching by Strong's number or original word", async () => {
  const byId = (await searchPassage("John 1:1-5", "G3056", "BSB"))!;
  assert.equal(byId.originals[0].strong, "G3056");
  assert.equal(byId.originals[0].how, "asked");
  assert.equal(byId.originals[0].uses.length, 3);
  const byName = (await searchPassage("John 1:1-5", "logos", "BSB"))!;
  assert.equal(byName.originals[0].strong, "G3056");
});

test("passage search: a topic that isn't in the text says so, and the AI is told", async () => {
  const none = (await searchPassage("John 1:1-5", "Trinity", "BSB", "reformed"))!;
  assert.equal(none.direct, false);
  assert.equal(none.verses.length, 0);
  const p = await topicPrompt("John 1:1-5", "Trinity", "BSB", "reformed");
  assert.match(p, /found no direct match/);
  assert.match(await topicPrompt("Romans 3:21-26", "righteousness", "BSB", "covenant"), /federal heads/);
  assert.match(await topicPrompt("Romans 3:21-26", "righteousness", "BSB", "covenant", false), /no lookup tools/);
  assert.equal(await searchPassage("John 1:1", "x", "BSB"), null);
});

test("topic reading: replies are shaped, and verses outside the selection are caught", async () => {
  assert.equal(coerceTopicReading({}), null);
  const r = coerceTopicReading({ definition: "d", occurrences: [{ ref: "John 1:1", word: "w" }], debated: ["x"] })!;
  assert.equal(r.occurrences.length, 1);
  assert.deepEqual(await versesOutside("John 1:1-5", "BSB", ["John 1:2", "John 3:16"]), ["John 3:16"]);
});

test("echoes: Hebrew and Greek links come out of the data", async () => {
  const b = JSON.parse(await fs.promises.readFile("public/data/scholar/echo-bridge.json", "utf8")).b;
  const top = (id: string) => b[id].map((x: [string, number, number]) => x[0]);
  assert.ok(top("G4501").includes("H2719"), "rhomphaia renders the word for sword");
  assert.ok(top("G3042").includes("H7458"), "limos renders the word for famine");
  assert.ok(top("G2288").includes("H1698"), "thanatos often renders the word for plague");
  assert.ok(top("H1285").includes("G1242"), "berit is rendered diathēkē");
});

test("echoes: Revelation 6 finds its Old Testament background", async () => {
  const all = (await findEchoes("Revelation 6:1-8"))!;
  const ot = all.results.filter((r) => r.book <= 39);
  const rank = (label: string) => ot.findIndex((r) => r.label === label) + 1;
  for (const l of ["Zechariah 6", "Ezekiel 14", "Ezekiel 5"]) assert.ok(rank(l) >= 1 && rank(l) <= 8, `${l} ranks ${rank(l)}`);
  for (const l of ["Deuteronomy 32", "Deuteronomy 28", "Leviticus 26", "Zechariah 1", "Jeremiah 15"]) assert.ok(rank(l) >= 1, `${l} is found`);
  const one = (await findEchoes("Revelation 6:8"))!;
  const firsts = one.results.filter((r) => r.book <= 39).slice(0, 5).map((r) => r.label);
  assert.ok(firsts.includes("Ezekiel 14") && firsts.includes("Ezekiel 5"), firsts.join());
  const ez = one.results.find((r) => r.label === "Ezekiel 14")!;
  assert.equal(ez.fromVerse?.count, 4);
  assert.ok(ez.xrefs.some((x) => x.to.startsWith("Ezekiel 14")));
});

test("echoes: other passages find the links people expect", async () => {
  assert.equal((await findEchoes("Revelation 13:1-4"))!.results.find((r) => r.book <= 39)!.label, "Daniel 7");
  assert.equal((await findEchoes("Hebrews 8:6-13"))!.results.find((r) => r.book <= 39)!.label, "Jeremiah 31");
  assert.equal((await findEchoes("Isaiah 53:1-12"))!.results[0].label, "Acts 8");
  const without = (await findEchoes("Revelation 6:8", ["G4501"]))!;
  assert.ok(!without.results.find((r) => r.label === "Ezekiel 14")!.terms.includes("sword"), "a word left out isn't counted");
  assert.equal(await findEchoes("Nothing 1:1"), null);
});

test("echoes: side by side shows where the Greek and Hebrew differ", async () => {
  const s = (await findEchoes("Revelation 6:8"))!;
  const c = await echoCompare("Revelation 6:8", s.results.find((r) => r.label === "Ezekiel 14")!, "BSB");
  assert.ok(c.source.length === 1);
  assert.ok(c.target.some((v) => v.greek?.some((w) => w.on)));
  assert.ok(c.renderings.some((x) => x.ref === "Ezekiel 14:21" && x.id === "H1698"), JSON.stringify(c.renderings));
  assert.ok(!c.renderings.some((x) => x.id === "H7458"), "famine and hunger are the same sense, so no note");
});

test("style counts: features are counted, not judged", async () => {
  const s = (await styleProfile("Revelation 6:1-8", "BSB"))!;
  assert.equal(s.verseCount, 8);
  assert.ok(s.numbers.some((n) => n.word === "fourth"));
  assert.ok(s.colors.some((n) => n.word === "white") && s.colors.some((n) => n.word === "black"));
  assert.ok(s.formulas.some((f) => /I looked/.test(f.label) && f.count >= 2));
  assert.ok(s.phrases.length > 0);
  const p = await genrePrompt("Revelation 6:1-8", "BSB");
  assert.match(p, /style_counts/);
  assert.equal(coerceGenre({}), null);
  assert.equal(coerceGenre({ primary: "Apocalyptic vision", signals: [{ ref: "Revelation 6:1" }] })!.signals.length, 1);
});

test("symbol grades: the app decides what counts as checked", async () => {
  const echoes = await findEchoes("Revelation 6:1-8");
  const raw = coerceSymbols({ symbols: [{ symbol: "pale horse", ref: "Revelation 6:8", drawsOn: [
    { ref: "Ezekiel 14:21", grade: "theme", note: "n" }, { ref: "Ruth 1:1", grade: "wording", note: "claimed" }, { ref: "Ruth 2:1", grade: "tradition", note: "t" }, { ref: "Ruth 3:1", grade: "nonsense", note: "x" },
  ] }] })!;
  const g = gradeSymbols(raw, echoes).symbols[0].drawsOn;
  const by = (ref: string) => g.find((d) => d.ref === ref)!;
  assert.equal(by("Ezekiel 14:21").grade, "wording", "evidence raises the grade");
  assert.ok(by("Ezekiel 14:21").evidence!.length > 0);
  assert.equal(by("Ruth 1:1").grade, "theme", "a claim without evidence is lowered");
  assert.equal(by("Ruth 1:1").downgraded, true);
  assert.equal(by("Ruth 2:1").grade, "tradition");
  const doubted = gradeSymbols(coerceSymbols({ symbols: [{ symbol: "x", drawsOn: [{ ref: "Ezekiel 14:21", grade: "speculative", note: "n" }] }] })!, echoes).symbols[0].drawsOn[0];
  assert.equal(doubted.grade, "wording");
  assert.equal(doubted.aiGrade, "speculative", "the AI's doubt stays visible");
  assert.equal(by("Ruth 3:1").grade, "theme");
  const p = await symbolPrompt("Revelation 6:1-8", "BSB", "covenant");
  assert.match(p, /preterist, historicist, futurist and idealist/);
  assert.match(p, /federal heads/);
  assert.match(p, /Ezekiel 14/);
  assert.doesNotMatch(await symbolPrompt("Isaiah 53:1-3", "BSB", "all"), /preterist/);
});

// ---------- The people database, checked against lists copied from Scripture rather than from the build ----------
const peopleFile = () => JSON.parse(fs.readFileSync("public/data/figures.json", "utf8")) as any[];
function peopleIndex() {
  const list = peopleFile();
  const byId = new Map(list.map((f) => [f.id, f]));
  const namesOf = (f: any) => new Set([f.name, ...(f.altNames ? f.altNames.split(", ") : [])].map((n: string) => n.toLowerCase()));
  const named = (n: string) => list.filter((f) => namesOf(f).has(n.toLowerCase()));
  const walk = (chain: string[], step: "children" | "parents", start?: any) => {
    let best = 0;
    for (const first of start ? [start] : named(chain[0])) {
      let cur = first, n = 0;
      for (const nm of chain.slice(start ? 0 : 1)) {
        const nx = cur[step].map((c: string) => byId.get(c)).find((f: any) => f && namesOf(f).has(nm.toLowerCase()));
        if (!nx) break;
        cur = nx; n++;
      }
      best = Math.max(best, n);
    }
    return best;
  };
  return { list, byId, named, walk };
}

test("people: genealogies copied from Scripture walk through unbroken", () => {
  const { walk } = peopleIndex();
  const lines: [string, string][] = [
    ["Genesis 5", "Adam Seth Enosh Kenan Mahalalel Jared Enoch Methuselah Lamech Noah Shem"],
    ["Genesis 11 and 25", "Shem Arphaxad Shelah Eber Peleg Reu Serug Nahor Terah Abraham Isaac Jacob Judah"],
    ["Ruth 4:18-22", "Judah Perez Hezron Ram Amminadab Nahshon Salmon Boaz Obed Jesse David"],
    ["1 Chronicles 3:10-16", "David Solomon Rehoboam Abijah Asa Jehoshaphat Jehoram Ahaziah Joash Amaziah Uzziah Jotham Ahaz Hezekiah Manasseh Amon Josiah Jehoiakim Jehoiachin"],
    ["Matthew 1", "Abraham Isaac Jacob Judah Perez Hezron Ram Amminadab Nahshon Salmon Boaz Obed Jesse David Solomon Rehoboam Abijah Asa Jehoshaphat Joram Uzziah Jotham Ahaz Hezekiah Manasseh Amon Josiah Jeconiah Shealtiel Zerubbabel Abiud Eliakim Azor Zadok Achim Eliud Eleazar Matthan Jacob Joseph Jesus"],
  ];
  for (const [src, line] of lines) {
    const names = line.split(" ");
    assert.equal(walk(names, "children"), names.length - 1, src);
  }
});

test("people: Luke 3 walks from Joseph to Adam", () => {
  const { walk, named } = peopleIndex();
  const joseph = named("Joseph").find((f) => f.children.includes("jesus-christ"));
  const line = "Heli Matthat Levi Melchi Jannai Joseph Mattathias Amos Nahum Esli Naggai Maath Mattathias Semein Josech Joda Joanan Rhesa Zerubbabel Shealtiel Neri Melchi Addi Cosam Elmadam Er Joshua Eliezer Jorim Matthat Levi Simeon Judah Joseph Jonam Eliakim Melea Menna Mattatha Nathan David Jesse Obed Boaz Sala Nahshon Amminadab Ram Hezron Perez Judah Jacob Isaac Abraham Terah Nahor Serug Reu Peleg Eber Shelah Cainan Arphaxad Shem Noah Lamech Methuselah Enoch Jared Mahalalel Cainan Enosh Seth Adam".split(" ");
  assert.equal(walk(line, "parents", joseph), line.length);
});

test("people: parents and spouses match the verses", () => {
  const { byId, named } = peopleIndex();
  const parentsOf = (name: string, ids?: string) => {
    const f = ids ? byId.get(ids) : named(name).sort((a, b) => b.parents.length - a.parents.length)[0];
    return f.parents.map((p: string) => byId.get(p).name);
  };
  const expects: [string, string[]][] = [["Moses", ["Amram", "Jochebed"]], ["Isaac", ["Abraham", "Sarah"]], ["Ishmael", ["Abraham", "Hagar"]], ["Samuel", ["Elkanah", "Hannah"]], ["Solomon", ["David", "Bathsheba"]], ["Rehoboam", ["Solomon", "Naamah"]], ["Hezekiah", ["Ahaz", "Abi"]], ["Absalom", ["David", "Maacah"]]];
  for (const [who, want] of expects) for (const w of want) assert.ok(parentsOf(who).includes(w), `${who} and ${w}: ${parentsOf(who)}`);
  for (const [mother, kids] of [["Leah", "Reuben Simeon Levi Judah Issachar Zebulun Dinah"], ["Rachel", "Joseph Benjamin"], ["Bilhah", "Dan Naphtali"], ["Zilpah", "Gad Asher"]] as const) {
    const m = named(mother).sort((a, b) => b.children.length - a.children.length)[0];
    const have = m.children.map((c: string) => byId.get(c).name);
    for (const k of kids.split(" ")) assert.ok(have.includes(k), `${mother}: ${k}`);
  }
  const david = byId.get("david-1");
  assert.ok(!david.parents.some((p: string) => byId.get(p).name === "Nahash"), "Scripture doesn't name David's mother");
  const wives = david.spouses.map((s: string) => byId.get(s).name);
  for (const w of "Michal Abigail Ahinoam Maacah Haggith Abital Eglah Bathsheba".split(" ")) assert.ok(wives.includes(w), w);
});

test("people: Scripture's own differences stay visible, and verse-stated years win", () => {
  const { byId, named } = peopleIndex();
  const jesus = byId.get("jesus-christ");
  const joseph = jesus.parents.map((p: string) => byId.get(p)).find((f: any) => f.name === "Joseph");
  assert.equal(jesus.parentLinks[joseph.id].kind, "legal");
  const fathers = joseph.parents.map((p: string) => byId.get(p).name).sort();
  assert.deepEqual(fathers, ["Heli", "Jacob"]);
  assert.match(joseph.parentLinks[joseph.parents[0]].note, /more than one father/);
  const noah = named("Noah").find((f) => f.lifespan);
  assert.match(noah.lifespan, /^950 years \(Genesis 9:29\)/);
  assert.equal(noah.am.to - noah.am.from, 950);
  for (const [n, y] of [["Adam", 930], ["Methuselah", 969], ["Abraham", 175], ["Isaac", 180], ["Moses", 120]] as const) {
    assert.ok(named(n).some((f) => f.lifespan?.startsWith(`${y} years`)), n);
  }
});

test("people: errors found in the warning review stay fixed", () => {
  const { list, byId, named } = peopleIndex();
  const parentsOf = (f: any) => f.parents.map((p: string) => byId.get(p));
  // Matthew 1:15 says Matthan fathered Jacob. TIPNR's nine inferred generations between them are gone.
  const joseph = named("Joseph").find((f) => f.children.includes("jesus-christ"));
  const jacob = parentsOf(joseph).find((f: any) => f.name === "Jacob");
  const matthan = parentsOf(jacob).find((f: any) => f.name === "Matthan");
  assert.ok(matthan && !jacob.parentLinks[matthan.id].kind, "Matthan is Jacob's father");
  assert.ok(!list.some((f) => /^(Ancestor of Joseph|A descendant of Ithamar)/.test(f.name)), "no inferred people");
  // People inferred from verses that don't refer to them are gone.
  for (const n of ["Father of Lazarus", "Wife of Heli", "Father of Barnabas"]) assert.ok(!named(n).length, n);
  // Genesis 11:12 and Luke 3:35-36 differ, and both stay.
  const shelah = named("Shelah").find((f) => parentsOf(f).some((p: any) => p.name === "Cainan"));
  assert.match(shelah.parentLinks[shelah.parents[0]].note, /more than one father/);
  assert.equal(shelah.parents.length, 2);
  // Genesis 19:36: Lot was Moab's father as well as his grandfather.
  const moab = named("Moab")[0];
  const lot = parentsOf(moab).find((f: any) => f.name === "Lot");
  assert.ok(lot && moab.parentLinks[lot.id].explicit && !moab.parentLinks[lot.id].kind);
  // 1 Samuel 14:51 makes Ner Kish's brother. Luke 1:5 makes Elizabeth, not Zechariah, a daughter of Aaron.
  const kish = named("Kish").find((f) => f.children.some((c: string) => byId.get(c).name === "Saul"));
  assert.ok(!parentsOf(kish).some((p: any) => p.name === "Ner"));
  for (const z of named("Zechariah")) assert.ok(!parentsOf(z).some((p: any) => p.name === "Aaron"), z.id);
  // A step in Luke's line can run across two verses, and the plainer verse is cited where there is one.
  const kenan = named("Kenan")[0];
  assert.deepEqual(Object.values(kenan.parentLinks).map((l: any) => l.refs[0]), ["Genesis 5:9"]);
  const naggai = named("Naggai")[0];
  assert.deepEqual(Object.values(naggai.parentLinks).map((l: any) => l.refs[0]), ["Luke 3:25-26"]);
  // A line of descent cites a verse for every step.
  const uzziah = named("Uzziah").find((f) => f.parents.length > 1);
  const skip = Object.values(uzziah.parentLinks).find((l: any) => l.kind === "descendant") as any;
  assert.ok(skip.refs.length >= 4 && /Matthew 1:8/.test(skip.refs[0]));
  // Names Scripture uses, not names from elsewhere.
  const called = (n: string) => list.filter((f) => f.name === n);
  assert.ok(called("Mizraim").length && !called("Egypt").length);
  assert.ok(called("Daughter of Herodias").length && !called("Salome").some((f) => f.scriptures[0].ref.startsWith("Matthew 14")));
  // Isaiah 20:1's Sargon is his own person, not another name for Sennacherib.
  assert.ok(called("Sargon").length);
});

test("people: every record is sound, and old saved ids still work", () => {
  const { list, byId } = peopleIndex();
  assert.ok(list.length > 3000);
  assert.equal(new Set(list.map((f) => f.id)).size, list.length);
  const aliases = JSON.parse(fs.readFileSync("public/data/person-aliases.json", "utf8"));
  for (const target of Object.values(aliases)) assert.ok(byId.has(target as string), String(target));
  for (const f of list) {
    for (const k of ["parents", "spouses", "children", "siblings"]) for (const id of f[k]) assert.ok(byId.has(id), `${f.id} ${k} ${id}`);
    for (const p of f.parents) assert.ok(byId.get(p).children.includes(f.id), `${f.id} and ${p}`);
    for (const s of f.spouses) assert.ok(byId.get(s).spouses.includes(f.id), `${f.id} and ${s}`);
    for (const l of Object.values(f.parentLinks) as any[]) if (l.explicit) assert.ok(l.refs.length > 0, f.id);
  }
  // No one is their own ancestor.
  const seen = new Map<string, number>();
  const visit = (id: string): void => {
    seen.set(id, 1);
    const f = byId.get(id);
    for (const p of f.parents) {
      if (f.parentLinks[p]?.kind === "descendant") continue;
      assert.notEqual(seen.get(p), 1, `cycle at ${f.id}`);
      if (!seen.has(p)) visit(p);
    }
    seen.set(id, 2);
  };
  for (const f of list) if (!seen.has(f.id)) visit(f.id);
});

test("book guides: counted figures, quoted witnesses and credits hold up", async () => {
  const { getBookGuide, guideBooks, guideDigest } = await import("../src/core/bookguide");
  const { henryCompletedBy } = await import("../src/core/writings");
  // Every book of the Bible has a guide.
  assert.deepEqual(await guideBooks(), Array.from({ length: 66 }, (_, i) => 1 + i));
  // The Psalm titles are read from STEP's Hebrew, since the app's verse data leaves them out: the usual counts.
  const ps = (await getBookGuide(19))!;
  assert.equal(ps.psalmTitles?.titled, 116);
  assert.deepEqual(Object.fromEntries(ps.psalmTitles!.names.map((x) => [x.name, x.psalms.length])), { David: 73, Asaph: 12, "the sons of Korah": 11, Solomon: 2, Moses: 1, Heman: 1, Ethan: 1, Jeduthun: 3 });
  assert.ok(ps.psalmTitles!.names[0].psalms.includes(51) && !ps.psalmTitles!.names[0].psalms.includes(1));
  // Psalm 145's missing "nun" verse is listed, not counted.
  assert.ok(ps.textual.hebrew!.added.some((x) => x.at === "145:13"));
  // Daniel 2:4-7:28 is Aramaic, and Jeremiah 10:11.
  const dan = (await getBookGuide(27))!;
  assert.ok(dan.glance.aramaicWords! > 3000 && dan.glance.aramaicWords! < dan.glance.words);
  assert.equal((await getBookGuide(24))!.glance.aramaicWords, 15);
  assert.match(dan.notes.reception ?? "", /among the Writings/);
  assert.deepEqual((await getBookGuide(20))!.self, ["1:1", "10:1", "22:17", "24:23", "25:1", "30:1", "31:1"]);
  assert.deepEqual((await getBookGuide(35))!.self, ["1:1", "2:2"]);
  assert.match((await getBookGuide(23))!.notes.author ?? "", /Cyrus/);
  assert.ok((await getBookGuide(23))!.witnesses.some((w) => w.cite === "Antiquities of the Jews 11.1.2" && w.url === "#josephus-antiquities-11-1"));
  // The history books: the records each names, found by wording and checked in the Hebrew.
  const k1 = (await getBookGuide(11))!, c2 = (await getBookGuide(14))!;
  assert.deepEqual(k1.sources?.map((x) => [x.name, x.refs.length]), [["The book of the acts of Solomon", 1], ["The book of the chronicles of the kings of Israel", 7], ["The book of the chronicles of the kings of Judah", 4]]);
  assert.deepEqual(c2.sources?.find((x) => x.name === "The book of the kings of Israel")?.refs, ["20:34", "33:18"]);
  assert.deepEqual((await getBookGuide(6))!.self, ["1:1", "24:26"]);
  const ezra = (await getBookGuide(15))!;
  assert.equal(ezra.selfKind, "memoir");
  assert.deepEqual(ezra.self, ["1:1", "7:27", "7:28"]);
  // Saul's age at 1 Samuel 13:1 is missing from the Leningrad Codex; STEP's numbers come from elsewhere and aren't counted.
  assert.ok((await getBookGuide(9))!.textual.hebrew!.added.some((x) => x.at === "13:1" && x.kind === "X"));
  const esther = (await getBookGuide(17))!;
  assert.match(esther.notes.reception ?? "", /never names God/);
  assert.equal(esther.links.quotedBy.length, 0);
  assert.ok(esther.witnesses.some((w) => w.writer === "athanasius-of-alexandria" && /Esther, and Judith/.test(w.text)));
  // Genesis is counted in the Leningrad Codex: the Septuagint's "let us go into the field" (4:8) is listed, not counted,
  // and each word is measured against the rest of the Old Testament.
  const gen = (await getBookGuide(1))!;
  assert.equal(gen.testament, "OT");
  assert.deepEqual(gen.textual.hebrew?.added.map((x) => [x.at, x.kind]), [["4:8", "X"]]);
  assert.equal(gen.chapters[3].words + 2, JSON.parse(fs.readFileSync("public/data/words/01.json", "utf8"))[3].flat().length);
  const yalad = gen.keywords.find((k) => k.id === "H3205")!;
  assert.equal(yalad.here, "fathered");
  assert.ok(yalad.nt > yalad.n && yalad.translit === "yalad");
  assert.equal(gen.selfKind, "opening");
  assert.deepEqual((await getBookGuide(2))!.self.slice(0, 3), ["1:1", "17:14", "24:4"]);
  // Where the New Testament quotes the book, and where the scribes' margin reads another word than the one written.
  assert.ok((await getBookGuide(3))!.links.quotedBy.some((q) => q.at === "19:18" && q.ref === "Matthew 22:39"));
  const deut = (await getBookGuide(5))!;
  const r510 = deut.textual.hebrew!.readings.find((r) => r.at === "5:10")!;
  assert.match(r510.english, /my/);
  assert.match(r510.writtenEnglish, /his/);
  assert.ok(deut.textual.hebrew!.readings.every((r) => r.translit === r.translit.toLowerCase()));
  // The books of Moses share the dating views given under Genesis.
  assert.equal(deut.datingAs, "Genesis");
  assert.ok(deut.dating && gen.dating && gen.datingAs === undefined);
  assert.ok(deut.witnesses.some((w) => w.writer === "josephus" && w.url === "#josephus-apion-1-1" && /five belong to Moses/.test(w.text)));
  const two = (await getBookGuide(63))!;
  assert.equal(two.glance.words, 245);
  // 2 John uses ἀλήθεια five times, all in verses 1 to 4.
  const truth = two.keywords.find((k) => k.id === "G225")!;
  assert.equal(truth.n, 5);
  assert.ok(truth.refs.every((r) => ["1:1", "1:2", "1:3", "1:4"].includes(r)));
  const nine = two.textual.readings.find((r) => r.at === "1:9" && r.greek === "προάγων")!;
  assert.equal(nine.other.greek, "παραβαίνων");
  assert.match(nine.other.editions, /TR/);
  const mark = (await getBookGuide(41))!;
  assert.deepEqual(mark.textual.outsideCritical, ["7:16", "9:44", "9:46", "11:26", "15:28"]);
  assert.deepEqual(mark.textual.doubleBrackets, [["16:9", "16:20"]]);
  const euthys = mark.keywords.find((k) => k.id === "G2112")!;
  assert.equal(euthys.lemma, "εὐθύς");
  assert.equal(euthys.tagged, "εὐθέως");
  const one = (await getBookGuide(62))!;
  assert.ok(one.self.includes("5:13") && one.self.includes("1:4"));
  assert.ok(one.textual.disputed.some((d) => d.ref === "1 John 5:7-8"));
  assert.ok(one.onlyHere.some((w) => w.id === "G2434"));
  // Letters: the writer's own "I write", including "it is superfluous for me to write" (2 Corinthians 9:1), Tertius
  // (Romans 16:22) and "I have written to you briefly", a different verb (Hebrews 13:22).
  const rom = (await getBookGuide(45))!, cor2 = (await getBookGuide(47))!, heb = (await getBookGuide(58))!;
  assert.ok(rom.self.includes("16:22") && cor2.self.includes("9:1") && heb.self.includes("13:22"));
  // "As I wrote afore" (Ephesians 3:3); "you have no need for anyone to write to you" (1 Thessalonians 4:9, 5:1).
  assert.ok((await getBookGuide(49))!.self.includes("3:3"));
  assert.deepEqual((await getBookGuide(52))!.self, ["1:1", "4:9", "5:1"]);
  const rev = (await getBookGuide(66))!;
  assert.equal(rev.selfKind, "listed");
  assert.match(rev.notes.author ?? "", /doesn't say which John/);
  assert.ok(rev.witnesses.some((w) => w.writer === "dionysius-of-alexandria" && /solecisms/.test(w.text)));
  assert.match((await getBookGuide(56))!.notes.background ?? "", /Epimenides/);
  // Hebrews names no writer; its note says so and rests on the passages quoted under it.
  assert.match(heb.notes.author ?? "", /doesn't name its writer/);
  assert.ok(heb.witnesses.some((w) => w.writer === "origen-of-alexandria" && /in truth, God knows/.test(w.text)));
  assert.equal(heb.keywords.find((k) => k.id === "G129")?.translit, "haima");
  // A wording common across the Old Testament isn't evidence of which passage is quoted.
  assert.deepEqual(heb.links.quotes.filter((q) => q.at === "8:8").map((q) => q.ref), ["Jeremiah 31:31"]);
  assert.ok(!(await getBookGuide(59))!.links.quotes.some((q) => q.at === "5:10"));
  // Translators are credited from each work's own notice.
  const credits = new Map((await Promise.all([46, 54, 58, 65].map(getBookGuide))).flatMap((g) => g!.witnesses).map((w) => [w.cite, w.translator]));
  assert.equal(credits.get("Against Marcion 5.21"), "trans. Peter Holmes");
  assert.equal(credits.get("Stromata 2.11"), "trans. William Wilson");
  assert.equal(credits.get("1 Clement 47"), "trans. Alexander Roberts and James Donaldson");
  assert.equal(credits.get("On Modesty 20"), "trans. S. Thelwall");
  assert.equal(credits.get("Commentary on Matthew 10.17"), "trans. John Patrick");
  // STEPBible's lexicon writes the breathing after a diphthong's first vowel ("ahima"); the data puts it first, as Greek does.
  const lexIndex: [string, string, string][] = JSON.parse(fs.readFileSync("public/data/lex/index.json", "utf8"));
  assert.equal(lexIndex.find((r) => r[0] === "G7561")?.[2], "heurēma");
  assert.ok(!lexIndex.some((r) => r[0].startsWith("G") && /(^|[\s᾽’(])[aeēioōuy]h(?=[iuy])/.test(r[2])));
  assert.match((await getBookGuide(65))!.notes.background ?? "", /Enoch/);
  for (const b of await guideBooks()) {
    const g = (await getBookGuide(b))!;
    const counts = await import("../src/core/bible").then((m) => m.getVerseCounts());
    const real = (cv: string) => { const [c, v] = cv.split(":").map(Number); return v >= 1 && v <= (counts[g.book - 1][c - 1] ?? 0); };
    for (const k of [...g.keywords, ...g.onlyHere]) assert.ok(k.refs.every(real), `${g.name} ${k.lemma}`);
    assert.ok(g.self.every(real));
    for (const p of g.people) assert.ok(await getFigure(p.id), p.id);
    for (const w of g.witnesses) {
      assert.match(w.url, /^(https:\/\/ccel\.org\/ccel\/schaff\/(anf|npnf)\d+\.[a-z.]+\.html|#josephus-[a-z]+-\d+-\d+)$/);
      assert.ok(w.text.length > 40 && w.edition && w.cite, w.cite);
      if (w.writer) assert.ok(await writerById(w.writer), w.writer);
    }
    assert.ok(g.chapters.reduce((n, c) => n + c.words, 0) === g.glance.words, `${g.name} chapter words add up`);
    assert.match(guideDigest(g), new RegExp(g.name));
    assert.equal(g.henry?.completedBy ?? "", henryCompletedBy(b), `${g.name}: Henry's completer`);
  }
  // Henry died before Romans; his commentary on John's letters was finished by John Reynolds.
  assert.equal(henryCompletedBy(62), "John Reynolds of Shrewsbury");
  assert.equal(henryCompletedBy(41), "");
  assert.equal(one.henry?.completedBy, "John Reynolds of Shrewsbury");
  const henry62 = (await excerptsByWriter("matthew-henry", 62))[0];
  assert.match(henry62.source, /John Reynolds of Shrewsbury/);
  assert.doesNotMatch((await excerptsByWriter("matthew-henry", 41))[0].source, /finished after his death/);
});

test("people: a word isn't taken for a name", () => {
  // Mark 5:41 translates talitha itself: "Little girl." Jairus's daughter stays unnamed, and the old id still leads to her.
  const { list, byId } = peopleIndex();
  assert.ok(!list.some((f) => /^talitha$/i.test(f.name)));
  const aliases = JSON.parse(fs.readFileSync("public/data/person-aliases.json", "utf8"));
  assert.equal(aliases["talitha-1"], "daughter-of-jairus");
  assert.deepEqual(byId.get("daughter-of-jairus").parents, ["jairus-1"]);
});

test("people: a nation's name and another king's reign aren't given to the wrong person", () => {
  const { byId } = peopleIndex();
  const fig = (id: string) => byId.get(id);
  // TIPNR files the nation Israel under Jacob. He is called Jacob, has no reign, and Matthew 2:6 ("my people Israel") isn't his.
  const jacob = fig("jacob-1");
  assert.equal(jacob.name, "Jacob");
  assert.ok(!jacob.facts.some((f: string) => /^Reigned/.test(f)));
  const refs40 = JSON.parse(fs.readFileSync("public/data/links/40.json", "utf8"));
  assert.ok(!(refs40.p["2:6"] ?? []).includes("jacob-1"));
  assert.ok(refs40.p["8:11"].includes("jacob-1"));
  // Paul's appeal to Caesar was heard under Nero, not Claudius; "Tiberius Caesar" isn't Augustus; 2 Timothy never names Nero.
  const links = (b: number) => JSON.parse(fs.readFileSync(`public/data/links/${b}.json`, "utf8")).p;
  assert.ok(links(44)["25:12"].includes("nero-php-4-22") && !links(44)["25:12"].includes("caesar-2"));
  assert.ok(links(44)["18:2"].includes("caesar-2"));
  assert.ok(!links(42)["3:1"].includes("caesar-augustus-1"));
  assert.ok(!(links(55)["4:22"] ?? []).includes("nero-php-4-22"));
  assert.equal(fig("nero-php-4-22").name, "Caesar");
  assert.equal(fig("judah-1").title, "Jacob's son living at the time of the Patriarchs");
  // "In the second year of Asa ... Nadab became king ... and he reigned two years": the reign is Nadab's, not Asa's.
  assert.ok(!fig("asa-1").facts.some((f: string) => /^Reigned/.test(f)));
  const ahab = fig("ahab-1").facts.filter((f: string) => /^Reigned/.test(f));
  assert.deepEqual(ahab, ["Reigned 22 years (1 Kings 16:29)."]);
});

test("reader word comparison preserves offsets and highlights changes on both sides", () => {
  const leftText = "God so loved the world.";
  const rightText = "GOD greatly loved this world!";
  const left = readingWords(leftText);
  const right = readingWords(rightText);
  const [a, b] = wordDifferences(left, right);
  assert.deepEqual([...a].map((i) => leftText.slice(left[i].start, left[i].end)), ["so", "the"]);
  assert.deepEqual([...b].map((i) => rightText.slice(right[i].start, right[i].end)), ["greatly", "this"]);
  assert.deepEqual(wordDifferences(readingWords("David’s son."), readingWords("David's son")), [new Set(), new Set()]);
  assert.deepEqual(wordDifferences([], readingWords("a missing verse"))[1], new Set([0, 1, 2]));
});

test("inline lexicon returns confirmed Strong's tags and leaves ambiguous matches unresolved", async () => {
  const john = readingWords(await getVerse("BSB", 43, 3, 16));
  const tags = await taggedVerse(43, 3, 16);
  assert.equal(readingWordTag(john, john.findIndex((word) => word.key === "loved"), tags), "G25");
  const genesis = readingWords(await getVerse("BSB", 1, 1, 1));
  assert.equal(readingWordTag(genesis, genesis.findIndex((word) => word.key === "beginning"), await taggedVerse(1, 1, 1)), "H7225");
  const duplicates = [{ text: "that", strong: "G1" }, { text: "that", strong: "G2" }];
  assert.equal(readingWordTag(readingWords("that"), 0, duplicates), "");
  assert.equal(readingWordTag(readingWords("that that"), 1, duplicates), "G2");
  assert.equal(readingWordTag(readingWords("that that"), 1, duplicates.slice(0, 1)), "");
});

test("the reader has BSB section headings at their published verses", async () => {
  const john = await getSectionHeadings(43, 3);
  assert.deepEqual(john[1], ["Jesus and Nicodemus"]);
  assert.equal(john[16], undefined);
  assert.ok(john[22].length);
  assert.deepEqual(await getSectionHeadings(43, 30), {});
});

test("notebook combines legacy verse notes, bookmarks and multi-color highlights", async () => {
  const entries = notebookEntries({
    notebook: [{ id: "personal", title: "Study", body: "My note", tags: ["study"], createdAt: "", updatedAt: "" }],
    notes: { "43:3:16-17": { key: "43:3:16-17", ref: "John 3:16–17", text: "Range note", updatedAt: "2026-11-19T00:00:00Z" } },
    highlights: { "43:3:16": "green", "43:3:17": "rose" },
    bookmarks: ["43:3:16-17"],
  });
  const range = entries.find((e) => e.id === "passage:43:3:16-17")!;
  assert.deepEqual(range.colors, ["green", "rose"]);
  assert.equal(range.bookmarked, true);
  const md = notebookToMarkdown("John Study", await resolveNotebook([range], "BSB"));
  assert.match(md, /# John Study[\s\S]+John 3:16–17[\s\S]+Green, Rose highlights · Bookmark/);
  assert.match(md, /> For God so loved the world/);
  assert.match(md, /Range note[\s\S]+public domain/);
  assert.doesNotMatch(md, /My note/);
});

test("AI study citations link to the exact writer excerpt or verified lexicon entry", async () => {
  const excerpt = (await excerptsForPassage("John 3:16")).find((e) => e.text.split(/\s+/).length > 12)!;
  const quote = excerpt.text.split(/\s+/).slice(0, 12).join(" ");
  const loc = excerpt.locator;
  assert.equal((await excerptByLocator(loc))?.text, excerpt.text);
  assert.equal(await excerptByLocator("writings-67-0-0"), undefined);
  const lex = (await getLexEntry("G25"))!;
  const id = "G0025";
  const checked = await checkSources([
    { type: "writer", excerpt: loc, writer: excerpt.writer.name, ref: excerpt.reference, quote },
    { type: "writer", excerpt: loc, writer: excerpt.writer.name, ref: excerpt.reference, quote: "These words were never written in this work." },
    { type: "lexicon", id, quote: lex.l },
    { type: "lexicon", id, quote: "A fabricated meaning" },
  ], "BSB");
  assert.deepEqual(checked.map((c) => [c.ok, c.hash]), [[true, `excerpt-${loc}`], [false, undefined], [true, "word-g25"], [false, undefined]]);
});

test("biblical places are scoped to the selected verse and retain competing locations", async () => {
  const places = await getPassagePlaces("John 3:23");
  assert.deepEqual(places.map((place) => place.name), ["Aenon", "Salim"]);
  assert.ok(places.every((place) => place.candidates.length > 1));
  assert.ok(places.every((place) => place.mentions.length === 1 && place.mentions[0][2] === 23));
  assert.deepEqual(await getPassagePlaces("John 3:16"), []);
});

test("Tyndale notes preserve source ranges and follow app versification", async () => {
  const john = await getTyndaleNotes("John 3:16");
  assert.ok(john.some((note) => note.sourceReference === "John.3.16" && note.paragraphs.length));
  assert.ok(john.every((note) => note.range.book === 43));
  const crossChapter = await getTyndaleNotes("Genesis 2:2");
  assert.ok(crossChapter.some((note) => note.sourceReference === "Gen.1.1-2.3"));
  const greeting = await getTyndaleNotes("3 John 1:14");
  assert.ok(greeting.some((note) => note.sourceReference === "3Jn.1.15"));
});

test("manual YLT word tags require the bundled edition's exact normalized words", async () => {
  const words = readingWords(await getVerse("YLT", 43, 3, 16));
  const love = words.findIndex((word) => word.key === "love");
  assert.equal(await yltWordTag(43, 3, 16, words, love), "G25");
  assert.equal(await yltWordTag(43, 3, 16, readingWords(await getVerse("BSB", 43, 3, 16)), love), "");
  const genesis = readingWords(await getVerse("YLT", 1, 1, 1));
  assert.equal(await yltWordTag(1, 1, 1, genesis, genesis.findIndex((word) => word.key === "beginning")), "H7225");
});

test("Tyndale dictionary searches titles and redirects and preserves source cross-links", async () => {
  const index = await getTyndaleDictionaryIndex();
  assert.equal(index.length, 6010);
  assert.equal(searchTyndaleDictionary(index, "AARON")[0][0], "aaron");
  assert.ok(searchTyndaleDictionary(index, "Acsah").some((entry) => entry[0] === "achsaachsah"));
  assert.equal(searchTyndaleDictionary(index, "Aaron's Rod")[0][0], "aaronsrod");
  const aaron = await getTyndaleDictionaryArticle("aaron");
  assert.ok(aaron?.paragraphs.flatMap((paragraph) => paragraph[2]).some((run) => run[1] === "scripture" && run[2] === "Exodus 7:7"));
  const rod = await getTyndaleDictionaryArticle("aaronsrod");
  assert.ok(rod?.paragraphs.flatMap((paragraph) => paragraph[2]).some((run) => run[1] === "article" && run[2] === "aaron"));
  assert.deepEqual((await getTyndaleDictionaryArticle("aenon"))?.entry[4], [43, 3, 23]);
  assert.equal(await getTyndaleDictionaryArticle("../outside"), null);
});
