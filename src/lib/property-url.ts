export const legacyPropertySlug = /^[a-z0-9-]{1,110}$/;
const descriptivePropertyPrefix =
  /^(apartament|casa|vila|garsoniera|penthouse|teren)-de-(vanzare|inchiriat)(-[1-9][0-9]{0,2}-(camera|camere))?$/;

export function isDescriptivePropertyKey(key: string) {
  const [prefix, address, extra] = key.split("/");
  return (
    extra === undefined &&
    descriptivePropertyPrefix.test(prefix) &&
    legacyPropertySlug.test(address ?? "")
  );
}

export function isPropertyUrlKey(key: string) {
  return legacyPropertySlug.test(key) || isDescriptivePropertyKey(key);
}
