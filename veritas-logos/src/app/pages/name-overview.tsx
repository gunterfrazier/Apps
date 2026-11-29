/** A short overview of a person or place named in Scripture, shown from a tapped name in the reader. */
import { useId } from "react";
import { getFigure } from "../../core/figure-graph";
import { getPlace, type NameRef } from "../../core/names";
import { ensureFigures } from "../../core/people";
import { getBasemap, getPleiadesIndex } from "../../core/study-resources";
import { getTyndaleDictionaryIndex } from "../../core/tyndale-dictionary";
import { ErrorNote, Loading, useAsync } from "../ui";
import { PassageMap } from "./passage-map";
import { placeDictionaryEntry } from "./study-resources";

const names = (ids: string[] | undefined) => (ids ?? []).flatMap((id) => { const f = getFigure(id); return f ? [f] : []; });

function PersonOverview({ id, onOpen }: { id: string; onOpen?: () => void }) {
  const { data: f, loading } = useAsync(async () => { await ensureFigures(); return getFigure(id) ?? null; }, [id]);
  if (loading) return <Loading label="Loading person" />;
  if (!f) return <p>This person isn't in the people index.</p>;
  const family: [string, ReturnType<typeof names>][] = [["Parents", names(f.parents)], ["Spouse", names(f.spouses)], ["Children", names(f.children)]];
  const bio = f.bio ? (f.bio.length > 360 ? `${f.bio.slice(0, 360).replace(/\s+\S*$/, "")} …` : f.bio) : "";
  return (
    <div className="name-overview">
      <p className="fine">Person{f.era ? ` · ${f.era}` : ""}{f.altNames ? ` · also ${f.altNames}` : ""}</p>
      <p><strong>{f.title}</strong></p>
      {family.filter(([, list]) => list.length).map(([label, list]) => (
        <p key={label} className="fine"><strong>{label}:</strong> {list.slice(0, 6).map((p, i) => <span key={p.id}>{i ? ", " : ""}<a href={`#person-${p.id}`} onClick={onOpen}>{p.name}</a></span>)}{list.length > 6 ? `, and ${list.length - 6} more` : ""}</p>
      ))}
      {bio && <p className="name-bio">{bio}</p>}
      {bio && <p className="fine">Summary from STEPBible; family links cite their verses on the full page.</p>}
      <a className="btn small primary" href={`#person-${f.id}`} onClick={onOpen}>Open full page</a>
    </div>
  );
}

function PlaceOverview({ id, onOpen }: { id: string; onOpen?: () => void }) {
  const mapId = useId();
  const { data: place, loading, error } = useAsync(() => getPlace(id), [id]);
  const { data: basemap } = useAsync(getBasemap, []);
  const { data: pleiades } = useAsync(getPleiadesIndex, []);
  const { data: dictionary } = useAsync(getTyndaleDictionaryIndex, []);
  if (loading) return <Loading label="Loading place" />;
  if (error || !place) return <ErrorNote error={error ?? new Error("This place isn't in the places index.")} />;
  const site = place.candidates[0];
  const history = site ? pleiades?.locations[site.id]?.map((h) => pleiades.records[h]).find((r) => r?.description && !/^An ancient place, cited/i.test(r.description)) : undefined;
  const entry = placeDictionaryEntry(place, dictionary);
  return (
    <div className="name-overview">
      <p className="fine">Place{place.types.length ? ` · ${place.types.join(", ")}` : ""} · named in {place.mentions.length} {place.mentions.length === 1 ? "verse" : "verses"}</p>
      {site ? <p>{site.name !== place.name && <strong>{site.name}</strong>}{place.candidates.length > 1 ? <span className="fine"> (one of {place.candidates.length} proposed sites)</span> : null}</p> : <p className="fine">No map point is recorded for this place.</p>}
      {site && basemap && <div className="name-map" id={mapId}><PassageMap basemap={basemap} markers={place.candidates} selected={site.id} onSelect={() => {}} detailsId={mapId} /></div>}
      {history?.description && <p className="name-bio">{history.description}</p>}
      <div className="action-row">
        <a className="btn small primary" href={`#place-${place.id}`} onClick={onOpen}>Open full page</a>
        {entry && <a className="btn small" href={`#dictionary-${entry[0]}`} onClick={onOpen}>Tyndale Bible Dictionary</a>}
      </div>
      <p className="fine">Places from OpenBible.info (CC BY 4.0){history ? "; history from Pleiades" : ""}.</p>
    </div>
  );
}

export function NameOverview({ name, onOpen }: { name: NameRef; onOpen?: () => void }) {
  return name.kind === "person" ? <PersonOverview id={name.id} onOpen={onOpen} /> : <PlaceOverview id={name.id} onOpen={onOpen} />;
}
