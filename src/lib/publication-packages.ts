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
    name: "Videoclip de prezentare",
    amount: 17500,
    price: 175,
    includesVideo: true,
    description:
      "Un videoclip de prezentare generat din fotografiile adăugate proprietății.",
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
