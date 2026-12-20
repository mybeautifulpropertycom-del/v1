"use client";

import { useId } from "react";
import { templatePhotos } from "@/lib/template-photos";
import {
  formatPrice,
  propertyTypeLabel,
  templates,
  type TemplateId,
} from "@/lib/model";

function Photo({
  src,
  x = 0,
  y = 0,
  width,
  height,
  rounded = false,
}: {
  src: string;
  x?: number;
  y?: number;
  width: number;
  height: number;
  rounded?: boolean;
}) {
  const clip = useId();
  return (
    <g>
      <defs>
        <clipPath id={clip}>
          <rect
            x={x}
            y={y}
            width={width}
            height={height}
            rx={rounded ? 9 : 0}
          />
        </clipPath>
      </defs>
      <image
        href={src}
        x={x}
        y={y}
        width={width}
        height={height}
        preserveAspectRatio="xMidYMid slice"
        clipPath={`url(#${clip})`}
      />
    </g>
  );
}

function TourButton({
  x,
  y,
  dark = false,
  width = 255,
}: {
  x: number;
  y: number;
  dark?: boolean;
  width?: number;
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={52}
        rx={7}
        fill={dark ? "#133c29" : "#f7e8ce"}
      />
      <text
        x={x + width / 2}
        y={y + 32}
        textAnchor="middle"
        fontSize={15}
        fontWeight={650}
        fill={dark ? "#ffffff" : "#082c24"}
      >
        Programează o vizionare ↗
      </text>
    </g>
  );
}

function Navigation({ name, dark = false }: { name: string; dark?: boolean }) {
  return (
    <g fill={dark ? "#292e29" : "#fffaf0"}>
      <text x={60} y={45} fontSize={25} fontWeight={600}>
        {name}
      </text>
      <text x={790} y={42} textAnchor="middle" fontSize={14}>
        Detalii　 Galerie foto　 Calculator de credit　 Contact
      </text>
      <TourButton x={1125} y={14} dark={dark} />
    </g>
  );
}

// Generic design cards use examples; property previews use the uploaded gallery.
// A fixed viewBox scales every detail together in dashboard cards and design choices.
export function TemplateMiniature({
  template,
  images = [],
}: {
  template: TemplateId;
  images?: readonly string[];
}) {
  const gradient = useId();
  const name = templates.find((t) => t.id === template)!.name;
  const heritage = template === "minimal";
  const atelier = template === "panorama";
  const uploadedPhotos = images.filter(Boolean);
  const image = uploadedPhotos[0] || templatePhotos[0];
  const photos = uploadedPhotos.length
    ? uploadedPhotos.slice(0, 5)
    : [image, ...[2, 1, 5, 6].map((index) => templatePhotos[index])];
  const sidePhotos = uploadedPhotos.length
    ? uploadedPhotos.slice(1, 7)
    : [2, 1, 3, 4, 5, 6].map((index) => templatePhotos[index]);
  const shortTitle = "Vila cu grădină";
  const shortLocation = "Strada Sipca Numar 9, București";
  const price = formatPrice({
    price: 850000,
    currency: "EUR",
    transaction: "sale",
  });
  const priceLabel = "Preț exemplificativ";
  const bedrooms = "4 dormitoare";
  const bathrooms = "3 băi";
  const area = "302 m²";
  const sideColumns = Math.ceil(sidePhotos.length / 2);
  const tileWidth = sideColumns
    ? (574 - (sideColumns - 1) * 8) / sideColumns
    : 0;
  const thumbWidth = (1320 - (photos.length - 1) * 15) / photos.length;
  return (
    <div
      className="template-miniature"
      data-template-preview={template}
      style={{ height: "auto", padding: 0, aspectRatio: "16 / 10" }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1440 900"
        width="100%"
        height="100%"
        style={{ display: "block" }}
        fontFamily='"Nunito Sans Variable", Arial, sans-serif'
      >
        {atelier ? (
          <>
            <rect width={1440} height={900} fill="#faf9f5" />
            <Navigation name={name} dark />
            <path d="M0 80H1440" stroke="#dedfce" />
            <Photo
              src={image}
              x={44}
              y={100}
              width={sidePhotos.length ? 770 : 1352}
              height={585}
              rounded
            />
            {sidePhotos.map((src, tile) => (
              <Photo
                key={tile}
                src={src}
                x={822 + (tile % sideColumns) * (tileWidth + 8)}
                y={100 + Math.floor(tile / sideColumns) * 296}
                width={
                  sidePhotos.length > 1 &&
                  sidePhotos.length % 2 === 1 &&
                  tile === sidePhotos.length - 1
                    ? tileWidth * 2 + 8
                    : tileWidth
                }
                height={sidePhotos.length === 1 ? 585 : 289}
                rounded
              />
            ))}
            <rect
              x={60}
              y={119}
              width={152}
              height={38}
              rx={5}
              fill="#faf9f5"
              fillOpacity={0.94}
            />
            <text x={77} y={144} fontSize={13} fill="#292e29">
              {propertyTypeLabel("House")}　│　DE VÂNZARE
            </text>
            <rect
              x={1190}
              y={627}
              width={186}
              height={38}
              rx={19}
              fill="#fffef9"
            />
            <text
              x={1283}
              y={651}
              textAnchor="middle"
              fontSize={12}
              fill="#292e29"
            >
              Vezi toate fotografiile ↗
            </text>
            <rect
              x={44}
              y={700}
              width={1352}
              height={156}
              rx={10}
              fill="#f7f5ee"
              stroke="#e1ded2"
            />
            <text
              x={68}
              y={756}
              fontSize={Math.min(44, 530 / (shortTitle.length * 0.55))}
              fontWeight={600}
              fill="#292e29"
            >
              {shortTitle}
            </text>
            <text x={68} y={790} fontSize={16} fill="#787c70">
              ⌖ {shortLocation}
            </text>
            <text x={602} y={779} fontSize={16} fill="#292e29">
              {bedrooms}　│　{bathrooms}　│　{area}
            </text>
            <text x={925} y={751} fontSize={13} fill="#787c70">
              {priceLabel}
            </text>
            <text
              x={925}
              y={792}
              fontSize={Math.min(34, 235 / (price.length * 0.57))}
              fontWeight={600}
              fill="#292e29"
            >
              {price}
            </text>
            <TourButton x={1190} y={751} width={184} dark />
          </>
        ) : (
          <>
            <Photo src={image} width={1440} height={900} />
            <defs>
              <linearGradient
                id={gradient}
                x1={0}
                y1={heritage ? 0 : 1}
                x2={heritage ? 1 : 0}
                y2={0}
              >
                <stop offset="0" stopColor="#082c24" stopOpacity={0.98} />
                <stop
                  offset={heritage ? "0.55" : "0.65"}
                  stopColor="#082c24"
                  stopOpacity={heritage ? 0.4 : 0.08}
                />
                <stop
                  offset="1"
                  stopColor="#082c24"
                  stopOpacity={heritage ? 0.08 : 0}
                />
              </linearGradient>
            </defs>
            <rect width={1440} height={900} fill={`url(#${gradient})`} />
            <rect
              width={1440}
              height={76}
              fill="#082c24"
              fillOpacity={heritage ? 0.15 : 0.6}
            />
            <Navigation name={name} />
            <g fill="#fffaf0">
              <text
                x={60}
                y={heritage ? 330 : 553}
                fontSize={54}
                fontWeight={600}
              >
                {shortTitle}
              </text>
              <text x={60} y={heritage ? 377 : 601} fontSize={20}>
                ⌖ {shortLocation}
              </text>
              {heritage ? (
                <>
                  <rect
                    x={60}
                    y={403}
                    width={335}
                    height={47}
                    rx={5}
                    fill="#ffffff"
                    fillOpacity={0.1}
                    stroke="#fffaf0"
                    strokeOpacity={0.4}
                  />
                  <text x={78} y={433} fontSize={17}>
                    {bedrooms}　│　{bathrooms}　│　{area}
                  </text>
                  <text x={60} y={504} fontSize={42} fontWeight={600}>
                    {price}
                  </text>
                  <text x={60} y={532} fontSize={15}>
                    {priceLabel}
                  </text>
                  <TourButton x={60} y={555} width={285} />
                  {photos.length > 1 &&
                    photos.map((src, index) => (
                      <Photo
                        key={index}
                        src={src}
                        x={60 + index * (thumbWidth + 15)}
                        y={700}
                        width={thumbWidth}
                        height={165}
                        rounded
                      />
                    ))}
                  {photos.length > 1 && (
                    <rect
                      x={60}
                      y={700}
                      width={thumbWidth}
                      height={165}
                      rx={9}
                      fill="none"
                      stroke="#f7e8ce"
                      strokeWidth={3}
                    />
                  )}
                </>
              ) : (
                <>
                  <TourButton x={60} y={635} width={280} />
                  <rect
                    x={60}
                    y={775}
                    width={1320}
                    height={91}
                    rx={25}
                    fill="#082c24"
                    fillOpacity={0.35}
                    stroke="#fffaf0"
                    strokeOpacity={0.3}
                  />
                  <text x={91} y={817} fontSize={30} fontWeight={650}>
                    {price}
                  </text>
                  <text x={91} y={844} fontSize={15}>
                    {priceLabel}
                  </text>
                  <path
                    d="M420 800V840M710 800V840M950 800V840"
                    stroke="#fffaf0"
                    strokeOpacity={0.3}
                  />
                  <text x={470} y={830} fontSize={20}>
                    {bedrooms}
                  </text>
                  <text x={782} y={830} fontSize={20}>
                    {bathrooms}
                  </text>
                  <text x={1005} y={830} fontSize={20}>
                    {area}
                  </text>
                  <rect
                    x={1177}
                    y={796}
                    width={180}
                    height={48}
                    rx={24}
                    fill="none"
                    stroke="#fffaf0"
                    strokeOpacity={0.4}
                  />
                  <text x={1267} y={826} textAnchor="middle" fontSize={16}>
                    Vezi fotografiile
                  </text>
                </>
              )}
            </g>
          </>
        )}
      </svg>
    </div>
  );
}
