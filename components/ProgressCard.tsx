"use client";

// Carte « Progress check » de la page matière : la courbe des re-tests espacés
// + le bouton pour en passer un. Se charge seule.
import { useEffect, useState } from "react";
import Link from "next/link";

type Hist = { id: string; at: string; pct: number; n: number };
type Cand = { key: string; label: string; lesson_title: string; state: string };

export default function ProgressCard({ subject }: { subject: string }) {
  const [d, setD] = useState<{ history: Hist[]; pending: { id: string } | null; candidates: Cand[] } | null>(null);
  useEffect(() => {
    fetch(`/api/subject/${subject}/progress`).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => setD(null));
  }, [subject]);
  if (!d) return null;

  const last = d.history[d.history.length - 1];
  const prev = d.history[d.history.length - 2];
  const delta = last && prev ? last.pct - prev.pct : null;
  const n = d.candidates.length;

  return (
    <section className="card mt-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="font-serif font-semibold text-xl">Progress check</h2>
          <p className="text-sm text-muted mt-1">
            A fresh test built from what you've already learned — your open weak points first, then older concepts to make sure they stuck. New questions every time.
          </p>
          {n > 0 ? (
            <p className="text-xs text-faint mt-2">
              Next check: {n} concept{n === 1 ? "" : "s"} — {d.candidates.slice(0, 3).map((c) => c.label.split(" (")[0]).join(", ")}{n > 3 ? "…" : ""}
            </p>
          ) : (
            <p className="text-xs text-faint mt-2">Nothing to re-test yet — it unlocks after your first lesson's mastery check.</p>
          )}
        </div>
        <Link
          href={`/matiere/${subject}/progress`}
          className={`btn-amber !py-2 !px-4 ${n === 0 && !d.pending ? "pointer-events-none opacity-50" : ""}`}
        >
          {d.pending ? "Resume your check" : "Take a progress check"}
        </Link>
      </div>
      {d.history.length > 0 && (
        <div className="mt-4 flex items-end gap-4">
          <div className="flex items-end gap-1 h-16">
            {d.history.slice(-12).map((h) => (
              <div key={h.id} className="w-5 rounded-t bg-amber/80" style={{ height: `${Math.max(8, h.pct * 0.64)}px` }} title={`${h.pct}% — ${new Date(h.at).toLocaleDateString("en-GB")}`} />
            ))}
          </div>
          <div>
            <p className="font-serif font-black text-2xl text-indigo leading-none">{last.pct}%</p>
            <p className="text-[11px] font-mono text-faint mt-1">
              last check{delta !== null ? ` · ${delta >= 0 ? "▲ +" : "▼ "}${delta} pts vs previous` : ""}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
