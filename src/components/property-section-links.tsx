import { ArrowUpRight } from "lucide-react";
import type { PublicProperty } from "@/lib/model";
import { hasPropertyMortgage } from "./property-mortgage";
import { hasPropertyNeighbourhood } from "./property-neighbourhood";

export function PropertySectionLinks({
  property,
  sample,
  onNavigate,
  showArrow = false,
}: {
  property: PublicProperty;
  sample: boolean;
  onNavigate?: () => void;
  showArrow?: boolean;
}) {
  const gallery = { id: "gallery", label: "Galerie Foto" };
  const locationAndFinancing = [
    ...(hasPropertyNeighbourhood(property, sample)
      ? [{ id: "neighbourhood", label: "Cunoaște Zonă" }]
      : []),
    ...(hasPropertyMortgage(property)
      ? [{ id: "mortgage", label: "Calculator de Credit" }]
      : []),
  ];
  const links = [
    { id: "details", label: "Detalii" },
    ...(property.template === "editorial"
      ? [...locationAndFinancing, gallery]
      : [gallery, ...locationAndFinancing]),
    { id: "contact", label: "Contact" },
  ];

  return links.map(({ id, label }) => (
    <a key={id} href={`#${id}`} onClick={onNavigate}>
      {label}
      {showArrow && <ArrowUpRight aria-hidden="true" />}
    </a>
  ));
}
