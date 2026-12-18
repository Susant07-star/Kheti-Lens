import { getSupabaseServerConfig } from "@/lib/server/env";

export class SupabaseAuthError extends Error {
  constructor(message = "Supabase authentication is required.") {
    super(message);
  }
}

export async function requireSupabaseUserId(
  authorization: string | null,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<string> {
  if (!authorization?.startsWith("Bearer ")) {
    throw new SupabaseAuthError();
  }

  const config = getSupabaseServerConfig();
  if (!config) {
    throw new SupabaseAuthError("Supabase is not configured.");
  }

  const response = await fetchImpl(`${config.url}/auth/v1/user`, {
    headers: {
      apikey: config.anonKey,
      Authorization: authorization,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new SupabaseAuthError();
  }

  const body = (await response.json()) as { id?: unknown };
  if (typeof body.id !== "string" || body.id.length === 0) {
    throw new SupabaseAuthError();
  }
  return body.id;
}

export async function supabaseRest(
  path: string,
  init: RequestInit & { method: string }
): Promise<Response> {
  const config = getSupabaseServerConfig();
  if (!config?.serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  }

  return globalThis.fetch(`${config.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
}
