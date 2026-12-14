// Correction d'un Progress check : verdict par question + par concept, mise à
// jour de la maîtrise dans CHAQUE leçon d'origine, score global pour la courbe.
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/routeAuth";
import { SUBJECT_KEYS, getSubjectBoard, type SubjectKey } from "@/lib/subjects";
import { askClaude, extractJson } from "@/lib/claude";
import { gradeSystem, gradeAuditSystem, formatAnswers } from "@/lib/prompts";
import { applyVerdicts } from "@/lib/mastery";
import type { Concept, QuizGrade, QuizQuestion } from "@/lib/types";

export const maxDuration = 300;

type Pc = { key: string; label: string; lesson_id: string; lesson_title: string; state: string; misconception: string | null };

export async function POST(req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const auth = await requireUser();
  if (!auth) return NextResponse.json({ error: "non authentifié" }, { status: 401 });
  const { key } = await ctx.params;
  if (!SUBJECT_KEYS.includes(key as SubjectKey)) return NextResponse.json({ error: "matière inconnue" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const attemptId = String(body?.attempt_id || "");
  const answers: { id: string; answer: string }[] = Array.isArray(body?.answers) ? body.answers : [];
  if (!attemptId || !answers.length) return NextResponse.json({ error: "réponses manquantes" }, { status: 400 });

  const { data: attempt } = await auth.sb
    .from("attempts")
    .select("id, lesson_id, payload, result")
    .eq("id", attemptId)
    .eq("user_id", auth.user.id)
    .eq("kind", "progress")
    .maybeSingle();
  if (!attempt) return NextResponse.json({ error: "tentative introuvable" }, { status: 404 });
  if (attempt.result) return NextResponse.json({ grade: attempt.result }); // idempotent

  const payload = attempt.payload as { questions: QuizQuestion[]; concepts: Pc[] };
  const questions = payload.questions || [];
  const pcs = payload.concepts || [];
  const concepts: Concept[] = pcs.map((c) => ({ key: c.key, label: c.label }));
  const { data: lesson } = await auth.sb.from("lessons").select("exam_board").eq("id", attempt.lesson_id).maybeSingle();
  const subj = getSubjectBoard(key, lesson?.exam_board as string | null, auth.contentLang);

  try {
    let grade = extractJson<QuizGrade>(
      await askClaude({
        system: gradeSystem(auth.firstName, auth.style, subj, concepts),
        content: `PROGRESS CHECK (re-test espacé de plusieurs leçons)\n\n${formatAnswers(questions, answers)}\n\nCorrige, diagnostique par concept, nomme les méprises.`,
        maxTokens: 14000,
        workflow: "progress-grade",
        lessonId: attempt.lesson_id as string,
        userId: auth.user.id,
        sb: auth.sb,
      })
    );
    // Relecture d'examinateur — best-effort, comme pour les autres corrections.
    try {
      const audited = extractJson<QuizGrade>(
        await askClaude({
          system: gradeAuditSystem(auth.firstName, auth.style, subj),
          content: `${formatAnswers(questions, answers)}\n\nCORRECTION PROPOSÉE (relis, répare, rends le JSON final) :\n${JSON.stringify(grade)}`,
          maxTokens: 16000,
          effort: "medium",
          model: "claude-opus-5",
          workflow: "progress-grade-audit",
          lessonId: attempt.lesson_id as string,
          userId: auth.user.id,
          sb: auth.sb,
        })
      );
      if (Array.isArray(audited?.items) && audited.items.length === grade.items?.length) grade = audited;
    } catch {
      // on garde la correction initiale
    }

    const awarded = (grade.items || []).reduce((s, i) => s + (i.marks_awarded || 0), 0);
    const total = (grade.items || []).reduce((s, i) => s + (i.marks_total || 0), 0);
    const score_pct = total > 0 ? Math.round((100 * awarded) / total) : 0;

    // Avant → après, par concept (pour montrer le progrès concret à l'élève).
    const changes = pcs.map((c) => {
      const v = grade.concepts?.find((x) => x.concept_key === c.key);
      return { key: c.key, label: c.label, lesson_title: c.lesson_title, before: c.state, after: v?.status || null, note: v?.note || "" };
    });
    const result = { ...grade, score_pct, awarded, total, changes };
    await auth.sb.from("attempts").update({ result }).eq("id", attempt.id);

    // La maîtrise se met à jour dans la leçon d'origine de chaque concept.
    const byLesson = new Map<string, Pc[]>();
    for (const c of pcs) byLesson.set(c.lesson_id, [...(byLesson.get(c.lesson_id) || []), c]);
    for (const [lessonId, group] of byLesson) {
      const verdicts = group
        .map((c) => {
          const v = grade.concepts?.find((x) => x.concept_key === c.key);
          if (!v) return null;
          const q = questions.find((qq) => qq.concept_key === c.key);
          const mis = grade.items?.find((i) => i.id === q?.id)?.misconception || null;
          return { concept_key: c.key, status: v.status, misconception: mis };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);
      if (verdicts.length) {
        await applyVerdicts({
          sb: auth.sb, userId: auth.user.id, lessonId, subject: key,
          concepts: group.map((c) => ({ key: c.key, label: c.label })),
          verdicts, source: "progress",
        });
      }
    }
    return NextResponse.json({ grade: result });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "correction impossible" }, { status: 502 });
  }
}
