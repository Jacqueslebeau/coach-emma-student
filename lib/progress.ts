import type { SupabaseClient } from "@supabase/supabase-js";
import type { Concept } from "@/lib/types";

// PROGRESS CHECK : un re-test espacé, par matière, qui puise dans TOUT ce que
// l'élève a déjà vu — points faibles ouverts d'abord, puis concepts fragiles,
// puis concepts « acquis » à re-vérifier (rétention) — sans jamais reposer une
// question déjà posée.

export type ProgressConcept = Concept & {
  lesson_id: string;
  lesson_title: string;
  state: "open" | "fragile" | "non_acquis" | "retention";
  misconception: string | null;
};

const MAX_CONCEPTS = 6;
const RETENTION_AFTER_MS = 5 * 864e5; // un concept « acquis » se re-vérifie après 5 jours
const MAX_RETENTION = 2;

export async function selectProgressConcepts(sb: SupabaseClient, userId: string, subject: string) {
  const { data: lessons } = await sb
    .from("lessons")
    .select("id, title, concepts, exam_board, created_at")
    .eq("user_id", userId)
    .eq("subject", subject)
    .order("created_at", { ascending: false })
    .limit(100);
  const ls = lessons || [];
  const ids = ls.length ? ls.map((l) => l.id as string) : ["00000000-0000-0000-0000-000000000000"];

  const [{ data: mastery }, { data: weak }, { data: prior }] = await Promise.all([
    sb.from("concept_mastery").select("lesson_id, concept_key, label, status, updated_at").eq("user_id", userId).in("lesson_id", ids),
    sb.from("weak_points").select("lesson_id, concept_key, misconception, due_at").eq("user_id", userId).eq("status", "open").in("lesson_id", ids),
    sb.from("attempts").select("kind, payload").eq("user_id", userId).in("kind", ["quiz", "remediation", "progress"]).in("lesson_id", ids).order("created_at", { ascending: false }).limit(60),
  ]);

  const lessonById = new Map(ls.map((l) => [l.id as string, l]));
  const weakBy = new Map((weak || []).map((w) => [`${w.lesson_id}:${w.concept_key}`, w]));

  type Cand = ProgressConcept & { rank: number; at: number };
  const cands: Cand[] = [];
  for (const m of mastery || []) {
    const lesson = lessonById.get(m.lesson_id as string);
    if (!lesson) continue;
    const w = weakBy.get(`${m.lesson_id}:${m.concept_key}`);
    const at = new Date(m.updated_at as string).getTime();
    let state: ProgressConcept["state"];
    let rank: number;
    if (w) {
      state = "open";
      // les rappels échus d'abord
      rank = w.due_at && new Date(w.due_at as string).getTime() <= Date.now() ? 0 : 1;
    } else if (m.status === "non_acquis") { state = "non_acquis"; rank = 2; }
    else if (m.status === "fragile") { state = "fragile"; rank = 3; }
    else if (Date.now() - at > RETENTION_AFTER_MS) { state = "retention"; rank = 4; }
    else continue;
    const full = ((lesson.concepts || []) as Concept[]).find((c) => c.key === m.concept_key);
    cands.push({
      key: m.concept_key as string,
      label: full?.label || (m.label as string) || (m.concept_key as string),
      spec_ref: full?.spec_ref,
      why: full?.why,
      lesson_id: m.lesson_id as string,
      lesson_title: (lesson.title as string) || "",
      state,
      misconception: (w?.misconception as string) || null,
      rank,
      at,
    });
  }
  // plus urgent d'abord ; à rang égal, le plus ancien (le plus « oublié »)
  cands.sort((a, b) => a.rank - b.rank || a.at - b.at);

  const picked: ProgressConcept[] = [];
  const seen = new Set<string>();
  let retention = 0;
  for (const c of cands) {
    if (picked.length >= MAX_CONCEPTS) break;
    if (seen.has(c.key)) continue; // une clé = une question (le mapping clé → leçon reste univoque)
    if (c.state === "retention") {
      if (retention >= MAX_RETENTION) continue;
      retention++;
    }
    seen.add(c.key);
    const { rank: _r, at: _a, ...rest } = c;
    void _r; void _a;
    picked.push(rest);
  }

  // Questions déjà posées (quiz, remédiations, anciens progress checks) : à ne jamais répéter.
  const asked: string[] = [];
  for (const a of prior || []) {
    const qs = ((a.payload as { questions?: { question?: string }[] })?.questions || []);
    for (const q of qs) if (q.question) asked.push(String(q.question).replace(/\s+/g, " ").slice(0, 180));
  }

  return {
    concepts: picked,
    asked: asked.slice(0, 60),
    anchorLessonId: ls[0]?.id as string | undefined,
    board: (ls[0]?.exam_board as string) || null,
  };
}

export function progressAddendum(concepts: ProgressConcept[], asked: string[]) {
  return `

MODE PROGRESS CHECK (ceci REMPLACE le cadre « une leçon » ci-dessus) :
- Ce n'est PAS la vérification d'une leçon : c'est un RE-TEST ESPACÉ qui puise dans plusieurs leçons passées. Écris EXACTEMENT UNE question par concept listé (${concepts.length} questions au total, ids q1…q${concepts.length}), dans l'ordre des concepts.
- Aucun cours n'est ouvert : n'écris jamais « comme dans le cours / la leçon ».
- Concepts avec MÉPRISE CONNUE : la question est conçue pour DÉMASQUER cette méprise (un cas où la croyance fausse donne une mauvaise réponse). Concepts « à ré-vérifier » (déjà acquis) : une question de RÉTENTION appliquée dans un contexte nouveau.
- Valeurs, contexte et angle TOUJOURS NEUFS par rapport à ce qui a déjà été posé. Pour un élève en difficulté, reste progressif (la première question met en confiance) mais ne triche jamais sur le niveau : on mesure.
${concepts.map((c) => `- ${c.key} [${c.state === "retention" ? "à ré-vérifier" : c.state === "open" ? "point faible ouvert" : c.state === "fragile" ? "fragile" : "non acquis"}] (leçon « ${c.lesson_title} »)${c.misconception ? ` — méprise connue : ${c.misconception}` : ""}`).join("\n")}
${asked.length ? `\nQUESTIONS DÉJÀ POSÉES — NE LES RÉPÈTE NI NE LES REFORMULE (change les données, le contexte et l'angle) :\n${asked.map((q) => `· ${q}`).join("\n")}\n` : ""}`;
}

// Même garde-fou « pas de répétition » pour la vérification de maîtrise d'une leçon.
export function askedBlock(asked: string[]) {
  if (!asked.length) return "";
  return `\n\nQUESTIONS DÉJÀ POSÉES SUR CETTE LEÇON — NE LES RÉPÈTE NI NE LES REFORMULE (nouvelles données, nouveau contexte, nouvel angle) :\n${asked.map((q) => `· ${q}`).join("\n")}`;
}
