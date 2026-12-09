import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  confirmationRedirect,
  legacySignupRedirect,
} from "./account-confirmation";
import { optimizeImage } from "./photo-upload";
import { whiteLabelRequest, type AgencyAccess } from "./white-label";

export const agencySignupPath = "/agentie-imobiliara";
const registrationKey = "white_label_signup";

export function hasSavedAgencyRegistration(user: User) {
  return typeof user.user_metadata?.[registrationKey]?.name === "string";
}

export class AgencyRegistrationError extends Error {}

export async function registerAgency(
  supabase: SupabaseClient,
  input: {
    name: string;
    agency: string;
    email: string;
    password: string;
    logo: File | null;
  },
  origin: string,
  onSignup: (accountId: string) => void,
): Promise<"registered" | "confirm-email"> {
  const name = input.name.trim();
  const agency = input.agency.trim();
  const email = input.email.trim().toLowerCase();
  if (name.length < 2 || name.length > 100)
    throw new AgencyRegistrationError("Adaugă numele și prenumele.");
  if (agency.length < 2 || agency.length > 120)
    throw new AgencyRegistrationError(
      "Adaugă numele agenției, între 2 și 120 de caractere.",
    );

  try {
    await whiteLabelRequest(
      "white_label_signup_ready",
      undefined,
      AbortSignal.timeout(6000),
    );
  } catch {
    throw new AgencyRegistrationError(
      "Înscrierea agențiilor nu este disponibilă momentan. Încearcă din nou mai târziu.",
    );
  }

  const previous = await supabase.auth.getSession();
  if (previous.error) throw previous.error;
  let account = previous.data.session?.user;
  const accountEmail = account?.is_anonymous
    ? account.new_email
    : account?.email;
  if (accountEmail && accountEmail.toLowerCase() !== email)
    throw new AgencyRegistrationError(
      "În acest browser este conectat un alt cont. Folosește adresa lui sau deconectează-te pentru a crea un cont nou.",
    );

  // Retry completion without asking for another message or uploading the same file.
  if (account && hasSavedAgencyRegistration(account) && accountEmail) {
    await finishAgencyRegistration();
    return "registered";
  }

  let logo: Blob | null = null;
  if (input.logo) {
    try {
      logo = await optimizeImage(input.logo, 512);
    } catch (error) {
      throw new AgencyRegistrationError(
        error instanceof Error && error.name !== "InvalidStateError"
          ? error.message
          : "Sigla nu a putut fi citită. Alege o altă imagine.",
      );
    }
  }

  if (!account) {
    const anonymous = await supabase.auth.signInAnonymously({
      options: { data: { name } },
    });
    if (anonymous.error?.code === "anonymous_provider_disabled") {
      if (logo)
        throw new AgencyRegistrationError(
          "Momentan poți crea contul fără siglă și o poți încărca apoi din panoul agenției.",
        );
      const signup = await supabase.auth.signUp({
        email,
        password: input.password,
        options: {
          data: { name, [registrationKey]: { name: agency, logo_path: null } },
          emailRedirectTo: legacySignupRedirect(origin),
        },
      });
      if (signup.error) throw signup.error;
      if (
        signup.data.user &&
        (signup.data.session || signup.data.user.identities?.length)
      )
        onSignup(signup.data.user.id);
      if (!signup.data.session) return "confirm-email";
      await finishAgencyRegistration();
      return "registered";
    }
    if (anonymous.error) throw anonymous.error;
    if (!anonymous.data.user || !anonymous.data.session) throw new Error();
    account = anonymous.data.user;
  } else if (!account.is_anonymous) {
    const signedIn = await supabase.auth.signInWithPassword({
      email,
      password: input.password,
    });
    if (signedIn.error) throw signedIn.error;
    if (!signedIn.data.user || signedIn.data.user.id !== account.id)
      throw new AgencyRegistrationError(
        "Autentifică-te din nou pentru a configura agenția.",
      );
    const access = await whiteLabelRequest<AgencyAccess>(
      "white_label_access",
      undefined,
      AbortSignal.timeout(6000),
    );
    if (access?.agency?.role === "manager") return "registered";
    if (access?.agency?.role === "agent")
      throw new AgencyRegistrationError(
        "Acest cont face deja parte dintr-o agenție.",
      );
  }

  let path: string | null = null;
  if (logo) {
    path = `${account.id}/${crypto.randomUUID()}.webp`;
    const upload = await supabase.storage
      .from("agent-avatars")
      .upload(path, logo, { contentType: "image/webp", upsert: false });
    if (upload.error)
      throw new AgencyRegistrationError(
        "Sigla nu a putut fi încărcată. Încearcă din nou.",
      );
  }

  const data = { name, [registrationKey]: { name: agency, logo_path: path } };
  const newRegistration = account.is_anonymous && !account.new_email;
  const updated = newRegistration
    ? await supabase.auth.updateUser(
        { email, password: input.password, data },
        { emailRedirectTo: confirmationRedirect(origin) },
      )
    : await supabase.auth.updateUser({ data });
  if (updated.error) throw updated.error;
  if (newRegistration) onSignup(account.id);
  await finishAgencyRegistration();
  return "registered";
}

export async function finishAgencyRegistration() {
  try {
    await whiteLabelRequest(
      "white_label_register",
      undefined,
      AbortSignal.timeout(8000),
    );
  } catch (error) {
    throw new AgencyRegistrationError(
      error instanceof Error
        ? error.message
        : "Agenția nu a putut fi salvată. Încearcă din nou.",
    );
  }
}
