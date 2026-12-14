import { Building2 } from "lucide-react";
import { agencyLogoUrl, type AgencyBrand } from "@/lib/white-label";
import { PropertyAgencyLogo } from "./property-agency-logo";

export function AgencyWordmark({
  brand,
  adaptToBackground = false,
}: {
  brand: AgencyBrand;
  adaptToBackground?: boolean;
}) {
  const logo = agencyLogoUrl(brand.logo_path);
  return (
    <span className="agency-wordmark">
      {logo && adaptToBackground ? (
        <PropertyAgencyLogo
          key={logo}
          src={logo}
          alt={brand.name}
          width={156}
          height={42}
        />
      ) : logo ? (
        <img src={logo} alt={brand.name} width={156} height={42} />
      ) : (
        <>
          <Building2 size={20} aria-hidden="true" />
          <span>{brand.name}</span>
        </>
      )}
    </span>
  );
}
