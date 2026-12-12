"use client";

import { useMemo, useState, type ReactNode } from "react";
import { PropertyImage } from "./property-image";
import { PropertyPhotoDialog } from "./property-photo-dialog";
import { useHeroSlideshow } from "./use-hero-slideshow";

const demoPhotoOrder = [0, 2, 1, 5, 6];
const inDisplayOrder = (photos: string[]) => photos;

export function HeritageHeroPhotos({
  images,
  title,
  sample,
  children,
}: {
  images: string[];
  title: string;
  sample: boolean;
  children: ReactNode;
}) {
  const photos = useMemo(() => {
    const candidates = sample
      ? demoPhotoOrder.map((index) => images[index])
      : images;
    return [...new Set(candidates.filter(Boolean))].slice(0, 5);
  }, [images, sample]);
  const [focused, setFocused] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const { background, selected, requested, current } = useHeroSlideshow(
    photos,
    inDisplayOrder,
    focused || lightbox !== null,
  );

  return (
    <>
      <div className="heritage-cover" ref={background}>
        {selected.map((src, index) =>
          requested.includes(index) ? (
            <PropertyImage
              key={src}
              src={src}
              alt={index === 0 ? `${title} — vedere principală` : ""}
              sizes="100vw"
              fetchPriority={index === 0 ? "high" : "low"}
              loading="eager"
              data-hero-photo-index={index}
              data-current-hero-photo={index === current ? "" : undefined}
            />
          ) : null,
        )}
      </div>
      {children}
      {photos.length > 1 && (
        <div className="heritage-hero-rail">
          <div
            className="heritage-hero-thumbnails"
            role="group"
            aria-label="Fotografii din prezentare"
            onFocus={() => setFocused(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setFocused(false);
            }}
          >
            {photos.map((src, index) => (
              <button
                key={src}
                type="button"
                aria-label={`Deschide galeria la fotografia ${index + 1}`}
                aria-haspopup="dialog"
                data-current={index === current ? "" : undefined}
                onClick={() => setLightbox(images.indexOf(src))}
              >
                <PropertyImage
                  src={src}
                  alt=""
                  sizes={`(max-width: 767px) ${
                    photos.length === 3 || (photos.length === 5 && index > 1)
                      ? "31vw"
                      : "47vw"
                  }, ${Math.ceil(95 / photos.length)}vw`}
                  loading="lazy"
                  fetchPriority="low"
                />
              </button>
            ))}
          </div>
        </div>
      )}
      {lightbox !== null && images[lightbox] && (
        <PropertyPhotoDialog
          images={images}
          title={title}
          initial={lightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </>
  );
}
