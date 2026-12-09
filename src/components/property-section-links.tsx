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
  const editorial = property.template === "editorial";
  const gallery = {
    id: "gallery",
    label: editorial ? "Galerie foto" : "Galerie Foto",
  };
  const locationAndFinancing = [
    ...(hasPropertyNeighbourhood(property, sample)
      ? [
          {
            id: "neighbourhood",
            label: editorial ? "Cunoaște zona" : "Cunoaște Zonă",
          },
        ]
      : []),
    ...(hasPropertyMortgage(property)
      ? [
          {
            id: "mortgage",
            label: editorial ? "Calculator de credit" : "Calculator de Credit",
          },
        ]
      : []),
  ];
  const links = [
    { id: "details", label: "Detalii" },
    ...(editorial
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
