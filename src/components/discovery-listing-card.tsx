import Link from "next/link";
import {
  ArrowRight,
  Bath,
  BedDouble,
  House,
  MapPin,
  Ruler,
  BadgeCheck,
  Sparkles,
} from "lucide-react";
import { PropertyImage } from "./property-image";
import type { DiscoveryListing } from "@/lib/discover-listings";
import { formatPrice, publicPath } from "@/lib/model";
import "@/styles/featured-promotions.css";

export function ListingCard({
  listing,
  allowPromotion = false,
}: {
  listing: DiscoveryListing;
  allowPromotion?: boolean;
}) {
  const area =
    listing.area_unit === "sqft" ? listing.area * 0.09290304 : listing.area;
  const amenities = [...new Set(listing.amenities ?? [])];
  const href = publicPath(listing);
  return (
    <article
      className={`discovery-listing${allowPromotion && listing.is_featured ? " is-featured" : ""}`}
      data-listing-href={href}
    >
      <Link href={href} target="_blank" rel="noopener" prefetch={false}>
        <div className="discovery-listing-image">
          {listing.image ? (
            <PropertyImage
              src={listing.image}
              alt=""
              sizes="(max-width: 780px) 42vw, (max-width: 981px) 28vw, 23vw"
            />
          ) : (
            <House size={32} aria-hidden="true" />
          )}
        </div>
        <div className="discovery-listing-body">
          <div className="discovery-listing-heading">
            <div className="discovery-listing-badges">
              <span
                className="discovery-verified-badge"
                title="Anunț verificat înainte de publicare"
              >
                <BadgeCheck size={12} aria-hidden="true" /> Verificat
              </span>
              {allowPromotion && listing.is_featured && (
                <span className="discovery-recommended-badge">
                  <Sparkles size={12} aria-hidden="true" /> Recomandat{" "}
                  <small>· Promovat</small>
                </span>
              )}
            </div>
            <h2>{listing.title}</h2>
            <p className="discovery-listing-location">
              <MapPin size={15} aria-hidden="true" />
              {listing.location || listing.city}
            </p>
            <p className="discovery-price">{formatPrice(listing)}</p>
          </div>
          <ul className="discovery-listing-facts" aria-label="Caracteristici">
            {listing.bedrooms != null && listing.kind !== "terenuri" && (
              <li>
                <BedDouble size={14} aria-hidden="true" />
                {listing.bedrooms}{" "}
                {listing.bedrooms === 1 ? "dormitor" : "dormitoare"}
              </li>
            )}
            {listing.bathrooms != null && listing.bathrooms > 0 && (
              <li>
                <Bath size={14} aria-hidden="true" />
                {listing.bathrooms.toLocaleString("ro-RO")}{" "}
                {listing.bathrooms === 1 ? "baie" : "băi"}
              </li>
            )}
            {area > 0 && (
              <li>
                <Ruler size={14} aria-hidden="true" />
                {area.toLocaleString("ro-RO", { maximumFractionDigits: 2 })} m²
              </li>
            )}
          </ul>
          {amenities.length > 0 && (
            <ul
              className="discovery-listing-amenities"
              aria-label="Dotări și facilități"
            >
              {amenities.map((amenity) => (
                <li key={amenity}>{amenity}</li>
              ))}
            </ul>
          )}
          <span className="discovery-listing-link" aria-hidden="true">
            <ArrowRight size={19} />
          </span>
        </div>
      </Link>
    </article>
  );
}
