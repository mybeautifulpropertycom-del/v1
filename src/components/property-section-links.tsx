import type { PublicProperty } from "@/lib/model";
import { hasPropertyMortgage } from "./property-mortgage";
import { hasPropertyNeighbourhood } from "./property-neighbourhood";

export function PropertySectionLinks({
  property,
  sample,
}: {
  property: PublicProperty;
  sample: boolean;
}) {
  const editorial = property.template === "editorial";
  const sentenceCase = editorial || property.template === "panorama";
  const gallery = {
    id: "gallery",
    label: sentenceCase ? "Galerie foto" : "Galerie Foto",
  };
  const locationAndFinancing = [
    ...(hasPropertyNeighbourhood(property, sample)
      ? [
          {
            id: "neighbourhood",
            label: sentenceCase ? "Cunoaște zona" : "Cunoaște Zonă",
          },
        ]
      : []),
    ...(hasPropertyMortgage(property)
      ? [
          {
            id: "mortgage",
            label: sentenceCase
              ? "Calculator de credit"
              : "Calculator de Credit",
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
    <a key={id} href={`#${id}`}>
      {label}
    </a>
  ));
}
