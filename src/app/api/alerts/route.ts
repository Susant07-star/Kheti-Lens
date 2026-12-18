import { NextResponse } from "next/server";
import {
  requireSupabaseUserId,
  supabaseRest,
  SupabaseAuthError,
} from "@/lib/server/supabase-rest";

export async function GET(request: Request) {
  try {
    const userId = await requireSupabaseUserId(
      request.headers.get("authorization")
    );
    const response = await supabaseRest(
      `weather_alerts?user_id=eq.${userId}&expires_at=gt.now()&order=forecast_time.desc&limit=50`,
      { method: "GET" }
    );
    if (!response.ok) throw new Error("Failed to load weather alerts");
    const rows = (await response.json()) as Array<Record<string, unknown>>;
    const alerts = rows.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      description: String(row.description),
      severity: String(row.severity) as "LOW" | "MEDIUM" | "HIGH",
      affected_area: String(row.affected_area),
      crop_name: String(row.crop_name),
      forecast_time: String(row.forecast_time),
      expires_at: String(row.expires_at),
      precautions: Array.isArray(row.precautions)
        ? row.precautions.filter((item): item is string => typeof item === "string")
        : [],
      source: String(row.source),
      retrieved_at: String(row.retrieved_at),
      read_at: typeof row.read_at === "string" ? row.read_at : null,
      is_demo_data: row.is_demo_data === true,
    }));
    return NextResponse.json({ alerts }, { headers: { "Cache-Control": "no-store" } });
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
