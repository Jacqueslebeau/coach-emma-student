// PROGRESS CHECK d'une matière : GET = historique + courbe + ce qui sera testé ;
// POST = génère un re-test espacé (concepts de plusieurs leçons, sans répétition).
import { NextRequest, NextResponse } from "next/server";
import { requireUser, subjectLevel } from "@/lib/routeAuth";
import { SUBJECT_KEYS, getSubjectBoard, type SubjectKey } from "@/lib/subjects";
import { askClaude, extractJson } from "@/lib/claude";
import { quizSystem } from "@/lib/prompts";
import { selectProgressConcepts, progressAddendum } from "@/lib/progress";
import type { QuizQuestion } from "@/lib/types";

export const maxDuration = 120;

type ProgressPayload = {
  scope: "progress";
  subject: string;
  questions: QuizQuestion[];
  concepts: { key: string; label: string; lesson_id: string; lesson_title: string; state: string; misconception: string | null }[];
};

export async function GET(_req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const auth = await requireUser();
  if (!auth) return NextResponse.json({ error: "non authentifié" }, { status: 401 });
  const { key } = await ctx.params;
  if (!SUBJECT_KEYS.includes(key as SubjectKey)) return NextResponse.json({ error: "matière inconnue" }, { status: 404 });

  const [{ concepts }, { data: attempts }] = await Promise.all([
    selectProgressConcepts(auth.sb, auth.user.id, key),
    auth.sb
      .from("attempts")
      .select("id, payload, result, created_at")
      .eq("user_id", auth.user.id)
      .eq("kind", "progress")
      .contains("payload", { subject: key })
      .order("created_at", { ascending: true })
      .limit(60),
  ]);

  const history = (attempts || [])
    .filter((a) => a.result)
    .map((a) => {
      const r = a.result as { score_pct?: number; awarded?: number; total?: number };
      return { id: a.id as string, at: a.created_at as string, pct: r.score_pct ?? 0, awarded: r.awarded ?? 0, total: r.total ?? 0, n: ((a.payload as ProgressPayload).concepts || []).length };
    });
  const pendingRow = [...(attempts || [])].reverse().find((a) => !a.result);
  const pending = pendingRow
    ? { id: pendingRow.id as string, questions: (pendingRow.payload as ProgressPayload).questions, concepts: (pendingRow.payload as ProgressPayload).concepts }
    : null;

  return NextResponse.json({
    history,
    pending,
    // ce qui serait testé maintenant (aperçu sans IA)
    candidates: concepts.map((c) => ({ key: c.key, label: c.label, lesson_title: c.lesson_title, state: c.state })),
  });
}

export async function POST(_req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const auth = await requireUser();
  if (!auth) return NextResponse.json({ error: "non authentifié" }, { status: 401 });
  const { key } = await ctx.params;
  if (!SUBJECT_KEYS.includes(key as SubjectKey)) return NextResponse.json({ error: "matière inconnue" }, { status: 404 });

  // Un test déjà généré mais pas encore rendu : on le reprend (pas de double facture).
  const { data: open } = await auth.sb
    .from("attempts")
    .select("id, payload, result")
    .eq("user_id", auth.user.id)
    .eq("kind", "progress")
    .contains("payload", { subject: key })
    .is("result", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (open) {
    const p = open.payload as ProgressPayload;
    return NextResponse.json({ attempt_id: open.id, questions: p.questions, concepts: p.concepts, resumed: true });
  }

  const { concepts, asked, anchorLessonId, board } = await selectProgressConcepts(auth.sb, auth.user.id, key);
  if (!anchorLessonId || concepts.length === 0) {
    return NextResponse.json({ error: "Nothing to re-test yet — finish a lesson and its mastery check first." }, { status: 409 });
  }
  const subj = getSubjectBoard(key, board, auth.contentLang);

  try {
    const raw = await askClaude({
      system: quizSystem(auth.firstName, auth.style, subj, concepts, await subjectLevel(auth.sb, auth.user.id, key, auth.currentGrade)) + progressAddendum(concepts, asked),
      content: `PROGRESS CHECK — ${subj.board} ${key}\n\nÉcris les ${concepts.length} questions de re-test (une par concept).`,
      maxTokens: 3500,
      effort: "low",
      workflow: "progress-check",
      lessonId: anchorLessonId,
      userId: auth.user.id,
      sb: auth.sb,
    });
    const parsed = extractJson<{ questions: QuizQuestion[] }>(raw);
    const known = new Set(concepts.map((c) => c.key));
    const questions = (parsed.questions || []).filter((q) => known.has(q.concept_key));
    if (!questions.length) throw new Error("questions vides");

    const payload: ProgressPayload = {
      scope: "progress",
      subject: key,
      questions,
      concepts: concepts.map((c) => ({ key: c.key, label: c.label, lesson_id: c.lesson_id, lesson_title: c.lesson_title, state: c.state, misconception: c.misconception })),
    };
    const { data: attempt, error } = await auth.sb
      .from("attempts")
      .insert({ lesson_id: anchorLessonId, user_id: auth.user.id, kind: "progress", payload })
      .select("id")
      .single();
    if (error || !attempt) throw new Error(error?.message || "attempt");
    return NextResponse.json({ attempt_id: attempt.id, questions, concepts: payload.concepts });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "génération impossible" }, { status: 502 });
  }
}
