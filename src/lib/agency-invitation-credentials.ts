import { createHmac, timingSafeEqual } from "node:crypto";

export function agencyInvitationProof(id: string) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Invitațiile prin e-mail nu sunt configurate.");
  return createHmac("sha256", key)
    .update(`white-label-invitation:v1:${id}`)
    .digest("base64url");
}

export function validAgencyInvitationProof(id: string, proof: unknown) {
  return (
    typeof proof === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(proof) &&
    timingSafeEqual(Buffer.from(proof), Buffer.from(agencyInvitationProof(id)))
  );
}
