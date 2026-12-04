"use client";

import { ChevronLeft, ChevronRight, Expand } from "lucide-react";
import { useState } from "react";
import { PropertyImage } from "./property-image";
import { usePhotoSwipe } from "./use-photo-swipe";

export function AtelierMobileGallery({
  images,
  captions,
  title,
  initial = 0,
  onOpen,
}: {
  images: string[];
  captions: string[];
  title: string;
  initial?: number;
  onOpen: (index: number) => void;
}) {
  const [selected, setSelected] = useState(initial);
  const count = images.length;
  const index = Math.min(selected, count - 1);
  const navigate = (direction: number) => {
    setSelected(
      (current) => (Math.min(current, count - 1) + direction + count) % count,
    );
  };
  const swipe = usePhotoSwipe(count, navigate);

  return (
    <div
      className="atelier-mobile-gallery"
      role="group"
      aria-label="Fotografiile proprietății"
    >
      <button
        type="button"
        className="atelier-mobile-gallery-stage"
        aria-label={`Mărește fotografia proprietății ${index + 1}`}
        aria-haspopup="dialog"
        onClick={() => onOpen(index)}
        {...swipe}
      >
        <PropertyImage
          src={images[index]}
          alt={captions[index] || `${title} — fotografia ${index + 1}`}
          sizes="100vw"
        />
        <span className="atelier-mobile-gallery-control atelier-mobile-gallery-expand">
          <Expand size={19} aria-hidden="true" />
        </span>
      </button>
      {count > 1 && (
        <div className="atelier-mobile-gallery-arrows">
          <button
            type="button"
            className="atelier-mobile-gallery-control"
            aria-label="Fotografia anterioară"
            onClick={() => navigate(-1)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="atelier-mobile-gallery-control"
            aria-label="Fotografia următoare"
            onClick={() => navigate(1)}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      )}
      <span className="atelier-mobile-gallery-count" aria-live="polite">
        {index + 1} / {count}
      </span>
    </div>
  );
}
