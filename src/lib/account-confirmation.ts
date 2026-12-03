export const confirmationPath = "/confirma-email";

export function confirmationRedirect(origin: string) {
  return `${origin}${confirmationPath}`;
}

// Keep the existing Auth allow-list usable during the configuration rollout.
export function legacySignupRedirect(origin: string) {
  return `${origin}/dashboard/profile`;
}

export function confirmationCredentials(url: URL) {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const tokenHash =
    fragment.get("token_hash") ?? url.searchParams.get("token_hash");
  const type = fragment.get("type") ?? url.searchParams.get("type");
  if (
    !tokenHash ||
    !/^(?:pkce_)?[a-f0-9]{56,64}$/i.test(tokenHash) ||
    (type !== "signup" && type !== "email_change")
  )
    return null;
  return { token_hash: tokenHash, type } as const;
}
