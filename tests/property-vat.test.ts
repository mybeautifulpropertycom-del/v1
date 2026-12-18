import assert from "node:assert/strict";
import { test } from "node:test";
import { demoWorkspace } from "../src/lib/demo";
import {
  formatPrice,
  propertyVatIncluded,
  propertyVatLabel,
} from "../src/lib/model";
import {
  applyPropertyStory,
  editWebsiteCopy,
  hasWebsiteDescriptions,
  propertyStorySource,
} from "../src/lib/property-story";
import { propertyJsonLd } from "../src/lib/seo";
import { storyFixture } from "./story-fixture";

test("VAT is an explicit qualifier, never an inferred tax or a change to the numeric price", () => {
  const original = demoWorkspace().properties[0];
  assert.equal(propertyVatIncluded(original), null);
  assert.equal(propertyVatLabel(original), null);
  for (const [vatIncluded, label] of [
    [true, "TVA inclus"],
    [false, "+ TVA"],
    [null, null],
  ] as const) {
    const property = {
      ...original,
      price: 75000,
      website_copy: { vatIncluded },
    };
    assert.equal(propertyVatIncluded(property), vatIncluded);
    assert.equal(propertyVatLabel(property), label);
    const unqualified = { ...property, website_copy: undefined };
    assert.equal(formatPrice(property), formatPrice(unqualified));
    const prepared = applyPropertyStory(
      property,
      storyFixture(property),
      propertyStorySource(property),
    );
    assert.equal(prepared.website_copy?.vatIncluded, vatIncluded);
    const edited = editWebsiteCopy(
      prepared,
      "storyBody",
      "Prima propoziție. A doua propoziție. A treia propoziție.",
    );
    assert.equal(edited.website_copy?.vatIncluded, vatIncluded);
    const changed = {
      ...edited,
      website_copy: {
        ...edited.website_copy,
        vatIncluded: vatIncluded === null ? true : !vatIncluded,
      },
    };
    assert.equal(hasWebsiteDescriptions(changed), true);
    assert.equal(
      changed.website_copy.description,
      edited.website_copy?.description,
    );
    assert.equal(changed.price, 75000);
    const offer = propertyJsonLd(edited).offers;
    assert.equal(offer?.price, 75000);
    assert.equal(
      offer?.priceSpecification?.valueAddedTaxIncluded,
      vatIncluded === null ? undefined : vatIncluded,
    );
  }
});
