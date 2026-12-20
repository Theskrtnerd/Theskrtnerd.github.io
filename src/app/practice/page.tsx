import Link from "next/link";
import { shift } from "@/lib/practice";
import { dateLabel, duration, load, Section } from "./shared";
import Actions from "./actions";

function ResourceLabel({ resource, name }: { resource: string; name: string }) {
  const first = resource.split(";")[0];
  const label = first.match(/\[([^\]]+)\]/)?.[1] ?? first;
  return label === name ? null : <span className="text-muted lowercase mr-2">{label}</span>;
}

export default async function Today() {
  const { tracks, stats, today, monday, activity } = await load();
  const started = Object.keys(activity)[0];
  const done = tracks.filter(t => t.today_minutes);
  const minutes = done.reduce((sum, t) => sum + t.today_minutes, 0);
  const ranked = [...tracks].sort((a, b) => b.week_minutes - a.week_minutes);
  const date = dateLabel(today, true);
  return <>
    <header className="spread">
      <div />
      <div>
        <p className="caption tracking-widest">private · {date}</p>
        <h1>practice</h1>
        <p className="stats">{stats.streak} day streak　·　{duration(stats.week_minutes)} this week　·　{stats.retry_count} to retry</p>
      </div>
    </header>
    <Section label="last 20 weeks">
      <div className="activity">
        {Array.from({ length: 140 }, (_, i) => {
          const day = shift(monday, i - 133);
          const n = activity[day] || 0;
          return <span key={day} title={day + " · " + n + " min"} data-level={n >= 60 ? 3 : n >= 25 ? 2 : n ? 1 : 0}
            className={day > today ? "invisible" : ""} />;
        })}
      </div>
      <div className="legend caption">less {[0, 1, 2, 3].map(n => <span key={n} data-level={n} />)} more
        {started && <span className="ml-2">·　started {dateLabel(started)}</span>}
      </div>
    </Section>
    <Section label="today" detail={`${done.length} of ${tracks.length} done · ${minutes} min`}>
      {tracks.map(t => <Link className="track" key={t.slug} href={`/practice/${t.slug}/`}>
        <span className="marker" data-done={!!t.today_minutes} />
        <span className="caption lowercase">{t.name}</span>
        <span className="progress"><ResourceLabel resource={t.resource} name={t.name} />{t.at}</span>
        {t.retry.length > 0 && <span className="retry">retry</span>}
        <span className="caption text-right col-start-5">{t.today_minutes} min</span>
      </Link>)}
      <Actions date={date} tracks={tracks.map(({ slug, name }) => ({ slug, name }))} sync={!!(process.env.CHESSCOM_USERNAME || process.env.LEETCODE_USERNAME)} />
    </Section>
    <Section label="this week" detail={(dateLabel(monday, true) + " to " + dateLabel(shift(monday, 6), true)).replaceAll(",", "")}>
      {ranked.map(t => <div key={t.slug} className="bar caption lowercase">
        {t.name}
        <div><div style={{ width: (100 * t.week_minutes / (ranked[0].week_minutes || 1)) + "%" }} /></div>
        <span className="text-right">{duration(t.week_minutes)}</span>
      </div>)}
    </Section>
  </>;
}
