"use client";

import { useEffect, useRef, useState } from "react";
import { PropertyImage } from "./property-image";

const photoLimit = 4;
const firstPhotoInterval = 4000;
const photoInterval = 7500;

function selectPhotos(photos: string[], shuffle: boolean) {
  if (!shuffle || photos.length < 3) return photos.slice(0, photoLimit);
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

function initialSlideshow(photos: string[]) {
  return {
    source: photos,
    selected: photos.slice(0, 1),
    current: 0,
    next: 1,
    requested: 1,
    pending: false,
  };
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
  const background = useRef<HTMLDivElement>(null);
  const [canPlay, setCanPlay] = useState(false);
  const [slideshow, setSlideshow] = useState(() => initialSlideshow(photos));
  if (slideshow.source !== photos) setSlideshow(initialSlideshow(photos));
  const hasSlideshow = photos.length > 1;
  const playing = hasSlideshow && canPlay;

  useEffect(() => {
    if (!hasSlideshow || !background.current) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (
      navigator as Navigator & {
        connection?: EventTarget & { saveData?: boolean };
      }
    ).connection;
    let inView = !("IntersectionObserver" in window);
    const update = () => {
      setCanPlay(
        !motion.matches &&
          !connection?.saveData &&
          inView &&
          !document.hidden &&
          document.readyState === "complete",
      );
    };
    const observer = inView
      ? undefined
      : new IntersectionObserver(
          ([entry]) => {
            inView = entry.isIntersecting && entry.intersectionRatio >= 0.25;
            update();
          },
          { threshold: 0.25 },
        );
    observer?.observe(background.current);
    window.addEventListener("load", update);
    document.addEventListener("visibilitychange", update);
    motion.addEventListener("change", update);
    connection?.addEventListener("change", update);
    update();
    return () => {
      observer?.disconnect();
      window.removeEventListener("load", update);
      document.removeEventListener("visibilitychange", update);
      motion.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
    };
  }, [hasSlideshow]);

  useEffect(() => {
    if (!playing || slideshow.pending) return;
    // Let the initial page finish loading and only request one extra photo at a time.
    const firstAdvance = slideshow.selected.length === 1;
    const timer = window.setTimeout(
      () => {
        const selected = firstAdvance
          ? selectPhotos(photos, shuffle)
          : slideshow.selected;
        setSlideshow((state) => ({
          ...state,
          selected,
          requested: Math.max(state.requested, state.next + 1),
          pending: true,
        }));
      },
      firstAdvance ? firstPhotoInterval : photoInterval,
    );
    return () => window.clearTimeout(timer);
  }, [photos, playing, shuffle, slideshow.pending, slideshow.selected]);

  useEffect(() => {
    if (!playing || !slideshow.pending) return;
    const next = slideshow.next;
    const photo = background.current?.querySelectorAll("img")[next];
    if (!photo) return;
    let cancelled = false;
    const finish = (decoded: boolean) => {
      if (cancelled) return;
      setSlideshow((state) => ({
        ...state,
        current: decoded ? next : state.current,
        next: (next + 1) % slideshow.selected.length,
        pending: false,
      }));
    };
    void photo.decode().then(
      () => finish(true),
      () => finish(false),
    );
    return () => {
      cancelled = true;
    };
  }, [playing, slideshow.next, slideshow.pending, slideshow.selected.length]);

  return (
    <div className="estate-hero-background" ref={background}>
      {slideshow.selected.length ? (
        slideshow.selected
          .slice(0, slideshow.requested)
          .map((src, index) => (
            <PropertyImage
              key={src}
              src={src}
              alt={index === 0 ? `${title} — vedere principală` : ""}
              fetchPriority={index === 0 ? "high" : "low"}
              loading="eager"
              sizes="100vw"
              data-current-hero-photo={
                index === slideshow.current ? "" : undefined
              }
            />
          ))
      ) : (
        <div className="estate-photo-empty">
          Fotografia de copertă va apărea aici.
        </div>
      )}
    </div>
  );
}
