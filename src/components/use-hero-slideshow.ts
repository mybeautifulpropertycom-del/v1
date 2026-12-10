"use client";

import { useEffect, useRef, useState } from "react";

const firstPhotoInterval = 4000;
const photoInterval = 7500;

function initialSlideshow(photos: string[]) {
  return {
    source: photos,
    selected: photos.slice(0, 1),
    current: 0,
    next: 1,
    requested: [0],
    pending: null as { index: number; automatic: boolean } | null,
  };
}

export function useHeroSlideshow(
  photos: string[],
  selectPhotos: (photos: string[]) => string[],
  paused = false,
) {
  const background = useRef<HTMLDivElement>(null);
  const [canPlay, setCanPlay] = useState(false);
  const [slideshow, setSlideshow] = useState(() => initialSlideshow(photos));
  if (slideshow.source !== photos) setSlideshow(initialSlideshow(photos));
  const hasSlideshow = photos.length > 1;
  const playing = hasSlideshow && canPlay && !paused;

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
    // Let the page finish loading and request subsequent full-size photos one at a time.
    const firstAdvance = slideshow.selected.length === 1;
    const timer = window.setTimeout(
      () => {
        const selected = firstAdvance
          ? selectPhotos(photos)
          : slideshow.selected;
        const index = slideshow.next;
        setSlideshow((state) => ({
          ...state,
          selected,
          requested: state.requested.includes(index)
            ? state.requested
            : [...state.requested, index],
          pending: { index, automatic: true },
        }));
      },
      firstAdvance ? firstPhotoInterval : photoInterval,
    );
    return () => window.clearTimeout(timer);
  }, [photos, playing, selectPhotos, slideshow]);

  useEffect(() => {
    const pending = slideshow.pending;
    if (!pending || (pending.automatic && !playing)) return;
    const { index } = pending;
    const photo = background.current?.querySelector<HTMLImageElement>(
      `img[data-hero-photo-index="${index}"]`,
    );
    if (!photo) return;
    let cancelled = false;
    const finish = (decoded: boolean) => {
      if (cancelled) return;
      setSlideshow((state) => ({
        ...state,
        current: decoded ? index : state.current,
        next: (index + 1) % state.selected.length,
        pending: null,
      }));
    };
    void photo.decode().then(
      () => finish(true),
      () => finish(false),
    );
    return () => {
      cancelled = true;
    };
  }, [playing, slideshow.pending]);

  function showPhoto(index: number) {
    setSlideshow((state) => {
      if (index === state.current) {
        return state.pending ? { ...state, pending: null } : state;
      }
      return {
        ...state,
        selected: photos,
        requested: state.requested.includes(index)
          ? state.requested
          : [...state.requested, index],
        pending: { index, automatic: false },
      };
    });
  }

  return { background, ...slideshow, showPhoto };
}
