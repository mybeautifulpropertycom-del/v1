// Server-only. Administrative requests always verify the signed-in identity
// and the protected role before using the service client.
import { createClient } from "@supabase/supabase-js";
import {
  billingUser,
  BillingError,
  billingJson,
  readLimitedBody,
  UUID,
} from "./stripe-server";

export async function platformAdmin(request: Request) {
  const { user, db } = await billingUser(request);
  const { data: allowed, error } = await db.rpc("is_platform_admin");
  if (error || allowed !== true)
    throw new BillingError("Este necesar accesul de administrator.", 403);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new BillingError("Serviciul de administrare nu este configurat.");
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(15000) }),
    },
  });
  return { user, admin };
}

export function managedOwner(value: unknown, actor: string) {
  if (
    typeof value !== "string" ||
    !UUID.test(value) ||
    value.toLowerCase() === actor
  )
    throw new BillingError("Alege un cont de agent sau proprietar.", 400);
  return value.toLowerCase();
}

export async function managedProfile(
  admin: Awaited<ReturnType<typeof platformAdmin>>["admin"],
  owner: string,
) {
  const [profile, cleanup] = await Promise.all([
    admin.from("profiles").select("*").eq("id", owner).maybeSingle(),
    admin
      .from("account_cleanup_jobs")
      .select("id")
      .eq("kind", "account")
      .eq("owner_id", owner)
      .limit(1)
      .maybeSingle(),
  ]);
  if (profile.error || cleanup.error) throw new Error("Account unavailable");
  if (!profile.data || cleanup.data)
    throw new BillingError("Contul selectat nu mai este disponibil.", 404);
  return profile.data;
}

export async function managedContext(request: Request, selected: unknown) {
  const { user, admin } = await platformAdmin(request);
  const owner = managedOwner(selected, user.id);
  await managedProfile(admin, owner);
  return { admin, owner };
}

export async function managedBody(request: Request) {
  const raw = await readLimitedBody(request, 16384);
  try {
    return JSON.parse(raw);
  } catch {
    throw new BillingError("Datele trimise sunt invalide.", 400);
  }
}

export function requireManagedResult(error: { code?: string } | null) {
  if (!error) return;
  if (error.code === "42501")
    throw new BillingError(
      "Această acțiune nu este disponibilă pentru contul selectat.",
      403,
    );
  if (error.code === "P0404")
    throw new BillingError(
      "Datele nu mai sunt disponibile în contul selectat.",
      404,
    );
  if (error.code === "P0409")
    throw new BillingError(
      "Datele s-au schimbat între timp. Reîncarcă pagina înainte de a salva.",
      409,
    );
  if (error.code === "PGRST202" || error.code === "42883")
    throw new BillingError(
      "Aplică actualizarea pentru administrarea conturilor în Supabase.",
      503,
    );
  if (
    error.code?.startsWith("22") ||
    error.code?.startsWith("23") ||
    error.code === "P0001"
  )
    throw new BillingError("Verifică datele și încearcă din nou.", 400);
  throw error;
}
export function adminFailure(error: unknown) {
  if (error instanceof BillingError)
    return billingJson({ error: error.message }, error.status);
  console.warn(JSON.stringify({ event: "platform_admin_request_failed" }));
  return billingJson(
    {
      error:
        "Acțiunea de administrare nu a putut fi finalizată. Încearcă din nou.",
    },
    503,
  );
}
