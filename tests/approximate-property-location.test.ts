import { test } from "node:test";
import assert from "node:assert/strict";
import {
  romanianLocationPrecision,
  matchesPropertyLocationQuery,
  normalizePropertyLocationQuery,
} from "../src/lib/approximate-property-location";
const part = (type: string, value: string) => ({
  types: [type],
  shortText: value,
  longText: value,
});
const area = {
  types: ["locality"],
  addressComponents: [
    part("country", "RO"),
    part("locality", "Berceni"),
    part("administrative_area_level_1", "Ilfov"),
  ],
};
const street = {
  types: ["route"],
  addressComponents: [
    part("country", "RO"),
    part("route", "Strada Toamnei"),
    part("locality", "Corbeanca"),
    part("administrative_area_level_1", "Ilfov"),
  ],
};
test("Romanian areas and streets work without a house number and remain approximate", () => {
  assert.equal(romanianLocationPrecision(area), "area");
  assert.equal(matchesPropertyLocationQuery("Berceni Ilfov", area), true);
  assert.equal(matchesPropertyLocationQuery("Berceni București", area), false);
  assert.equal(romanianLocationPrecision(street), "street");
  assert.equal(
    matchesPropertyLocationQuery("Str Toamnei Corbeanca", street),
    true,
  );
  assert.equal(
    matchesPropertyLocationQuery("Str. Toamnei, Corbeanca", street),
    true,
  );
  for (const name of ["Șoseaua Kiseleff", "Piața Victoriei"])
    assert.equal(
      matchesPropertyLocationQuery(name, {
        types: ["route"],
        addressComponents: [
          part("country", "RO"),
          part("route", name),
          part("locality", "București"),
        ],
      }),
      true,
    );
});
test("partial streets, wrong numbers, other countries and business results are not silently chosen", () => {
  assert.equal(
    matchesPropertyLocationQuery("Str Theodor", {
      types: ["route"],
      addressComponents: [
        part("country", "RO"),
        part("route", "Strada Theodor Pallady"),
        part("locality", "București"),
      ],
    }),
    false,
  );
  const precise = {
    types: ["street_address"],
    addressComponents: [
      ...street.addressComponents,
      part("street_number", "15"),
    ],
  };
  assert.equal(romanianLocationPrecision(precise), "exact");
  assert.equal(
    matchesPropertyLocationQuery("Str Toamnei Corbeanca", precise),
    false,
  );
  assert.equal(
    matchesPropertyLocationQuery("Str Toamnei 15 Corbeanca", precise),
    true,
  );
  assert.equal(
    matchesPropertyLocationQuery("Str Toamnei 16 Corbeanca", precise),
    false,
  );
  assert.equal(
    romanianLocationPrecision({
      ...area,
      addressComponents: [part("country", "CA"), part("locality", "Berceni")],
    }),
    null,
  );
  assert.equal(
    romanianLocationPrecision({
      types: ["restaurant"],
      addressComponents: area.addressComponents,
    }),
    null,
  );
  assert.equal(
    romanianLocationPrecision({
      types: ["locality"],
      addressComponents: [part("country", "RO")],
    }),
    null,
  );
  assert.equal(
    normalizePropertyLocationQuery("Str. Toamnei Corbeanca"),
    "Strada Toamnei Corbeanca",
  );
});
