import Link from "next/link";
import { notFound } from "next/navigation";
import { localDay } from "@/lib/practice";
import { dateLabel, duration, load, Section } from "../shared";

function Resource({ text }: { text: string }) {
  return text.split(/(\[[^\]]+\]\(https?:\/\/[^)]+\))/g).map((part, i) => {
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(part);
    return link ? <a key={i} href={link[2]} className="underline underline-offset-4" rel="noreferrer">{link[1]}</a> : part;
  });
}

export default async function Detail({ params }: PageProps<"/practice/[track]">) {
  const { tracks: [track], sessions } = await load((await params).track);
  if (!track) notFound();
  return <>
    <header className="spread">
      <Link className="caption hover:underline" href="/practice/">← practice</Link>
      <div>
        <p className="caption tracking-widest">private · track</p>
        <h1 className="lowercase">{track.name}</h1>
        <p className="stats">{duration(track.total_minutes)} total　·　{duration(track.week_minutes)} this week　·　{track.retry.length} to retry</p>
      </div>
    </header>
    <Section label="where you are" detail={`updated by ${track.updated_by}, ${dateLabel(localDay(track.updated_at))}`}>
      <p className="max-w-2xl leading-relaxed">{track.note || "no note yet"}</p>
      <p className="stats">{track.at || "not started"}</p>
    </Section>
    <Section label="resources">
      {track.resource.split(/;\s+/).map((part, i) => <p className="entry lowercase" key={i}><Resource text={part} /></p>)}
    </Section>
    <Section label="to retry">
      {track.retry.length ? track.retry.map(item => <p className="entry" key={item}>{item}</p>) : <p className="caption">nothing to retry</p>}
    </Section>
    <Section label="recent sessions">
      {!sessions.length && <p className="caption">no sessions yet</p>}
      {sessions.map(s => <div className="entry session" key={s.id}>
        <time className="caption" dateTime={s.day}>{dateLabel(s.day)}</time>
        <span>{s.what}</span><span className="caption">{s.minutes} min{s.source === "sync" && " est."}</span>
        <span className="caption text-right">{s.source}</span>
      </div>)}
    </Section>
  </>;
}
