import { Building2 } from "lucide-react";
import { agencyLogoUrl, type AgencyBrand } from "@/lib/white-label";

export function AgencyWordmark({ brand }: { brand: AgencyBrand }) {
  const logo = agencyLogoUrl(brand.logo_path);
  return (
    <span className="agency-wordmark">
      {logo ? (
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
