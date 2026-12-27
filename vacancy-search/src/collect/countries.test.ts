// Countries read from the text of a location.
// Cases:
// - names, own names, other names and codes of countries, with and without accents;
// - cities, states and provinces; a wider place after a city says where the city is; lists give every country;
// - a name or a code with two meanings keeps both, unless the place before it decides;
// - regions give all their countries, and a country next to a region is more exact;
// - a longer name wins over the city it starts with; time zones after "Remote" are no countries;
// - ordinary words are not codes; a text without a known place, with an exception or too long is unknown.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COUNTRY_CODES } from "./country-data.ts";
import { countriesIn } from "./countries.ts";

function check(expected: Record<string, string | null>): void {
  for (const [text, codes] of Object.entries(expected)) {
    const found = countriesIn(text);
    assert.deepEqual(found && [...found].sort().join(" "), codes, text);
  }
}

test("countries are known by their names and codes", () => {
  check({
    Germany: "DE",
    "Deutschland (Remote)": "DE",
    "The Netherlands": "NL",
    "Bosnia & Herzegovina": "BA",
    "Bosnia and Herzegovina": "BA",
    "Czech Republic": "CZ",
    TÜRKIYE: "TR",
    "Remote - UK": "GB",
    "Remote U.S.": "US",
    "US-Remote": "US",
    "Northern Ireland, United Kingdom": "GB",
    "Republic of Ireland (Remote)": "IE",
    "Dublin, IE": "IE",
    "Porto, PT (Remote)": "PT",
    "Kosovo": "XK",
  });
});

test("cities, states and provinces give their country", () => {
  check({
    Zürich: "CH",
    København: "DK",
    "Łódź, Łódź Voivodeship, Poland": "PL",
    "Austin, TX 78701": "US",
    "San Francisco, CA": "US",
    "Washington, D.C.": "US",
    "New York, US, New York": "US",
    "Santa Fe, New Mexico": "US",
    "Paris, Texas": "US",
    "London, Ontario, Canada": "CA",
    "Lake Zurich, Illinois, United States": "US",
    "Remote, Germany, Berlin": "DE",
  });
});

test("a list gives every country", () => {
  check({
    "London, UK; Paris | Berlin • Oslo": "DE FR GB NO",
    "US / Canada": "CA US",
    "Barcelona, Berlin or Madrid": "DE ES",
    "London, Paris, Toronto, New York": "CA FR GB US",
    "Paris, Berlin, Sweden (Remote)": "DE FR SE",
  });
});

test("a name with two meanings keeps both unless the place decides", () => {
  check({
    Georgia: "GE US",
    "Tbilisi, Georgia": "GE",
    "Atlanta, Georgia": "US",
    "Georgia, United States": "US",
    "Smalltown, DE": "DE US",
    "Berlin, DE": "DE",
    "Toronto, CA": "CA",
  });
});

test("a longer name is not the city it starts with", () => {
  check({
    Santiago: "CL",
    "Santiago de Compostela": "ES",
    "Santiago de la Ribera": null,
    "Porto Alegre": "BR",
    "Bergen op Zoom": "NL",
    "Frankfurt am Main": "DE",
    "Rio de Janeiro": "BR",
  });
});

test("time zones are no countries", () => {
  check({
    "Remote (ET)": null,
    "Remote, PT": null,
    "Remote (EST/PT)": null,
    "Remote - CT or MT": null,
    "REMOTE (CET +/- 2 hours)": null,
    "Remote (ET), USA": "US",
    "Remote US (PT)": "US",
    "Remote - EMEA or Lisbon, PT": "PT",
    "Addis Ababa, ET": "ET",
    "Remote, AT": "AT",
  });
});

test("a region gives its countries", () => {
  const has = (text: string, inside: string, outside: string): void => {
    const found = countriesIn(text);
    for (const code of inside.split(" ")) assert.ok(found?.has(code), `${text} has ${code}`);
    for (const code of outside.split(" ").filter(Boolean)) assert.ok(!found?.has(code), `${text} has no ${code}`);
  };
  has("Remote - EU", "DE PT FI", "GB CH US");
  has("Europe", "DE GB CH NO", "US BO IN");
  has("Home based - EMEA", "PT AE ZA", "US JP");
  has("DACH", "DE AT CH", "FR");
  has("Remote, AMER", "US CA BR", "DE");
  has("Latin America", "BR MX", "US ES");
  has("APAC", "JP IN AU", "DE");
  for (const text of ["Global", "Worldwide", "Remote, Global"]) assert.equal(countriesIn(text)?.size, COUNTRY_CODES.length);
  check({ "Remote in Europe (Germany)": "DE", "Anywhere in Portugal": "PT" });
  has("Europe; United States", "FR US", "BR");
});

test("what is not recognised stays unknown", () => {
  for (const text of ["", "Remote", "Hybrid", "N/A", "NA", "Join us", "IN-OFFICE", "Work it out", "Smalltown", "Worldwide except the US", "Outside Germany", "Berlin ".repeat(200)]) {
    assert.equal(countriesIn(text), null, text);
  }
});
