"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PropertyImage } from "./property-image";

const photoInterval = 7500;

function selectPhotos(photos: string[], shuffle: boolean) {
  if (!shuffle || photos.length < 3) return photos.slice(0, 3);
  const [cover, ...others] = photos;
  if (others.length === 2) return [cover, others[1], others[0]];

  // Use at least one photo from further down the gallery when possible.
  const [later] = others.splice(
    2 + Math.floor(Math.random() * (others.length - 2)),
    1,
  );
  const other = others[Math.floor(Math.random() * others.length)];
  return Math.random() < 0.5 ? [cover, later, other] : [cover, other, later];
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
  const [activity, setActivity] = useState({
    available: false,
    visible: false,
  });
  const [paused, setPaused] = useState(false);
  const [slideshow, setSlideshow] = useState(() => initialSlideshow(photos));
  if (slideshow.source !== photos) setSlideshow(initialSlideshow(photos));
  const hasSlideshow = photos.length > 1;
  const playing = hasSlideshow && activity.visible && !paused;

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
      const available = !motion.matches && !connection?.saveData;
      setActivity({
        available,
        visible:
          available &&
          inView &&
          !document.hidden &&
          document.readyState === "complete",
      });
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
    const timer = window.setTimeout(() => {
      const selected =
        slideshow.selected.length > 1
          ? slideshow.selected
          : selectPhotos(photos, shuffle);
      setSlideshow((state) => ({
        ...state,
        selected,
        requested: Math.max(state.requested, state.next + 1),
        pending: true,
      }));
    }, photoInterval);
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
    <>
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
      {hasSlideshow && activity.available && (
        <button
          className="estate-hero-slideshow-toggle"
          type="button"
          aria-label={
            paused
              ? "Reia prezentarea fotografiilor"
              : "Pune pe pauză prezentarea fotografiilor"
          }
          onClick={() => setPaused(!paused)}
        >
          {paused ? (
            <Play size={16} aria-hidden="true" />
          ) : (
            <Pause size={16} aria-hidden="true" />
          )}
        </button>
      )}
    </>
  );
}
