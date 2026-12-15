export const videoPackageSection = "pachet-publicare";

export function propertyVideoUpgradePath(editorPath: string) {
  return `${editorPath}?package=video#${videoPackageSection}`;
}

export function canOfferPropertyVideo(input: {
  status: string;
  videoIncluded?: boolean;
  film?: { src: string } | null;
  videoStatus?: string | null;
  pendingVideoUpgrade?: boolean;
  upgradeAvailable?: boolean;
}) {
  return (
    input.status === "published" &&
    (input.videoIncluded === false || input.pendingVideoUpgrade === true) &&
    input.upgradeAvailable !== false &&
    !input.film?.src &&
    !input.videoStatus
  );
}
