"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Props = { date: string; tracks: { slug: string; name: string }[]; sync: boolean };

export default function Actions({ date, tracks, sync }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [minutes, setMinutes] = useState("25");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(form?: HTMLFormElement) {
    const data = form && new FormData(form);
    const payload = data && {
      track: data.get("track"), source: "web", what: data.get("what"),
      minutes: Number(minutes === "other" ? data.get("custom") : minutes),
      at: String(data.get("at")).trim() || undefined,
      note: String(data.get("note")).trim() || undefined,
    };
    const report = form ? setFormError : setMessage;
    setFormError("");
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/practice/${form ? "sessions" : "sync"}/`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok) return report(result.error);
      modal.current?.close();
      form?.reset();
      setMinutes("25");
      setMessage(form ? "session saved" : Object.entries<{ days?: number; error?: string; skipped?: boolean }>(result)
        .map(([name, r]) => `${name}: ${r.error ?? (r.skipped ? "not configured" : `${r.days} days synced`)}`)
        .join(" · "));
      router.refresh();
    } catch {
      report("connection lost. check recent sessions before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="flex gap-3 mt-6">
      <button className="primary" disabled={busy} onClick={() => {
        setMessage("");
        setFormError("");
        modal.current?.showModal();
      }}>log practice</button>
      {sync && <button disabled={busy} onClick={() => submit()}>{busy ? "working…" : "sync leetcode + chess"}</button>}
    </div>
    <p role="status" className="caption mt-2 empty:hidden">{message}</p>
    <dialog ref={modal} aria-labelledby="log-title" onCancel={e => { if (busy) e.preventDefault(); }}>
      <div className="flex items-center justify-between border-b border-border px-5 h-14">
        <span className="font-mono text-sm">practice</span>
        <button className="cancel" disabled={busy} onClick={() => modal.current?.close()}>cancel</button>
      </div>
      <form method="dialog" className="p-5" onSubmit={e => { e.preventDefault(); submit(e.currentTarget); }}>
        <p className="caption tracking-widest">{date}</p>
        <h2 id="log-title" className="font-serif text-[40px]">log practice</h2>
        <fieldset><legend>track</legend>
          {tracks.map((t, i) => <label key={t.slug}>
            <input type="radio" name="track" value={t.slug} defaultChecked={!i} required />{t.name}
          </label>)}
        </fieldset>
        <label>what<input name="what" required pattern=".*\S.*" maxLength={500} /></label>
        <fieldset><legend>minutes</legend>
          {["10", "25", "50", "90", "other"].map(m => <label key={m}>
            <input type="radio" name="minutes" value={m} checked={minutes === m} onChange={() => setMinutes(m)} />{m}
          </label>)}
        </fieldset>
        {minutes === "other" && <input aria-label="custom minutes" name="custom" type="number" inputMode="numeric" min="1" max="1440" required />}
        <label>where you are (optional)<input name="at" maxLength={500} placeholder="next lecture or exercise" /></label>
        <label>note (optional)<input name="note" maxLength={500} placeholder="what felt solid or shaky" /></label>
        <p role="alert" className="caption">{formError}</p>
        <button className="primary w-full mt-5 h-12" disabled={busy}>{busy ? "saving…" : "save"}</button>
      </form>
    </dialog>
  </>;
}
