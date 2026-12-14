"use client";

// Un Progress check de bout en bout : aperçu → questions → correction → bilan.
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import RichText from "@/components/RichText";
import WaitOverlay from "@/components/WaitOverlay";
import { SUBJECTS, type SubjectKey } from "@/lib/subjects";
import type { QuizGrade, QuizQuestion } from "@/lib/types";

type Cand = { key: string; label: string; lesson_title: string; state: string };
type Hist = { id: string; at: string; pct: number };
type Change = { key: string; label: string; lesson_title: string; before: string; after: string | null; note: string };
type Result = QuizGrade & { score_pct: number; awarded: number; total: number; changes: Change[] };

const STATE_LABEL: Record<string, string> = {
  open: "open weak point", fragile: "fragile", non_acquis: "not secure", retention: "retention check", acquis: "secure",
};
const AFTER_LABEL: Record<string, string> = { acquis: "secure ✓", fragile: "still fragile", non_acquis: "needs work" };

export default function ProgressCheck({ params }: { params: Promise<{ subject: string }> }) {
  const { subject } = use(params);
  const label = SUBJECTS[subject as SubjectKey]?.labelEn || subject;
  const [cands, setCands] = useState<Cand[] | null>(null);
  const [history, setHistory] = useState<Hist[]>([]);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<"gen" | "grade" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/subject/${subject}/progress`)
      .then((r) => r.json())
      .then((d) => {
        setCands(d.candidates || []);
        setHistory(d.history || []);
        if (d.pending) { setAttemptId(d.pending.id); setQuestions(d.pending.questions || []); }
      })
      .catch(() => setErr("Couldn't load your progress check — please refresh."));
  }, [subject]);

  const start = useCallback(async () => {
    setBusy("gen"); setErr(null);
    try {
      const r = await fetch(`/api/subject/${subject}/progress`, { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Emma couldn't prepare the check — try again.");
      setAttemptId(d.attempt_id); setQuestions(d.questions || []); setAnswers({});
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }, [subject]);

  const submit = useCallback(async () => {
    if (!attemptId) return;
    setBusy("grade"); setErr(null);
    try {
      const r = await fetch(`/api/subject/${subject}/progress/grade`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attempt_id: attemptId, answers: questions.map((q) => ({ id: q.id, answer: answers[q.id] || "" })) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Emma couldn't mark the check — try again.");
      setResult(d.grade);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }, [attemptId, answers, questions, subject]);

  const prev = history.length ? history[history.length - 1].pct : null;

  return (
    <div className="max-w-3xl">
      <Link href={`/matiere/${subject}`} className="text-sm text-faint hover:text-indigo font-semibold">← {label}</Link>
      <h1 className="font-serif font-black text-3xl text-indigo-deep mt-2">Progress check · {label}</h1>

      {busy === "gen" && (
        <WaitOverlay title="Emma is building your check" lines={["Picking what to re-test…", "Writing fresh questions — none you've seen before…", "Checking every mark scheme…"]} note="Usually under a minute" />
      )}
      {busy === "grade" && (
        <WaitOverlay title="Emma is marking your check" lines={["Reading your answers…", "Marking against the mark scheme…", "Updating what you've mastered…"]} note="Usually 1–2 minutes" />
      )}
      {err && <p className="text-gap font-semibold mt-4">{err}</p>}

      {/* ---- bilan ---- */}
      {result && (
        <div className="mt-5 space-y-4">
          <div className="card p-6 text-center">
            <p className="text-[11px] font-mono uppercase tracking-wider text-faint">Your score</p>
            <p className="font-serif font-black text-5xl text-indigo mt-1">{result.score_pct}%</p>
            <p className="text-sm text-muted mt-1">{result.awarded}/{result.total} marks{prev !== null ? ` · previous check ${prev}% (${result.score_pct - prev >= 0 ? "+" : ""}${result.score_pct - prev} pts)` : " · your first check — this is your baseline"}</p>
            {result.encouragement && <p className="text-[15px] mt-3">{result.encouragement}</p>}
          </div>
          <div className="card p-5">
            <h2 className="font-serif font-semibold text-lg">What changed</h2>
            <ul className="mt-3 space-y-2">
              {result.changes.map((c) => (
                <li key={c.key} className="text-sm">
                  <span className="font-semibold">{c.label}</span>
                  <span className="text-faint"> · {STATE_LABEL[c.before] || c.before} → </span>
                  <span className={c.after === "acquis" ? "text-mastered font-semibold" : "text-learning font-semibold"}>{c.after ? AFTER_LABEL[c.after] : "—"}</span>
                  {c.note && <p className="text-muted">{c.note}</p>}
                </li>
              ))}
            </ul>
            <p className="text-xs text-faint mt-3">Anything still shaky stays in “Points to work on” and comes back in your next check.</p>
          </div>
          {questions.map((q) => {
            const it = result.items?.find((i) => i.id === q.id);
            return (
              <div key={q.id} className="card p-5">
                <RichText text={q.question} />
                <p className="text-sm mt-2"><span className="font-mono text-[11px] text-faint">YOUR ANSWER</span><br />{answers[q.id]?.trim() || <em className="text-faint">no answer</em>}</p>
                {it && (
                  <div className="mt-3 border-t border-line pt-3 text-sm">
                    <p className="font-semibold">{it.marks_awarded ?? 0}/{it.marks_total ?? q.marks ?? 0} marks{it.mark_by_mark ? ` — ${it.mark_by_mark}` : ""}</p>
                    <RichText text={it.feedback} className="mt-1" />
                    <details className="mt-2"><summary className="cursor-pointer font-semibold text-indigo">Model answer</summary><RichText text={it.model_answer} className="mt-1" /></details>
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex gap-3">
            <Link href={`/matiere/${subject}`} className="btn-primary">Back to {label}</Link>
          </div>
        </div>
      )}

      {/* ---- questions ---- */}
      {!result && attemptId && questions.length > 0 && (
        <div className="mt-5 space-y-4">
          <p className="text-muted text-sm">No notes, no lesson open — just you and the question, like the exam. Show your method.</p>
          {questions.map((q, i) => (
            <div key={q.id} className="card p-5">
              <p className="font-mono text-[11px] text-faint">QUESTION {i + 1}{q.marks ? ` · ${q.marks} mark${q.marks === 1 ? "" : "s"}` : ""}</p>
              <RichText text={q.question} className="mt-1" />
              <textarea
                value={answers[q.id] || ""}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                rows={4}
                placeholder="Type your answer and your working…"
                className="w-full mt-3 rounded-xl border border-line p-3 text-[15px]"
              />
            </div>
          ))}
          <button onClick={submit} disabled={busy !== null || !Object.values(answers).some((a) => a.trim())} className="btn-primary disabled:opacity-50">
            Submit for marking
          </button>
        </div>
      )}

      {/* ---- aperçu ---- */}
      {!result && !attemptId && cands && (
        <div className="mt-5">
          {cands.length === 0 ? (
            <p className="text-muted">Nothing to re-test yet — finish a lesson and its mastery check first, then come back.</p>
          ) : (
            <>
              <p className="text-muted">Emma will test you on these, with brand-new questions:</p>
              <ul className="mt-3 space-y-2">
                {cands.map((c) => (
                  <li key={c.key} className="card p-3 flex items-center gap-3">
                    <span className={c.state === "retention" ? "chip-todo" : "chip-non_acquis"}>{STATE_LABEL[c.state]}</span>
                    <span className="font-semibold text-[15px]">{c.label}</span>
                    <span className="text-xs text-faint ml-auto">{c.lesson_title}</span>
                  </li>
                ))}
              </ul>
              <button onClick={start} disabled={busy !== null} className="btn-amber mt-5">Start the check</button>
            </>
          )}
        </div>
      )}
      {!cands && !err && <p className="text-muted mt-4">Loading…</p>}
    </div>
  );
}
