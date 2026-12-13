"use client";

import {
  ChevronLeft,
  ChevronRight,
  Expand,
  Image as ImageIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { PropertyImage } from "./property-image";
import { usePhotoSwipe } from "./use-photo-swipe";

export function PropertyDetailsGallery({
  images,
  title,
  onOpen,
  id,
  className,
  imageSizes = "(max-width: 767px) 88vw, 46vw",
  showCounterIcon = false,
}: {
  images: string[];
  title: string;
  onOpen: (index: number) => void;
  id?: string;
  className: string;
  imageSizes?: string;
  showCounterIcon?: boolean;
}) {
  const photographs = images
    .map((src, index) => ({ src, index }))
    .filter(({ src }) => src);
  const [selected, setSelected] = useState(0);
  const thumbnails = useRef<HTMLDivElement>(null);
  const count = photographs.length;
  const index = Math.min(selected, count - 1);
  const photograph = photographs[index];

  const select = (next: number) => {
    setSelected(next);
    const rail = thumbnails.current;
    const thumbnail = rail?.children.item(next);
    if (!rail || !(thumbnail instanceof HTMLElement)) return;
    rail.scrollLeft = Math.min(
      thumbnail.offsetLeft,
      Math.max(
        rail.scrollLeft,
        thumbnail.offsetLeft + thumbnail.offsetWidth - rail.clientWidth,
      ),
    );
  };
  const navigate = (direction: 1 | -1) =>
    select((index + direction + count) % count);
  const swipe = usePhotoSwipe(count, navigate);

  if (!photograph)
    return (
      <div className={`property-details-gallery ${className}`} id={id}>
        <div className="property-details-gallery-empty">
          Fotografiile proprietății vor apărea aici.
        </div>
      </div>
    );

  return (
    <div
      className={`property-details-gallery ${className}`}
      id={id}
      role="group"
      aria-label="Fotografiile proprietății"
    >
      <div className="property-details-stage">
        <button
          type="button"
          className="property-details-image"
          aria-label="Deschide galeria foto a proprietății"
          aria-haspopup="dialog"
          onClick={() => onOpen(photograph.index)}
          {...swipe}
        >
          <PropertyImage
            src={photograph.src}
            alt={`${title} — fotografia ${photograph.index + 1}`}
            sizes={imageSizes}
            loading="lazy"
          />
          <span className="property-details-photo-control property-details-expand">
            <Expand size={17} aria-hidden="true" />
          </span>
        </button>
        {count > 1 && (
          <>
            <button
              type="button"
              className="property-details-photo-control property-details-previous"
              aria-label="Fotografia anterioară"
              onClick={() => navigate(-1)}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="property-details-photo-control property-details-next"
              aria-label="Fotografia următoare"
              onClick={() => navigate(1)}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </>
        )}
        <span
          className="property-details-photo-count"
          aria-live="polite"
          aria-atomic="true"
        >
          {showCounterIcon && <ImageIcon size={16} aria-hidden="true" />}
          {index + 1} / {count}
        </span>
      </div>
      {count > 1 && (
        <div
          ref={thumbnails}
          className="property-details-thumbnails"
          role="group"
          aria-label="Miniaturi"
        >
          {photographs.map((photo, photoIndex) => (
            <button
              key={photo.index}
              type="button"
              aria-current={photoIndex === index ? "true" : undefined}
              aria-label={`Afișează fotografia ${photo.index + 1}`}
              onClick={() => select(photoIndex)}
            >
              <PropertyImage
                src={photo.src}
                alt=""
                sizes="(max-width: 767px) 23vw, 10vw"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
