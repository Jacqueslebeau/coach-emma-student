import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "@/lib/publicConfig";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Rafraîchit la session Supabase à chaque requête (pattern @supabase/ssr),
// et protège les pages de l'app : sans session → /login.
// GARDE DE CONSENTEMENT : un compte authentifié SANS consentement parental
// enregistré (élève arrivé par « Continue with Google ») est renvoyé vers
// /consent tant qu'il n'a pas fourni l'email du parent + le consentement. La
// création par email/mot de passe capture déjà le consentement au formulaire ;
// cette garde ferme le chemin Google pour un produit destiné à des mineurs.
const PUBLIC_PATHS = ["/login", "/demo", "/api/health", "/auth/callback"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(items: { name: string; value: string; options?: Record<string, unknown> }[]) {
          items.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          items.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic = pathname === "/" || PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  const isApi = pathname.startsWith("/api/");
  if (!user && !isPublic && !isApi) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Garde de consentement : compte connecté mais sans consentement parental
  // enregistré → /consent (sauf sur /consent lui-même et les routes API/publiques).
  if (user && !isApi && !isPublic && pathname !== "/consent") {
    const { data: prof } = await supabase
      .from("student_profiles")
      .select("parent_consent_at")
      .eq("user_id", user.id)
      .maybeSingle();
    // Consentement absent (nouvel élève Google) → étape de consentement obligatoire.
    // Si le profil n'existe pas encore, on laisse passer (le trigger le crée juste après).
    if (prof && !prof.parent_consent_at) {
      const url = request.nextUrl.clone();
      url.pathname = "/consent";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
