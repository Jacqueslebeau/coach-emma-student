// Enregistrement du consentement parental APRÈS coup — utilisé quand un élève
// arrive par « Continue with Google » (le trigger crée alors le profil sans
// consentement). L'élève ne peut pas accéder à l'app tant que ce POST n'a pas
// enregistré l'email du parent/tuteur + l'horodatage du consentement.
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/routeAuth";

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (!auth) return NextResponse.json({ error: "not authenticated" }, { status: 401 });

  let body: any = {};
  try { body = await req.json(); } catch {}
  const parentEmail = String(body?.parent_email || "").trim();
  const firstName = String(body?.first_name || "").trim();
  const consent = body?.consent === true;

  if (!consent) return NextResponse.json({ error: "Parental consent is required." }, { status: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parentEmail)) {
    return NextResponse.json({ error: "A valid parent / guardian email is required." }, { status: 400 });
  }

  // Écriture via le client lié à la session (RLS : chacun ne met à jour que
  // sa propre fiche). On n'écrase pas un consentement déjà enregistré.
  const patch: Record<string, unknown> = { parent_email: parentEmail, parent_consent_at: new Date().toISOString() };
  if (firstName) patch.first_name = firstName;
  const { error } = await auth.sb
    .from("student_profiles")
    .update(patch)
    .eq("user_id", auth.user.id)
    .is("parent_consent_at", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
