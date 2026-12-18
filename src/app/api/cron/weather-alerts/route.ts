import { NextRequest, NextResponse } from "next/server";
import * as webpush from "web-push";
import { fetchOpenMeteoWeatherContext } from "@/lib/server/open-meteo";
import { evaluateWeatherRisks } from "@/lib/server/weather-risk-engine";
import { supabaseRest } from "@/lib/server/supabase-rest";
import type { ConfirmedArea } from "@/types/context";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (
    cronSecret &&
    request.headers.get("authorization") !== `Bearer ${cronSecret}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) {
    return NextResponse.json(
      { error: "VAPID credentials are not configured" },
      { status: 503 }
    );
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const subscriptionsResponse = await supabaseRest(
    "push_subscriptions?select=*&order=updated_at.asc",
    { method: "GET" }
  );
  if (!subscriptionsResponse.ok) {
    return NextResponse.json(
      { error: "Could not load push subscriptions" },
      { status: 503 }
    );
  }

  const subscriptions =
    (await subscriptionsResponse.json()) as Array<Record<string, unknown>>;
  let checked = 0;
  let inserted = 0;
  let pushed = 0;
  let expiredRemoved = 0;

  await supabaseRest(
    "weather_alerts?expires_at=lt.now()",
    { method: "DELETE" }
  ).then((response) => {
    if (response.ok) expiredRemoved = 1;
  });

  for (const subscription of subscriptions) {
    const userId = String(subscription.user_id);
    const district =
      typeof subscription.district === "string" ? subscription.district : "";
    const municipality =
      typeof subscription.municipality === "string"
        ? subscription.municipality
        : "";
    if (!district || !municipality) continue;

    const latitude =
      typeof subscription.latitude === "number"
        ? subscription.latitude
        : null;
    const longitude =
      typeof subscription.longitude === "number"
        ? subscription.longitude
        : null;
    const area: ConfirmedArea =
      latitude !== null && longitude !== null
        ? {
            mode: "manual_locality",
            district,
            municipality,
            ward:
              typeof subscription.ward === "string"
                ? subscription.ward
                : undefined,
            representative_point: {
              latitude,
              longitude,
              source: "Farmer-confirmed municipality representative point",
              is_approximate: true,
            },
            confirmed_at: new Date().toISOString(),
          }
        : {
            mode: "none",
          };
    if (area.mode === "none") continue;

    const preferenceResponse = await supabaseRest(
      `notification_preferences?user_id=eq.${encodeURIComponent(userId)}&select=*`,
      { method: "GET" }
    );
    let preferences: Record<string, unknown> | null = null;
    if (preferenceResponse.ok) {
      const rows = (await preferenceResponse.json()) as Array<Record<string, unknown>>;
      preferences = rows[0] ?? null;
    }
    if (preferences?.enabled === false) continue;

    const weather = await fetchOpenMeteoWeatherContext(area);
    if (weather.status !== "available" || !weather.data) continue;
    checked += 1;
    const cropName =
      typeof subscription.crop_name === "string"
        ? subscription.crop_name
        : "Tomato";
    const risks = evaluateWeatherRisks(weather.data, {
      cropName,
      areaLabel: `${municipality}, ${district}`,
    });

    for (const risk of risks) {
      if (
        (risk.type === "HEAVY_RAIN" && preferences?.rainfall === false) ||
        (risk.type === "HEAT" && preferences?.heat === false) ||
        (risk.type === "STRONG_WIND" && preferences?.wind === false) ||
        (risk.type === "HIGH_HUMIDITY" && preferences?.humidity === false)
      ) {
        continue;
      }
      const insertResponse = await supabaseRest(
        "weather_alerts?on_conflict=user_id,dedupe_key",
        {
          method: "POST",
          headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify({
            user_id: userId,
            dedupe_key: risk.dedupeKey,
            title: risk.title,
            description: risk.description,
            severity: risk.severity,
            affected_area: `${municipality}, ${district}`,
            crop_name: cropName,
            forecast_time: risk.forecastTime,
            expires_at: risk.expiresAt,
            precautions: risk.precautions,
            source: weather.source,
            retrieved_at: weather.retrieved_at,
            is_demo_data: false,
          }),
        }
      );

      if (insertResponse.ok) {
        const insertedRows = await insertResponse.json().catch(() => []);
        if (Array.isArray(insertedRows) && insertedRows.length > 0) {
          inserted += 1;
          const insertedAlert = insertedRows[0] as Record<string, unknown>;
          try {
            await webpush.sendNotification(
              {
                endpoint: String(subscription.endpoint),
                keys: {
                  p256dh: String(subscription.p256dh),
                  auth: String(subscription.auth),
                },
              },
              JSON.stringify({
                title: risk.title,
                body: risk.description,
                alertId: String(insertedAlert.id),
                url: "/",
              })
            );
            pushed += 1;
            await supabaseRest(
              `push_subscriptions?id=eq.${encodeURIComponent(String(subscription.id))}`,
              {
                method: "PATCH",
                body: JSON.stringify({
                  last_used_at: new Date().toISOString(),
                }),
              }
            );
          } catch (error) {
            const status =
              typeof error === "object" &&
              error !== null &&
              "statusCode" in error
                ? Number((error as { statusCode?: unknown }).statusCode)
                : null;
            if (status === 410 || status === 404) {
              await supabaseRest(
                `push_subscriptions?id=eq.${encodeURIComponent(String(subscription.id))}`,
                { method: "DELETE" }
              );
            }
          }
        }
      }
    }
  }

  return NextResponse.json({
    checked,
    inserted,
    pushed,
    expiredRemoved,
  });
}
