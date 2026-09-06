"use client";

// Garde de consentement parental pour les comptes créés via « Continue with
// Google » (Emma s'adresse à des mineurs : l'accès exige l'email du parent /
// tuteur légal et son consentement horodaté). Un élève sans consentement
// enregistré est renvoyé ici par le middleware et ne peut rien faire d'autre
// tant qu'il n'a pas rempli ce formulaire.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";

export default function ConsentPage() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ first_name: firstName.trim(), parent_email: parentEmail.trim(), consent }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error || "Something went wrong");
      router.push("/onboarding");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try { await supabaseBrowser().auth.signOut(); } catch {}
    router.push("/login");
  }

  return (
    <div className="max-w-md mx-auto py-10">
      <div className="card p-8">
        <h1 className="font-serif font-black text-2xl text-indigo-deep">One last step</h1>
        <p className="text-muted text-sm mt-1.5">
          Coach Emma Student is for students, who may be minors. To activate the account we need
          the consent of a parent or legal guardian.
        </p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label className="text-sm font-semibold">Student&apos;s first name</label>
            <input className="input mt-1" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Maxence" required />
          </div>
          <div>
            <label className="text-sm font-semibold">Parent / legal guardian email</label>
            <input className="input mt-1" type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} placeholder="parent@example.com" required />
            <p className="text-xs text-faint mt-1">Used for follow-up: consent, the sign-in letter and progress summaries.</p>
          </div>
          <label className="flex items-start gap-2.5 text-[13px] leading-snug cursor-pointer bg-indigo-soft rounded-xl px-3.5 py-3">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#064E3B]" required />
            <span className="text-muted">
              I confirm that the student&apos;s parent or legal guardian is aware of this
              registration and <b className="text-ink">consents</b> to it. They will be able to
              follow activity and progress, and request deletion of the account at any time.
            </span>
          </label>
          {error && <p className="text-sm text-gap font-semibold">{error}</p>}
          <button className="btn-primary w-full !py-3" disabled={busy}>
            {busy ? "One moment…" : "Activate the account"}
          </button>
        </form>
        <p className="text-sm text-muted mt-5 text-center">
          <button className="text-indigo font-semibold" onClick={signOut}>Sign out</button>
        </p>
      </div>
    </div>
  );
}
