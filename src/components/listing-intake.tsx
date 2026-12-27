"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Globe2, LoaderCircle } from "lucide-react";
import { profileErrors, type Profile, type Property } from "@/lib/model";
import { profileBioRoles, type ProfileBioRole } from "@/lib/profile-bio";
import { getSupabase } from "@/lib/supabase";
import {
  accountEmail,
  readIntakeListing,
  readListingProfile,
  registerListingAccount,
  saveListingDraft,
  saveListingProfile,
  type IntakePhoto,
} from "@/lib/listing-intake";
import { optimizeImage } from "@/lib/photo-upload";
import { propertyWorkspacePaths } from "@/lib/property-workspace-paths";
import { IntakePropertyEditor } from "./property-editor";
import {
  publishFreePresentation,
  rememberPublicationAttempt,
  reportPublicationConversion,
} from "./property-publication";

export function ListingIntake() {
  const photos = useRef(new Map<string, IntakePhoto>());
  const [publishing, setPublishing] = useState(false);
  useEffect(() => {
    const previews = photos.current;
    return () => {
      for (const url of previews.keys()) URL.revokeObjectURL(url);
      previews.clear();
    };
  }, []);

  return (
    <IntakePropertyEditor
      intake={{
        locked: publishing,
        uploadImage: async (file) => {
          const blob = await optimizeImage(file);
          const url = URL.createObjectURL(blob);
          photos.current.set(url, { blob, id: crypto.randomUUID() });
          return url;
        },
        account: (property, requirement) => (
          <ListingIntakeAccount
            property={property}
            photos={photos.current}
            requirement={requirement}
            onPublishingChange={setPublishing}
          />
        ),
      }}
    />
  );
}

function ListingIntakeAccount({
  property,
  photos,
  requirement,
  onPublishingChange,
}: {
  property: Property;
  photos: Map<string, IntakePhoto>;
  requirement: string;
  onPublishingChange: (publishing: boolean) => void;
}) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [signedInEmail, setSignedInEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const phoneErrorId = useId();
  const phoneRequired = phoneTouched && !phone.trim();
  const [role, setRole] = useState<ProfileBioRole | "">("");
  const [password, setPassword] = useState("");
  const [avatarName, setAvatarName] = useState("");
  const avatar = useRef<IntakePhoto>(undefined);
  const [preparingAvatar, setPreparingAvatar] = useState(false);
  const [login, setLogin] = useState(false);
  const [checking, setChecking] = useState(true);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [showRequirement, setShowRequirement] = useState(false);
  const [notice, setNotice] = useState("");
  const submitting = useRef(false);

  function fillProfile(value: Profile, address: string) {
    setProfile(value);
    setEmail(address);
    setSignedInEmail(address);
    setName(value.name);
    setPhone(value.phone);
    setRole(value.profile_role ?? "");
    setPassword("");
  }

  useEffect(() => {
    const supabase = getSupabase();
    let active = true;
    async function load() {
      if (!supabase) return;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;
      const address = accountEmail(session.user);
      if (!address) return;
      const value = await readListingProfile(supabase, session.user);
      if (active) fillProfile(value, address);
    }
    void load()
      .catch(() => {
        if (active)
          setError(
            "Contul nu a putut fi încărcat. Verifică dacă ești autentificat.",
          );
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function chooseAvatar(file?: File) {
    if (!file) return;
    setError("");
    setPreparingAvatar(true);
    try {
      avatar.current = {
        blob: await optimizeImage(file, 512),
        id: crypto.randomUUID(),
      };
      setAvatarName(file.name);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Fotografia de profil nu a putut fi citită.",
      );
    } finally {
      setPreparingAvatar(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || preparingAvatar || checking) return;
    setError("");
    setNotice("");
    if (!login && requirement) {
      setShowRequirement(true);
      return;
    }
    setShowRequirement(false);
    const supabase = getSupabase();
    if (!supabase) {
      setError("Publicarea este momentan indisponibilă.");
      return;
    }
    const address = email.trim().toLowerCase();
    const contact = { name: name.trim(), phone: phone.trim(), email: address };
    const contactIssues = profileErrors({
      ...contact,
      id: "",
      bio: "",
      agency: "",
    });

    if ((!profile && !login && password.length < 8) || (login && !password)) {
      setError(
        login
          ? "Introdu parola contului."
          : "Vă rugăm adăugați o parolă mai puternică formată din 8 sau mai multe caractere.",
      );
      return;
    }
    if (!login && (contactIssues.length || !role)) {
      setError(
        contactIssues[0] || "Alege dacă ești proprietar sau agent imobiliar.",
      );
      return;
    }

    submitting.current = true;
    if (!login) onPublishingChange(true);
    setProgress(login ? "Te conectăm la cont…" : "Pregătim contul…");
    let navigating = false;
    try {
      if (login) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: address,
          password,
        });
        if (error) throw error;
        fillProfile(
          await readListingProfile(supabase, data.user),
          accountEmail(data.user),
        );
        setLogin(false);
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = profile
        ? session?.user
        : await registerListingAccount(
            supabase,
            contact.name,
            address,
            password,
          );
      if (!user) {
        if (profile)
          throw new Error(
            "Sesiunea a expirat. Autentifică-te din nou pentru a continua.",
          );
        setNotice(
          "Ți-am trimis un e-mail. După ce deschizi linkul, revino în această filă și apasă din nou pe Publică anunțul imobiliar.",
        );
        return;
      }
      if (
        (profile && profile.id !== user.id) ||
        accountEmail(user).toLowerCase() !== address
      )
        throw new Error(
          "Sesiunea s-a schimbat. Autentifică-te din nou în contul indicat.",
        );

      const current = await readIntakeListing(supabase, user.id, property.id);
      if (current?.status === "published") {
        void reportPublicationConversion(property.id);
        router.replace(
          `${propertyWorkspacePaths().preview(current.id)}?from=intake`,
        );
        navigating = true;
        return;
      }

      const currentProfile =
        profile ?? (await readListingProfile(supabase, user));
      const updatedProfile = {
        ...currentProfile,
        ...contact,
        profile_role: currentProfile.profile_role ?? (role || null),
      };
      setProfile(updatedProfile);
      setSignedInEmail(address);
      setPassword("");
      await saveListingProfile(supabase, updatedProfile, avatar.current);
      const draft = await saveListingDraft(
        supabase,
        property,
        current,
        updatedProfile,
        photos,
        setProgress,
      );
      setProgress("Publicăm proprietatea…");
      rememberPublicationAttempt(draft);
      const result = await publishFreePresentation(draft.id);
      if (
        !result.published ||
        !result.publicPath?.startsWith("/") ||
        result.publicPath.startsWith("//")
      )
        throw new Error("Publicarea nu s-a încheiat. Încearcă din nou.");
      void reportPublicationConversion(draft.id);
      router.replace(
        `${propertyWorkspacePaths().preview(draft.id)}?from=intake`,
      );
      navigating = true;
    } catch (reason) {
      const code =
        reason && typeof reason === "object" && "code" in reason
          ? reason.code
          : "";
      if (code === "email_exists" || code === "user_already_exists") {
        setLogin(true);
        setError(
          "Există deja un cont cu această adresă. Autentifică-te pentru a continua.",
        );
      } else if (code === "invalid_credentials") {
        setError("Adresa de e-mail sau parola este incorectă.");
      } else if (
        code === "over_email_send_rate_limit" ||
        code === "over_request_rate_limit"
      ) {
        setError(
          "Au fost trimise prea multe solicitări. Așteaptă câteva minute și încearcă din nou.",
        );
      } else {
        setError(
          reason instanceof Error
            ? reason.message
            : "Publicarea nu a putut fi finalizată. Încearcă din nou.",
        );
      }
    } finally {
      submitting.current = false;
      if (!navigating) {
        onPublishingChange(false);
        setProgress("");
      }
    }
  }

  const feedback = error || (!login && showRequirement ? requirement : "");
  return (
    <form
      className="listing-intake-account form-card"
      aria-labelledby="listing-intake-account-title"
      onSubmit={(event) => void submit(event)}
    >
      <div className="form-section-title">
        <h2 id="listing-intake-account-title">
          {login ? "Intră în cont" : "Datele de contact"}
        </h2>
      </div>
      <p className="form-intro">
        {login
          ? "Conectează-te pentru a publica anunțul din contul tău."
          : "Numele și datele de contact vor apărea în prezentarea proprietății."}
      </p>
      <fieldset className="field-grid" disabled={checking || Boolean(progress)}>
        {!login && (
          <label>
            Nume complet
            <input
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={120}
            />
          </label>
        )}
        <label>
          Adresă de e-mail
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            readOnly={Boolean(profile) && !login}
            required
            maxLength={254}
          />
        </label>
        {!login && (
          <>
            <label>
              Număr de telefon
              <input
                type="tel"
                autoComplete="tel"
                aria-label="Număr de telefon"
                aria-invalid={phoneRequired || undefined}
                aria-describedby={phoneRequired ? phoneErrorId : undefined}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                onBlur={() => setPhoneTouched(true)}
                onInvalid={(event) => {
                  event.preventDefault();
                  setPhoneTouched(true);
                  event.currentTarget.focus();
                }}
                required
                pattern={".*\\S.*"}
                maxLength={30}
              />
              {phoneRequired && (
                <small
                  id={phoneErrorId}
                  className="listing-intake-field-error"
                  role="alert"
                >
                  Acest câmp este obligatoriu
                </small>
              )}
            </label>
            <label>
              Tipul contului
              <select
                value={profile?.profile_role ?? role}
                onChange={(event) =>
                  setRole(event.target.value as ProfileBioRole)
                }
                disabled={Boolean(profile?.profile_role)}
                required
              >
                <option value="">Alege tipul contului</option>
                <option value="owner">{profileBioRoles.owner}</option>
                <option value="agent">{profileBioRoles.agent}</option>
              </select>
            </label>
          </>
        )}
        {(!profile || login) && (
          <label className="full-width">
            Parolă
            <input
              type="password"
              autoComplete={login ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {!login && <small>Cel puțin 8 caractere.</small>}
          </label>
        )}
        {!login && (
          <div className="full-width listing-intake-avatar">
            <label htmlFor="listing-intake-avatar">
              Fotografie de profil (opțional)
            </label>
            <div>
              <label
                className="button secondary"
                htmlFor="listing-intake-avatar"
              >
                Alege fișier
              </label>
              <input
                id="listing-intake-avatar"
                className="listing-intake-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={preparingAvatar}
                onChange={(event) => {
                  void chooseAvatar(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <span>
                {preparingAvatar
                  ? "Pregătim fotografia…"
                  : avatarName || "Niciun fișier ales"}
              </span>
              {avatarName && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    avatar.current = undefined;
                    setAvatarName("");
                  }}
                >
                  Elimină fotografia
                </button>
              )}
            </div>
          </div>
        )}
      </fieldset>
      {feedback && (
        <p className="form-error" role="alert">
          {feedback}
        </p>
      )}
      {notice && (
        <p className="inline-notice" role="status">
          {notice}
        </p>
      )}
      {!checking && !progress && (
        <button
          type="button"
          className="text-button listing-intake-login"
          onClick={() => {
            if (login && signedInEmail) setEmail(signedInEmail);
            setLogin(!login);
            setShowRequirement(false);
            setPassword("");
            setError("");
            setNotice("");
          }}
        >
          {login
            ? profile
              ? "Înapoi la datele de contact"
              : "Creează un cont"
            : profile
              ? "Folosește alt cont"
              : "Am deja un cont"}
        </button>
      )}
      <div className="editor-step-actions">
        <button
          type="submit"
          className="button primary"
          disabled={checking || Boolean(progress) || preparingAvatar}
        >
          {progress ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Globe2 size={16} />
          )}
          {login ? "Autentifică-te" : "Publică anunțul imobiliar"}
        </button>
      </div>
      {(checking || progress) && (
        <p className="listing-intake-progress" role="status">
          {checking ? "Verificăm contul…" : progress}
        </p>
      )}
    </form>
  );
}
