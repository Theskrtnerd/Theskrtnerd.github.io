import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { atlasCookie, validSession } from "@/lib/atlas-auth";
import { practice } from "@/lib/practice";

export async function load(track?: string) {
  if (!validSession((await cookies()).get(atlasCookie)?.value)) {
    redirect("/practice/login/" + (track ? "?track=" + encodeURIComponent(track) : ""));
  }
  return practice(track);
}

export function duration(minutes: number) {
  return minutes < 60 ? minutes + "m" : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function dateLabel(day: string, weekday = false) {
  return new Date(day).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: weekday ? "short" : undefined, month: "short", day: "numeric",
  }).toLowerCase();
}

export function Section({ label, detail, children }: {
  label: string; detail?: string; children: React.ReactNode;
}) {
  return <section className="spread">
    <h2 className="caption">{label}<span className="block mt-1">{detail}</span></h2>
    <div className="min-w-0">{children}</div>
  </section>;
}
