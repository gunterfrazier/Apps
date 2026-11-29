// ---------- Picture: a verse, a passage or a chapter drawn on a background ----------
// From the verse menu (Picture). Every ready-made design shows with the words you picked; tap one to see it big,
// choose its shape (a 16:9 slide, 4:3, a square post or a phone story), or put your own photo behind the words.
// Then share it, save it, copy it, or send it to Our Faithful Church App to add as a slide in a sermon, lesson or
// Bible study guide there. The designs are drawn by src/shared/verse-art.js, which Our Faithful uses too, so the
// slide there matches what you picked here.
import { useEffect, useRef, useState } from "react";
import { getVerseIn, refOf, verseCount, type TranslationId } from "../../core/bible";
import { bookName } from "../../core/references";
import { ART_DESIGNS, ART_SIZES, drawVerseArt, encodeVerseArt, verseArtFonts, type ArtSize } from "../../shared/verse-art.js";
import { parseReadParts, readHash } from "../routes";
import { getData, navigate, toast } from "../store";
import { ErrorNote, Loading, useAsync } from "../ui";

const OUR_FAITHFUL = "https://ourfaithfulchurch.com/app/";
const SIZES = Object.entries(ART_SIZES) as [ArtSize, { label: string; w: number; h: number }][];

type Photo = HTMLImageElement | null;
function ArtCanvas({ text, reference, translation, design, size, photo, scale, label }: {
  text: string; reference: string; translation: string; design: string; size: ArtSize; photo: Photo; scale: number; label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { let on = true; verseArtFonts().then(() => on && setReady(true)); return () => { on = false; }; }, []);
  useEffect(() => { if (ref.current) drawVerseArt(ref.current, { text, reference, translation, design, size, photo, scale }); }, [text, reference, translation, design, size, photo, scale, ready]);
  return <canvas ref={ref} className="art-canvas" role="img" aria-label={label} />;
}

async function artBlob(opts: Parameters<typeof drawVerseArt>[1]): Promise<Blob> {
  await verseArtFonts();
  const c = drawVerseArt(document.createElement("canvas"), { ...opts, scale: 1 });
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The picture couldn't be made."))), "image/png"));
}
const fileName = (reference: string) => `${reference.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "verse"}.png`;

export function PicturePage({ tail }: { tail: string }) {
  const route = parseReadParts(tail);
  const { prefs } = getData();
  const translation: TranslationId = route?.translation ?? prefs.translation;
  const [size, setSize] = useState<ArtSize>(() => (matchMedia("(max-width: 700px)").matches ? "square" : "slide"));
  const [picked, setPicked] = useState<string | null>(null);
  const [photo, setPhoto] = useState<Photo>(null);
  const [busy, setBusy] = useState(false);
  const { data, loading, error } = useAsync(async () => {
    if (!route) return null;
    const { book, chapter } = route, verse = route.verse ?? 1;
    let end = route.verseEnd ?? route.verse ?? 0;
    const parts: string[] = [];
    let from: TranslationId = translation;
    if (!route.verse) end = await verseCount(book, chapter);
    for (let v = verse; v <= end; v++) { const r = await getVerseIn(translation, book, chapter, v); from = r.translation; if (r.text) parts.push(r.text); }
    const reference = route.verse ? refOf(book, chapter, verse, end > verse ? end : undefined) : `${bookName(book)} ${chapter}`;
    return { text: parts.join(" "), reference, translation: from as string, back: readHash({ book, chapter, verse: route.verse, verseEnd: route.verseEnd }), passage: { book, chapter, verse, end, whole: !route.verse } };
  }, [tail, translation]);
  if (!route) return <div className="page"><h1 className="page-title">Picture</h1><p>That passage couldn't be found.</p></div>;
  const long = (data?.text.split(/\s+/).length ?? 0) > 110;
  const art = data && picked ? { text: data.text, reference: data.reference, translation: data.translation, design: picked, size, photo } : null;

  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => setPhoto(img);
    img.onerror = () => toast("That photo couldn't be opened.");
    img.src = URL.createObjectURL(file);
  };
  const share = async () => {
    if (!art || !data) return;
    setBusy(true);
    try {
      const blob = await artBlob(art), file = new File([blob], fileName(data.reference), { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: data.reference, text: `${data.reference} (${data.translation})` }); } catch (e) { if ((e as Error).name !== "AbortError") throw e; }
      } else save(blob);
    } catch (e) { toast((e as Error).message || "The picture couldn't be shared."); } finally { setBusy(false); }
  };
  const save = async (made?: Blob) => {
    if (!art || !data) return;
    const blob = made ?? await artBlob(art), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = fileName(data.reference); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("Picture saved");
  };
  const copy = async () => {
    if (!art) return;
    try { const blob = await artBlob(art); await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); toast("Picture copied"); }
    catch { toast("This browser can't copy pictures. Save it instead."); }
  };
  const toOurFaithful = () => {
    if (!art || !data) return;
    const link = `https://veritaslogos.com/app/#${readHash({ book: data.passage.book, chapter: data.passage.chapter, ...(data.passage.whole ? {} : { verse: data.passage.verse, verseEnd: data.passage.end }) })}`;
    window.open(`${OUR_FAITHFUL}#versepic-${encodeVerseArt({ ...art, url: link })}`, "_blank", "noopener");
  };
  const canCopy = typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;

  return (
    <div className="page picture-page">
      <a className="link-btn" href={`#${data?.back ?? readHash(route)}`}>Back to the passage</a>
      <h1 className="page-title">{picked ? "Your picture" : "Make a picture"}</h1>
      {loading && <Loading label="Getting the verses" />}
      <ErrorNote error={error} />
      {data && (
        <>
          <p className="muted">{data.reference}, {data.translation}. {picked ? "Choose its shape, then share it, save it or send it to Our Faithful." : "Tap a design to use it."}</p>
          {long && <p className="note">That's a lot of words for one picture, so the lettering is small and the end may be cut short. A few verses look best.</p>}
          <div className="art-sizes" role="group" aria-label="Shape">
            {SIZES.map(([k, s]) => <button type="button" key={k} className="btn small" aria-pressed={size === k} onClick={() => setSize(k)}>{s.label}</button>)}
          </div>
          {!picked ? (
            <div className={`art-gallery art-${size}`}>
              {ART_DESIGNS.map((d) => (
                <button type="button" key={d.id} className="art-pick" onClick={() => { setPicked(d.id); scrollTo(0, 0); }} aria-label={`Use the ${d.name} design`}>
                  <ArtCanvas text={data.text} reference={data.reference} translation={data.translation} design={d.id} size={size} photo={photo} scale={0.3} label={`${d.name}: ${data.reference}`} />
                  <span>{d.name}</span>
                </button>
              ))}
            </div>
          ) : art && (
            <>
              <div className={`art-big art-${size}`}><ArtCanvas {...art} scale={0.6} label={`${data.reference} on the ${ART_DESIGNS.find((d) => d.id === picked)?.name} design`} /></div>
              <div className="art-actions">
                <button type="button" className="btn primary" disabled={busy} onClick={share}>{typeof navigator.share === "function" ? "Share picture" : "Save picture"}</button>
                {typeof navigator.share === "function" && <button type="button" className="btn" onClick={() => save()}>Save</button>}
                {canCopy && <button type="button" className="btn" onClick={copy}>Copy</button>}
                <button type="button" className="btn" onClick={toOurFaithful}>Add as a slide in Our Faithful</button>
                <button type="button" className="btn" onClick={() => setPicked(null)}>Other designs</button>
              </div>
              <p className="fine">Add as a slide opens Our Faithful Church App, where you pick the sermon, lesson or study guide it goes in. You'll need to be able to edit it there.{photo ? " Your own photo stays on this device, so the slide there uses the design's own background." : ""}</p>
            </>
          )}
          <div className="art-photo">
            <label className="btn small">{photo ? "Use a different photo" : "Use your own photo"}<input type="file" accept="image/*" hidden onChange={(e) => choosePhoto(e.target.files?.[0])} /></label>
            {photo && <button type="button" className="btn small" onClick={() => setPhoto(null)}>Remove the photo</button>}
            <span className="fine">Your photo goes behind the words, darkened so they stay easy to read. It isn't uploaded anywhere.</span>
          </div>
        </>
      )}
      {!data && !loading && !error && <button type="button" className="btn" onClick={() => navigate(readHash(route))}>Back to reading</button>}
    </div>
  );
}
