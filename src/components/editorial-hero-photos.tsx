"use client";

import { PropertyImage } from "./property-image";
import { useHeroSlideshow } from "./use-hero-slideshow";

const photoLimit = 4;
const firstPhotos = (photos: string[]) => photos.slice(0, photoLimit);

function shuffledPhotos(photos: string[]) {
  if (photos.length < 3) return firstPhotos(photos);
  const [cover, ...others] = photos;

  // Use at least one photo from further down the gallery when possible.
  const firstLaterPhoto = photoLimit - 1;
  const selected =
    others.length > firstLaterPhoto
      ? others.splice(
          firstLaterPhoto +
            Math.floor(Math.random() * (others.length - firstLaterPhoto)),
          1,
        )
      : [];
  while (others.length && selected.length < photoLimit - 1) {
    const [photo] = others.splice(Math.floor(Math.random() * others.length), 1);
    selected.splice(
      Math.floor(Math.random() * (selected.length + 1)),
      0,
      photo,
    );
  }
  if (selected.every((photo, index) => photo === photos[index + 1]))
    selected.reverse();
  return [cover, ...selected];
}

export function EditorialHeroPhotos({
  photos,
  title,
  shuffle,
}: {
  photos: string[];
  title: string;
  shuffle: boolean;
}) {
  const { background, selected, requested, current } = useHeroSlideshow(
    photos,
    shuffle ? shuffledPhotos : firstPhotos,
  );

  return (
    <div className="estate-hero-background" ref={background}>
      {selected.length ? (
        selected.map((src, index) =>
          requested.includes(index) ? (
            <PropertyImage
              key={src}
              src={src}
              alt={index === 0 ? `${title} — vedere principală` : ""}
              fetchPriority={index === 0 ? "high" : "low"}
              loading="eager"
              sizes="100vw"
              data-hero-photo-index={index}
              data-current-hero-photo={index === current ? "" : undefined}
            />
          ) : null,
        )
      ) : (
        <div className="estate-photo-empty">
          Fotografia de copertă va apărea aici.
        </div>
      )}
    </div>
  );
}
