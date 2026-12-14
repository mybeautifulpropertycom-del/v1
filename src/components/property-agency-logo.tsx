"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

const surfaces = ["#f7f7f1", "#202823", "#767676"] as const;

function luminance(red: number, green: number, blue: number) {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

const surfaceLuminance = [
  luminance(247, 247, 241),
  luminance(32, 40, 35),
  luminance(118, 118, 118),
];

function logoAppearance(image: HTMLImageElement): CSSProperties | undefined {
  if (!image.naturalWidth || !image.naturalHeight) return;
  const scale = Math.min(
    1,
    96 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let transparent = 0;
  let foreground = 0;
  const readable = [0, 0, 0];
  const darkest = [255, 255, 255];
  const lightest = [0, 0, 0];

  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] < 32) transparent++;
    if (data[index + 3] < 192) continue;
    foreground++;
    for (let channel = 0; channel < 3; channel++) {
      darkest[channel] = Math.min(darkest[channel], data[index + channel]);
      lightest[channel] = Math.max(lightest[channel], data[index + channel]);
    }
    const ink = luminance(data[index], data[index + 1], data[index + 2]);
    surfaceLuminance.forEach((surface, position) => {
      const contrast =
        (Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05);
      if (contrast >= 3) readable[position]++;
    });
  }

  if (!foreground) return;
  const hasTransparency = transparent / (data.length / 4) >= 0.02;
  const singleColor = lightest.every(
    (value, channel) => value - darkest[channel] <= 45,
  );
  const bestSurface = readable.indexOf(Math.max(...readable));
  const treatment = (surface: 0 | 1) => {
    if (!hasTransparency || readable[surface] / foreground >= 0.95)
      return { background: "transparent", filter: "none" };
    if (singleColor)
      return {
        background: "transparent",
        filter: surface === 0 ? "brightness(0)" : "brightness(0) invert(1)",
      };
    return { background: surfaces[bestSurface], filter: "none" };
  };
  const light = treatment(0);
  const dark = treatment(1);
  return {
    "--agency-logo-light-background": light.background,
    "--agency-logo-light-filter": light.filter,
    "--agency-logo-dark-background": dark.background,
    "--agency-logo-dark-filter": dark.filter,
  } as CSSProperties;
}

export function PropertyAgencyLogo({
  src,
  alt,
  width,
  height,
  className = "",
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
}) {
  const image = useRef<HTMLImageElement>(null);
  const [unrestricted, setUnrestricted] = useState(false);
  const [appearance, setAppearance] = useState<CSSProperties>();

  function inspect(logo: HTMLImageElement) {
    if (!logo.crossOrigin) return;
    try {
      setAppearance(logoAppearance(logo));
    } catch {
      // The neutral background also works when the browser cannot read pixels.
    }
  }

  useEffect(() => {
    if (image.current?.complete) {
      if (image.current.naturalWidth) inspect(image.current);
      else setUnrestricted(true);
    }
  }, []);

  return (
    <img
      ref={image}
      src={src}
      alt={alt}
      width={width}
      height={height}
      crossOrigin={unrestricted ? undefined : "anonymous"}
      className={`property-agency-logo ${className}`.trim()}
      style={appearance}
      onLoad={(event) => inspect(event.currentTarget)}
      onError={() => setUnrestricted(true)}
    />
  );
}
