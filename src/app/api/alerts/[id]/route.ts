import { NextResponse } from "next/server";
import {
  requireSupabaseUserId,
  supabaseRest,
  SupabaseAuthError,
} from "@/lib/server/supabase-rest";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await requireSupabaseUserId(
      request.headers.get("authorization")
    );
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: "Invalid alert id" }, { status: 400 });
    }
    const response = await supabaseRest(
      `weather_alerts?id=eq.${encodeURIComponent(id)}&user_id=eq.${userId}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ read_at: new Date().toISOString() }),
      }
    );
    if (!response.ok) throw new Error("Failed to mark alert read");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unavailable" },
      { status: 503 }
    );
  }
}
