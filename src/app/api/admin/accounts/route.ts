import { platformAdmin, adminFailure } from "@/lib/platform-admin";
import { billingJson } from "@/lib/stripe-server";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const { user, admin } = await platformAdmin(request);
    const params = new URL(request.url).searchParams;
    const page = Math.min(
      100000,
      Math.max(0, Math.floor(Number(params.get("page")) || 0)),
    );
    const search = (params.get("search") || "")
      .slice(0, 100)
      .replace(/[^\p{L}\p{N}@. _+-]/gu, "");
    let query = admin
      .from("platform_account_directory")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id")
      .range(page * 25, page * 25 + 24);
    const managed = params.get("managed") === "1";
    if (managed) query = query.neq("id", user.id);
    if (search)
      query = query.or(
        `name.ilike.%${search}%,login_email.ilike.%${search}%,agency.ilike.%${search}%`,
      );
    const { data, error, count } = await query;
    if (error) throw error;
    const ids = (data || []).map((account) => account.id);
    const [{ data: pending, error: cleanupError }, roles] = await Promise.all([
      ids.length
        ? admin
            .from("account_cleanup_jobs")
            .select("owner_id")
            .eq("kind", "account")
            .in("owner_id", ids)
        : { data: [], error: null },
      managed && ids.length
        ? admin.from("profiles").select("id,profile_role").in("id", ids)
        : { data: [], error: null },
    ]);
    if (cleanupError) throw cleanupError;
    if (roles.error) throw roles.error;
    const deleting = new Set((pending || []).map((job) => job.owner_id));
    const profileRoles = new Map(
      (roles.data || []).map((profile) => [profile.id, profile.profile_role]),
    );
    return billingJson({
      accounts: (data || []).map((account) => ({
        ...account,
        deleting: deleting.has(account.id),
        ...(managed
          ? { profile_role: profileRoles.get(account.id) ?? null }
          : {}),
      })),
      total: count || 0,
      page,
    });
  } catch (error) {
    return adminFailure(error);
  }
}
