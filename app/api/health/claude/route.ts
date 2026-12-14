// SONDE DE SANTÉ de la clé API Claude — publique, sans donnée sensible.
// Répond 200 si la clé est acceptée, 503 sinon : branchée sur un moniteur
// d'uptime (UptimeRobot, Better Stack…), elle prévient dès que la clé tombe.
// Utilise count_tokens : aucun coût, aucune génération.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ ok: false, claude: "missing_key" }, { status: 503 });
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages/count_tokens", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-5", messages: [{ role: "user", content: "ping" }] }),
    });
    if (r.status === 401 || r.status === 403) return NextResponse.json({ ok: false, claude: "key_rejected" }, { status: 503 });
    if (!r.ok && r.status !== 429) return NextResponse.json({ ok: false, claude: `http_${r.status}` }, { status: 503 });
    return NextResponse.json({ ok: true, claude: "ok" });
  } catch {
    return NextResponse.json({ ok: false, claude: "unreachable" }, { status: 503 });
  }
}
