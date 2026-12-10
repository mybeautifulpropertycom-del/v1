"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PropertyImage } from "./property-image";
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
  const rail = useRef<HTMLDivElement>(null);
  const { background, selected, requested, current, showPhoto } =
    useHeroSlideshow(photos, inDisplayOrder, focused);

  useEffect(() => {
    const strip = rail.current;
    const active = strip?.querySelector('[aria-pressed="true"]');
    if (!strip || !active) return;
    const stripBounds = strip.getBoundingClientRect();
    const photoBounds = active.getBoundingClientRect();
    const overflow =
      photoBounds.left < stripBounds.left
        ? photoBounds.left - stripBounds.left
        : Math.max(0, photoBounds.right - stripBounds.right);
    if (overflow) strip.scrollBy({ left: overflow, behavior: "auto" });
  }, [current]);

  return (
    <>
      <div className="heritage-cover" ref={background}>
        {selected.map((src, index) =>
          requested.includes(index) ? (
            <PropertyImage
              key={src}
              src={src}
              alt={index === 0 ? `${title} — vedere principală` : ""}
              sizes="(max-width: 767px) 100vw, 80vw"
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
            ref={rail}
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
                aria-label={`Afișează fotografia ${index + 1}`}
                aria-pressed={index === current}
                onClick={() => showPhoto(index)}
              >
                <PropertyImage
                  src={src}
                  alt=""
                  sizes="(max-width: 767px) min(30vw, 154px), 18vw"
                  loading="lazy"
                  fetchPriority="low"
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
