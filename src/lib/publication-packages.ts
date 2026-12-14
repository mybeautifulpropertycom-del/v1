// Shared labels; the server and database independently enforce the tariff.
export const publicationPackages = {
  photos: {
    id: "photos",
    name: "Prezentare cu fotografii",
    amount: 0,
    price: 0,
    includesVideo: false,
    description:
      "Prezentarea proprietății, cu fotografii, detalii, hartă și calculator de credit.",
  },
  video: {
    id: "video",
    name: "Prezentare cu fotografii și videoclip",
    amount: 24900,
    price: 249,
    includesVideo: true,
    description:
      "Prezentarea proprietății și un videoclip creat din fotografiile tale. Se consumă credite API.",
  },
} as const;

export type PublicationPackage = keyof typeof publicationPackages;

export function isPublicationPackage(
  value: unknown,
): value is PublicationPackage {
  return value === "photos" || value === "video";
}

export function orderPackage(order: {
  includes_video?: boolean;
}): PublicationPackage {
  // Orders created before this feature all included the film.
  return order.includes_video === false ? "photos" : "video";
}
