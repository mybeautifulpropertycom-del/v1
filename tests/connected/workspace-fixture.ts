import { expect, type Page } from "@playwright/test";
import type { Profile, Property } from "../../src/lib/model";
import { demoWorkspace } from "../../src/lib/demo";
export type TestLead = {
  id: string;
  property_id: string | null;
  name: string;
  email: string;
  phone: string;
  message: string;
  created_at: string;
  read_at?: string | null;
  crm_stage?: string;
  viewing_requested_on?: string | null;
  viewing_scheduled_on?: string | null;
  viewing_scheduled_time?: string | null;
  crm_removed_at?: string | null;
  is_demo?: boolean;
};

export const owner = "11111111-1111-4111-8111-111111111111";
export const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export async function workspace(
  page: Page,
  overrides: Partial<Property> = {},
  initialLeads: TestLead[] = [],
  isAdmin = false,
  profileRole?: Profile["profile_role"],
) {
  const data = demoWorkspace();
  let profile = {
    ...data.profile,
    id: owner,
    profile_role: profileRole ?? data.profile.profile_role,
  };
  let property: Property = {
    ...data.properties[1],
    id,
    owner_id: owner,
    status: "draft",
    images: [
      `${process.env.NEXT_PUBLIC_SUPABASE_URL || "https://browser-test.supabase.co"}/storage/v1/object/public/property-images/${owner}/${id}/photo.webp`,
    ],
    ...overrides,
  };
  let deleted = false;
  let leads = initialLeads.map((lead) => ({ ...lead }));
  const removedPhotos: string[] = [];
  let uploads = 0;
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: owner, exp: expires, role: "authenticated", aud: "authenticated" })).toString("base64url")}.test-signature`;
  const user = {
    id: owner,
    email: profile.email,
    aud: "authenticated",
    role: "authenticated",
  };
  await page.route("**/api/featured", async (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().postDataJSON()?.action === "states"
    )
      return route.fulfill({
        json: { states: [], serverNow: new Date().toISOString() },
      });
    return route.fallback();
  });
  await page.addInitScript(
    ({ token, user, expires, storageKey }) => {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: token,
          refresh_token: "test-refresh",
          token_type: "bearer",
          expires_at: expires,
          expires_in: 3600,
          user,
        }),
      );
    },
    {
      token,
      user,
      expires,
      storageKey: `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "https://browser-test.supabase.co").hostname.split(".")[0]}-auth-token`,
    },
  );
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/storage/")) {
      if (route.request().method() === "POST") {
        uploads++;
        expect(url.pathname).toContain(`/agent-avatars/${owner}/`);
        return route.fulfill({ json: { Key: url.pathname } });
      }
      if (route.request().method() === "DELETE") {
        removedPhotos.push(...route.request().postDataJSON().prefixes);
        return route.fulfill({ json: [] });
      }
      return route.fulfill({
        path: "public/images/villa.jpg",
        contentType: "image/jpeg",
      });
    }
    if (url.pathname === "/rest/v1/rpc/is_platform_admin")
      return route.fulfill({ json: isAdmin });
    if (url.pathname === "/rest/v1/rpc/admin_white_label_workspace")
      return route.fulfill({ json: { agency: null, invitations: [] } });
    if (url.pathname === "/rest/v1/agent_onboarding")
      return route.fulfill({ json: null });
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: user });
    if (url.pathname === "/rest/v1/profiles") {
      if (route.request().method() === "PATCH") {
        profile = { ...profile, ...route.request().postDataJSON() };
        return route.fulfill({ json: { id: owner } });
      }
      return route.fulfill({ json: profile });
    }
    if (url.pathname === "/rest/v1/rpc/delete_owned_property") {
      expect(route.request().postDataJSON()).toEqual({ property_id: id });
      const result = !deleted;
      deleted = true;
      leads = leads.map((lead) => ({
        ...lead,
        property_id: lead.property_id === id ? null : lead.property_id,
      }));
      return route.fulfill({ json: result });
    }
    if (url.pathname === "/rest/v1/rpc/remove_lost_crm_inquiry") {
      const { inquiry_id } = route.request().postDataJSON();
      const lead = leads.find(
        (item) =>
          item.id === inquiry_id &&
          item.crm_stage === "lost" &&
          item.crm_removed_at === null,
      );
      if (!lead || profile.profile_role !== "agent")
        return route.fulfill({ json: false });
      lead.crm_removed_at = new Date().toISOString();
      return route.fulfill({ json: true });
    }
    if (url.pathname === "/rest/v1/rpc/update_agent_inquiry") {
      const { inquiry_id, new_stage, scheduled_day, scheduled_time } = route
        .request()
        .postDataJSON();
      const lead = leads.find((item) => item.id === inquiry_id);
      if (!lead || profile.profile_role !== "agent")
        return route.fulfill({ status: 403, json: {} });
      if (scheduled_day && scheduled_time) {
        lead.crm_stage = "scheduled";
        lead.viewing_scheduled_on = scheduled_day;
        lead.viewing_scheduled_time = scheduled_time;
      } else {
        lead.crm_stage = new_stage;
      }
      return route.fulfill({
        json: {
          id: lead.id,
          crm_stage: lead.crm_stage,
          viewing_scheduled_on: lead.viewing_scheduled_on,
          viewing_scheduled_time: lead.viewing_scheduled_time,
        },
      });
    }
    if (url.pathname === "/rest/v1/rpc/mark_inquiries_read") {
      const ids = route.request().postDataJSON().inquiry_ids as string[];
      let changed = 0;
      leads = leads.map((lead) => {
        if (!ids.includes(lead.id) || lead.read_at) return lead;
        changed++;
        return { ...lead, read_at: new Date().toISOString() };
      });
      return route.fulfill({ json: changed });
    }
    if (url.pathname === "/rest/v1/inquiries") {
      if (route.request().method() === "HEAD") {
        const count = leads.filter((lead) => !lead.read_at).length;
        return route.fulfill({
          status: 200,
          headers: {
            "Content-Range": `*/${count}`,
            "Access-Control-Expose-Headers": "Content-Range",
          },
        });
      }
      if (route.request().method() === "DELETE") {
        expect(url.searchParams.get("owner_id")).toBe(`eq.${owner}`);
        const leadId = url.searchParams.get("id")?.slice(3);
        leads = leads.filter((lead) => lead.id !== leadId);
        return route.fulfill({ json: { id: leadId } });
      }
      const offset = Number(url.searchParams.get("offset") || "0");
      const end =
        offset + Number(url.searchParams.get("limit") || leads.length);
      return route.fulfill({ json: leads.slice(offset, end) });
    }
    if (url.pathname === "/rest/v1/properties") {
      if (route.request().method() === "POST") {
        property = route.request().postDataJSON();
        return route.fulfill({ json: property });
      }
      return route.fulfill({
        json: deleted ? [] : url.searchParams.has("id") ? property : [property],
      });
    }
    return route.abort();
  });
  return {
    get property() {
      return property;
    },
    get profile() {
      return profile;
    },
    get leads() {
      return leads;
    },
    get uploads() {
      return uploads;
    },
    removedPhotos,
    token,
  };
}
