import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

// Callback OAuth (Google). Supabase renvoie ?code=... après consentement.
// On échange le code contre une session, puis on redirige vers /dashboard.
// La GARDE DE CONSENTEMENT (middleware) intercepte ensuite : si aucun
// consentement parental n'est enregistré pour ce compte (cas d'un nouvel
// élève arrivé par Google), il est envoyé vers /consent avant tout accès.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") || "/dashboard";
  if (code) {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL("/login?e=oauth", url.origin));
}
