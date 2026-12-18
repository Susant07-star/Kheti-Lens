import { NextResponse } from "next/server";
import {
  requireSupabaseUserId,
  supabaseRest,
  SupabaseAuthError,
} from "@/lib/server/supabase-rest";

interface SubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  expirationTime: number | null;
  area: {
    district: string | null;
    municipality: string | null;
    ward: string | null;
    latitude: number | null;
    longitude: number | null;
    is_approximate: boolean;
  };
  cropName: string;
}

function parsePayload(raw: unknown): SubscriptionPayload {
  if (typeof raw !== "object" || raw === null) throw new Error("Invalid payload");
  const record = raw as Record<string, unknown>;
  const endpoint =
    typeof record.endpoint === "string" ? record.endpoint.trim() : "";
  const keys =
    typeof record.keys === "object" && record.keys !== null
      ? (record.keys as Record<string, unknown>)
      : null;
  if (!endpoint || !keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") {
    throw new Error("Invalid push subscription");
  }
  if (!endpoint.startsWith("https://")) throw new Error("Invalid push endpoint");

  const area =
    typeof record.area === "object" && record.area !== null
      ? (record.area as Record<string, unknown>)
      : null;
  if (!area || typeof area.is_approximate !== "boolean") {
    throw new Error("Confirmed area metadata is required");
  }

  const cropName =
    typeof record.cropName === "string" && record.cropName.trim()
      ? record.cropName.trim().slice(0, 80)
      : "Tomato";

  return {
    endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    expirationTime:
      typeof record.expirationTime === "number" &&
      Number.isFinite(record.expirationTime)
        ? record.expirationTime
        : null,
    area: {
      district: typeof area.district === "string" ? area.district : null,
      municipality:
        typeof area.municipality === "string" ? area.municipality : null,
      ward: typeof area.ward === "string" ? area.ward : null,
      latitude:
        typeof area.latitude === "number" && Number.isFinite(area.latitude)
          ? area.latitude
          : null,
      longitude:
        typeof area.longitude === "number" && Number.isFinite(area.longitude)
          ? area.longitude
          : null,
      is_approximate: area.is_approximate,
    },
    cropName,
  };
}

export async function POST(request: Request) {
  try {
    const userId = await requireSupabaseUserId(
      request.headers.get("authorization")
    );
    const payload = parsePayload(await request.json());

    const response = await supabaseRest(
      "push_subscriptions?on_conflict=user_id,endpoint",
      {
        method: "POST",
        headers: {
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify({
          user_id: userId,
          endpoint: payload.endpoint,
          p256dh: payload.keys.p256dh,
          auth: payload.keys.auth,
          expiration_time:
            payload.expirationTime === null
              ? null
              : new Date(payload.expirationTime).toISOString(),
          district: payload.area.district,
          municipality: payload.area.municipality,
          ward: payload.area.ward,
          latitude: payload.area.latitude,
          longitude: payload.area.longitude,
          is_approximate: payload.area.is_approximate,
          crop_name: payload.cropName,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (!response.ok) throw new Error("Failed to store push subscription");

    const preferenceResponse = await supabaseRest(
      "notification_preferences?on_conflict=user_id",
      {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          user_id: userId,
          enabled: true,
          district: payload.area.district,
          municipality: payload.area.municipality,
          ward: payload.area.ward,
          crop_name: payload.cropName,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (!preferenceResponse.ok) {
      throw new Error("Failed to store notification preferences");
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid request" },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await requireSupabaseUserId(
      request.headers.get("authorization")
    );
    let endpoint = "";
    try {
      const body = (await request.json()) as { endpoint?: unknown };
      endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    } catch {
      endpoint = "";
    }

    if (!endpoint) {
      return NextResponse.json(
        { error: "endpoint is required" },
        { status: 400 }
      );
    }

    const encodedEndpoint = encodeURIComponent(endpoint);
    const response = await supabaseRest(
      `push_subscriptions?user_id=eq.${userId}&endpoint=eq.${encodedEndpoint}`,
      { method: "DELETE" }
    );
    if (!response.ok) throw new Error("Failed to remove push subscription");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid request" },
      { status: 400 }
    );
  }
}
