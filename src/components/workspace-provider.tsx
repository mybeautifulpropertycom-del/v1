"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { BrandSymbol } from "./brand-symbol";
import { useParams, useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { Check, LoaderCircle, X } from "lucide-react";
import type { Profile, Property, Workspace } from "@/lib/model";
import {
  MAX_PROFILE_BIO_LENGTH,
  hasLandArea,
  hasUnitFloor,
  propertyErrors,
  publicationErrors,
  slugify,
} from "@/lib/model";
import { readDemo, writeDemo } from "@/lib/demo-storage";
import { uploadPropertyPhoto } from "@/lib/photo-upload";
import { saveAgencyProperty } from "@/lib/agency-agent-workspace";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";
import { useUnreadInquiries } from "./use-unread-inquiries";
import { useAgentOnboarding } from "./use-agent-onboarding";
import type { GuideStatus } from "@/lib/agent-onboarding";
import { adminRequest } from "@/lib/admin-client";
import { AgencyWorkspaceProvider } from "./agency-workspace-provider";
import {
  confirmedAgencyInvitation,
  savedAgencyInvitationId,
} from "@/lib/white-label";
import Link from "next/link";

type WorkspaceContext = Workspace & {
  demo: boolean;
  pendingRegistration: boolean;
  isAdmin: boolean;
  managedOwnerId?: string;
  unreadCount: number;
  guideStatus: GuideStatus | null;
  guideCreationSeen: boolean;
  markGuideCreationSeen: () => Promise<void>;
  guidePromotionSeen: boolean;
  markGuidePromotionSeen: () => Promise<void>;
  closeGuide: (status: "dismissed" | "completed") => Promise<void>;
  refreshUnread: () => Promise<void>;
  saveProfile: (profile: Profile) => Promise<void>;
  saveProperty: (
    property: Property,
    publish?: boolean,
    agencyEdit?: { profile: Profile; existing: Property },
  ) => Promise<Property>;
  uploadImage: (
    file: File,
    propertyId: string,
    onProgress?: (fraction: number) => void,
    targetOwnerId?: string,
  ) => Promise<string>;
  uploadAvatar: (file: File) => Promise<string>;
  deleteProperty: (property: Property) => Promise<void>;
  refreshProperty: (id: string) => Promise<Property | null>;
  notify: (message: string) => void;
  signOut: () => Promise<void>;
};
const Context = createContext<WorkspaceContext | null>(null);
export function useWorkspace(): WorkspaceContext {
  const context = useContext(Context);
  if (!context) throw new Error("WorkspaceProvider is required");
  return context;
}

async function optimizeImage(file: File, maxSide = 2000): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Alege o imagine JPG, PNG sau WebP.");
  if (file.size > 10 * 1024 * 1024)
    throw new Error("Fiecare imagine poate avea maximum 10 MB.");
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Browserul nu a putut procesa imaginea.");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const quality = 86;
  const nativeWebp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality / 100),
  );
  if (nativeWebp?.type === "image/webp") return nativeWebp;

  // Browsers without native WebP encoding can return PNG for the same request.
  try {
    const { default: encodeWebp } = await import("@jsquash/webp/encode.js");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const encoded = await encodeWebp(pixels, { quality });
    return new Blob([encoded], { type: "image/webp" });
  } catch {
    throw new Error(
      "Browserul nu a putut optimiza fotografia. Încearcă din nou sau folosește un alt browser.",
    );
  }
}

export function WorkspaceProvider({
  children,
  managedOwnerId,
}: {
  children: React.ReactNode;
  managedOwnerId?: string;
}) {
  const router = useRouter();
  const { ownerId: routeOwnerId } = useParams<{ ownerId?: string }>();
  const [state, setState] = useState<Workspace | null>(null);
  const stateRef = useRef<Workspace | null>(null);
  const ownProfileId =
    routeOwnerId || managedOwnerId ? undefined : state?.profile.id;
  const { unreadCount, refreshUnread } = useUnreadInquiries(
    managedOwnerId ? state?.profile.id : ownProfileId,
    Boolean(managedOwnerId),
  );
  const [error, setError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [accountUser, setAccountUser] = useState<User | null>(null);
  const pendingRegistration = accountUser?.is_anonymous === true;
  const pendingEmail = pendingRegistration ? accountUser.new_email : undefined;
  const invitationId = pendingEmail
    ? savedAgencyInvitationId(accountUser)
    : confirmedAgencyInvitation(accountUser);
  const {
    guideStatus,
    guideCreationSeen,
    markGuideCreationSeen,
    guidePromotionSeen,
    markGuidePromotionSeen,
    closeGuide,
  } = useAgentOnboarding(ownProfileId, isAdmin);
  const [toast, setToast] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useCallback((message: string) => {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(""), 4500);
  }, []);
  const commit = useCallback((value: Workspace) => {
    stateRef.current = value;
    setState(value);
  }, []);
  const syncAgencyProfileRole = useCallback(() => {
    const workspace = stateRef.current;
    if (workspace && workspace.profile.profile_role !== "agent")
      commit({
        ...workspace,
        profile: { ...workspace.profile, profile_role: "agent" },
      });
  }, [commit]);

  useEffect(() => {
    let active = true;
    const supabase = getSupabase();
    async function load() {
      try {
        if (managedOwnerId) {
          const workspace: Workspace = await adminRequest(
            `managed-workspace?${new URLSearchParams({ owner: managedOwnerId })}`,
          );
          if (active) {
            setIsAdmin(true);
            commit(workspace);
          }
          return;
        }
        if (!supabase) {
          const data = await readDemo();
          if (active) commit(data);
          return;
        }
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError || !user) {
          router.replace("/autentificare");
          return;
        }
        if (user.is_anonymous && !user.new_email) {
          router.replace("/inregistrare");
          return;
        }
        const [profileResult, propertyResult, adminResult] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", user.id).single(),
          supabase
            .from("properties")
            .select("*")
            .eq("owner_id", user.id)
            .order("created_at", { ascending: false }),
          supabase.rpc("is_platform_admin"),
        ]);
        if (profileResult.error || propertyResult.error)
          throw new Error(
            "Nu am putut încărca spațiul de lucru. Verifică conexiunea și configurarea Supabase.",
          );
        if (active) {
          setAccountUser(user);
          setIsAdmin(!adminResult.error && adminResult.data === true);
          commit({
            profile: profileResult.data as Profile,
            properties: propertyResult.data as Property[],
          });
        }
      } catch (e) {
        if (active)
          setError(
            e instanceof Error ? e.message : "Conexiunea nu este disponibilă.",
          );
      }
    }
    void load();
    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") router.replace("/autentificare");
      if (
        !managedOwnerId &&
        session &&
        session.user.id === stateRef.current?.profile.id
      ) {
        setAccountUser(session.user);
      }
    });
    return () => {
      active = false;
      subscription?.data.subscription.unsubscribe();
      clearTimeout(timer.current);
    };
  }, [commit, managedOwnerId, router]);

  useEffect(() => {
    if (!pendingRegistration) return;
    let active = true;
    function check() {
      if (document.visibilityState !== "visible") return;
      void getSupabase()
        ?.auth.getUser()
        .then(({ data: { user } }) => {
          if (
            active &&
            user &&
            user.id === stateRef.current?.profile.id &&
            !user.is_anonymous
          ) {
            setAccountUser(user);
          }
        })
        .catch(() => {});
    }
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [pendingRegistration]);

  const refreshProperty = useCallback(
    async (id: string) => {
      const supabase = getSupabase();
      if (!supabase)
        return stateRef.current?.properties.find((p) => p.id === id) ?? null;
      let property: Property;
      if (managedOwnerId) {
        const result = await adminRequest(
          `managed-workspace?${new URLSearchParams({ owner: managedOwnerId, property: id })}`,
        );
        property = result.property;
      } else {
        const { data, error } = await supabase
          .from("properties")
          .select("*")
          .eq("id", id)
          .eq("owner_id", stateRef.current!.profile.id)
          .single();
        if (error)
          throw new Error(
            "Proprietatea nu a putut fi actualizată. Reîncarcă pagina.",
          );
        property = data as Property;
      }
      const previous = stateRef.current!.properties.find((p) => p.id === id);
      commit({
        ...stateRef.current!,
        properties: stateRef.current!.properties.map((p) =>
          p.id === id ? property : p,
        ),
      });
      if (property.status === "published" && previous?.status !== "published")
        void refreshUnread();
      return property;
    },
    [commit, managedOwnerId, refreshUnread],
  );
  async function saveProfile(profile: Profile) {
    const current = stateRef.current!;
    if (
      profile.bio !== current.profile.bio &&
      profile.bio.length > MAX_PROFILE_BIO_LENGTH
    )
      throw new Error(
        `Scurtează prezentarea la maximum ${MAX_PROFILE_BIO_LENGTH} de caractere înainte de salvare.`,
      );
    if (profile.profile_role === "owner") profile = { ...profile, agency: "" };
    const supabase = getSupabase();
    if (managedOwnerId) {
      const { profile: saved } = await adminRequest("managed-profile", {
        owner: managedOwnerId,
        profile,
        expected: current.profile,
      });
      profile = saved;
    } else if (supabase) {
      const { error, data } = await supabase
        .from("profiles")
        .update({
          name: profile.name,
          email: profile.email,
          phone: profile.phone,
          agency: profile.agency,
          bio: profile.bio,
          ...(profile.profile_role
            ? { profile_role: profile.profile_role }
            : {}),
          ...(profile.avatar_url !== undefined
            ? { avatar_url: profile.avatar_url }
            : {}),
        })
        .eq("id", current.profile.id)
        .select("*")
        .single();
      if (error)
        throw new Error(
          "Profilul nu a fost salvat. Verifică conexiunea și încearcă din nou.",
        );
      profile = { ...profile, profile_completed_at: data.profile_completed_at };
    }
    const next = { ...stateRef.current!, profile };
    if (!supabase) await writeDemo(next);
    commit(next);
  }

  async function saveProperty(
    property: Property,
    publish = false,
    agencyEdit?: { profile: Profile; existing: Property },
  ) {
    if (managedOwnerId && publish)
      throw new Error("Folosește opțiunea de publicare din previzualizare.");
    const current = stateRef.current!;
    const ownerProfile = agencyEdit?.profile ?? current.profile;
    const nextProperty = {
      ...property,
      ...(property.city === undefined
        ? {}
        : { city: property.city?.trim() || null }),
      owner_id: ownerProfile.id,
      updated_at: new Date().toISOString(),
    };
    if (!hasLandArea(nextProperty.type) && nextProperty.land_area != null)
      nextProperty.land_area = null;
    if (!hasUnitFloor(nextProperty.type)) {
      if (nextProperty.floor != null) nextProperty.floor = null;
      if (nextProperty.total_floors != null) nextProperty.total_floors = null;
    }
    const existing =
      agencyEdit?.existing ??
      current.properties.find((p) => p.id === property.id);
    const fieldErrors = propertyErrors(nextProperty, existing);
    if (fieldErrors.length) throw new Error(fieldErrors.join(" "));
    if (publish || nextProperty.status === "published") {
      const errors = publicationErrors(nextProperty, ownerProfile);
      if (errors.length) throw new Error(errors.join(" "));
      nextProperty.status = "published";
    }
    if (agencyEdit)
      return saveAgencyProperty(
        ownerProfile.id,
        nextProperty,
        property.updated_at,
      );
    if (!existing)
      nextProperty.slug = `${slugify(property.title)}-${property.id}`;
    const supabase = getSupabase();
    if (managedOwnerId) {
      const { property: saved } = await adminRequest("managed-workspace", {
        owner: managedOwnerId,
        property: nextProperty,
        expectedUpdatedAt: existing?.updated_at ?? null,
      });
      Object.assign(nextProperty, saved);
    } else if (supabase) {
      const { data, error } = await supabase
        .from("properties")
        .upsert(nextProperty)
        .select("*")
        .single();
      if (error)
        throw new Error(
          error.code === "P0402"
            ? "Alege o variantă de publicare în editorul prezentării."
            : "Proprietatea nu a fost salvată. Verifică detaliile și conexiunea, apoi încearcă din nou.",
        );
      Object.assign(nextProperty, data);
    }
    const next = {
      ...stateRef.current!,
      properties: existing
        ? stateRef.current!.properties.map((p) =>
            p.id === nextProperty.id ? nextProperty : p,
          )
        : [nextProperty, ...stateRef.current!.properties],
    };
    if (!supabase) await writeDemo(next);
    commit(next);
    if (
      supabase &&
      nextProperty.status === "published" &&
      existing?.status !== "published"
    )
      void refreshUnread();
    return nextProperty;
  }

  async function uploadImage(
    file: File,
    propertyId: string,
    onProgress?: (fraction: number) => void,
    targetOwnerId?: string,
  ) {
    const blob = await optimizeImage(file);
    const supabase = getSupabase();
    if (!supabase)
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          onProgress?.(1);
          resolve(reader.result as string);
        };
        reader.onerror = () => reject(new Error("Nu am putut citi imaginea."));
        reader.readAsDataURL(blob);
      });
    const path = `${targetOwnerId ?? stateRef.current!.profile.id}/${propertyId}/${crypto.randomUUID()}.webp`;
    await uploadPropertyPhoto(supabase, path, blob, onProgress);
    return supabase.storage.from("property-images").getPublicUrl(path).data
      .publicUrl;
  }

  async function uploadAvatar(file: File) {
    const blob = await optimizeImage(file, 512);
    const supabase = getSupabase();
    if (!supabase)
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new Error("Fotografia nu a putut fi citită."));
        reader.readAsDataURL(blob);
      });
    const path = `${stateRef.current!.profile.id}/${crypto.randomUUID()}.webp`;
    const { error } = await supabase.storage
      .from("agent-avatars")
      .upload(path, blob, { contentType: "image/webp", upsert: false });
    if (error)
      throw new Error(
        "Fotografia de profil nu a putut fi încărcată. Verifică configurarea stocării și încearcă din nou.",
      );
    return supabase.storage.from("agent-avatars").getPublicUrl(path).data
      .publicUrl;
  }

  async function deleteProperty(property: Property) {
    const owner = stateRef.current!.profile.id;
    if (property.owner_id !== owner)
      throw new Error("Proprietatea nu se află în contul tău.");
    const supabase = getSupabase();
    if (managedOwnerId) {
      await adminRequest("delete", {
        kind: "property",
        id: property.id,
        ownerId: managedOwnerId,
      });
    } else if (supabase) {
      const { data, error } = await supabase.rpc("delete_owned_property", {
        property_id: property.id,
      });
      if (error || data !== true)
        throw new Error(
          "Proprietatea nu a putut fi ștearsă. Verifică actualizarea bazei de date și conexiunea, apoi încearcă din nou.",
        );
    }
    const next = {
      ...stateRef.current!,
      properties: stateRef.current!.properties.filter(
        (p) => p.id !== property.id,
      ),
    };
    if (!supabase) await writeDemo(next);
    commit(next);
    notify(
      "Proprietatea a fost ștearsă. Pagina publică nu mai este disponibilă. Mesajele rămân în inbox.",
    );
    if (supabase && !managedOwnerId) {
      // Remove only saved images in this owner's exact property folder.
      const prefix = `/storage/v1/object/public/property-images/${owner}/${property.id}/`;
      const paths = property.images.flatMap((image) => {
        try {
          const url = new URL(image);
          return url.origin ===
            new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin &&
            url.pathname.startsWith(prefix) &&
            /^[a-zA-Z0-9_-]+\.(webp|png|jpe?g)$/i.test(
              url.pathname.slice(prefix.length),
            )
            ? [
                url.pathname.slice(
                  "/storage/v1/object/public/property-images/".length,
                ),
              ]
            : [];
        } catch {
          return [];
        }
      });
      if (paths.length) {
        try {
          const { error } = await supabase.storage
            .from("property-images")
            .remove(paths);
          if (error)
            notify(
              "Proprietatea a fost ștearsă. Unele fotografii nu au putut fi eliminate din stocare.",
            );
        } catch {
          notify(
            "Proprietatea a fost ștearsă. Unele fotografii nu au putut fi eliminate din stocare.",
          );
        }
      }
    }
  }

  async function signOut() {
    const supabase = getSupabase();
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        notify("Deconectarea a eșuat. Încearcă din nou.");
        return;
      }
    }
    router.push("/autentificare");
  }

  if (error)
    return (
      <div className="state-screen">
        <BrandSymbol />
        <h1>
          {managedOwnerId
            ? "Contul nu poate fi deschis."
            : "Să restabilim conexiunea."}
        </h1>
        <p>{error}</p>
        <button className="button primary" onClick={() => location.reload()}>
          Încearcă din nou
        </button>
        {managedOwnerId && <Link href="/panou">Înapoi la contul meu</Link>}
      </div>
    );
  if (!state)
    return (
      <div className="state-screen">
        <BrandSymbol />
        <LoaderCircle className="spin" />
        <p>Se pregătește spațiul de lucru…</p>
      </div>
    );
  return (
    <Context.Provider
      value={{
        ...state,
        demo: !supabaseConfigured,
        pendingRegistration,
        isAdmin,
        managedOwnerId,
        unreadCount,
        guideStatus,
        guideCreationSeen,
        markGuideCreationSeen,
        guidePromotionSeen,
        markGuidePromotionSeen,
        closeGuide,
        refreshUnread,
        saveProfile,
        saveProperty,
        uploadImage,
        uploadAvatar,
        deleteProperty,
        refreshProperty,
        notify,
        signOut,
      }}
    >
      <AgencyWorkspaceProvider
        key={state.profile.id}
        accountId={
          supabaseConfigured && !managedOwnerId ? state.profile.id : undefined
        }
        pendingRegistration={pendingRegistration}
        pendingEmail={pendingEmail}
        invitationId={invitationId}
        onAgencyAccess={syncAgencyProfileRole}
      >
        {children}
      </AgencyWorkspaceProvider>
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
          <button onClick={() => setToast("")} aria-label="Închide notificarea">
            <X size={16} />
          </button>
        </div>
      )}
    </Context.Provider>
  );
}
