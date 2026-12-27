// The names of places that locations of vacancies use. Names are compared by `words()`: case and accents do not matter.

/** ISO 3166-1 alpha-2, and XK, which is in use for Kosovo. The English names come from `Intl.DisplayNames`. */
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR " +
  "CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU " +
  "ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ " +
  "MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI " +
  "SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

/** Other names of a country, also in its own language. */
export const COUNTRY_NAMES: Record<string, string> = {
  AE: "UAE, Emirates",
  AT: "Österreich",
  BA: "Bosnia",
  BE: "Belgique, België",
  BR: "Brasil",
  CA: "CAN",
  CD: "DRC",
  CH: "Schweiz, Suisse, Svizzera",
  CI: "Ivory Coast",
  CN: "PRC",
  CV: "Cape Verde",
  CZ: "Czech Republic, Česko, Česká republika",
  DE: "Deutschland, DEU",
  DK: "Danmark",
  EE: "Eesti",
  ES: "España, ESP",
  FI: "Suomi",
  FR: "FRA",
  GB: "UK, Great Britain, Britain, England, Scotland, Wales, Northern Ireland, GBR",
  GR: "Hellas",
  HK: "Hong Kong",
  HR: "Hrvatska",
  HU: "Magyarország",
  IE: "Republic of Ireland, IRL",
  IT: "Italia, ITA",
  KR: "Korea, Republic of Korea",
  LT: "Lietuva",
  LV: "Latvija",
  MK: "Macedonia",
  MM: "Myanmar, Burma",
  MO: "Macau, Macao",
  NL: "Nederland, Holland, NLD",
  NO: "Norge",
  PL: "Polska, POL",
  PS: "Palestine",
  PT: "PRT",
  RU: "Russian Federation",
  SA: "KSA",
  SE: "Sverige",
  SI: "Slovenija",
  SK: "Slovak Republic, Slovensko",
  TR: "Turkey, Türkiye",
  US: "USA, U.S.A., United States of America, Bay Area, New England",
  VN: "Viet Nam",
};

/** Parts of countries that follow a city: "London, Ontario". Those of the USA are below. */
export const PROVINCES: Record<string, string> = {
  AU: "New South Wales, Queensland, Tasmania, Western Australia, South Australia, NSW",
  BE: "Flanders, Wallonia",
  CA: "Ontario, Quebec, British Columbia, Alberta, Manitoba, Saskatchewan, Nova Scotia, New Brunswick, Newfoundland",
  DE: "Bavaria, Bayern, Baden-Württemberg, Hesse, Hessen, Saxony, Sachsen, North Rhine-Westphalia, Nordrhein-Westfalen",
  ES: "Catalonia, Cataluña, Andalusia",
  FR: "Île-de-France",
  IN: "Karnataka, Maharashtra, Telangana, Tamil Nadu, Haryana",
  IT: "Lombardy, Lombardia",
  NL: "North Holland, South Holland",
};

/** States of the USA with their codes. "Georgia" and most codes also mean a country: then both are possible. */
export const US_STATES =
  "Alabama AL, Alaska AK, Arizona AZ, Arkansas AR, California CA, Colorado CO, Connecticut CT, Delaware DE, District of Columbia DC, Florida FL, Georgia GA, " +
  "Hawaii HI, Idaho ID, Illinois IL, Indiana IN, Iowa IA, Kansas KS, Kentucky KY, Louisiana LA, Maine ME, Maryland MD, Massachusetts MA, Michigan MI, " +
  "Minnesota MN, Mississippi MS, Missouri MO, Montana MT, Nebraska NE, Nevada NV, New Hampshire NH, New Jersey NJ, New Mexico NM, New York NY, " +
  "North Carolina NC, North Dakota ND, Ohio OH, Oklahoma OK, Oregon OR, Pennsylvania PA, Rhode Island RI, South Carolina SC, South Dakota SD, Tennessee TN, " +
  "Texas TX, Utah UT, Vermont VT, Virginia VA, Washington WA, West Virginia WV, Wisconsin WI, Wyoming WY";

/** Codes of the provinces of Canada that are used after a city. */
export const CANADIAN_CODES = "ON QC BC AB MB NS";

/** Large cities, and cities with many technology companies. A name that is also a common word is left out. */
export const CITIES: Record<string, string> = {
  AE: "Dubai, Abu Dhabi",
  AR: "Buenos Aires",
  AT: "Vienna, Wien, Graz, Linz, Salzburg, Innsbruck",
  AU: "Sydney, Melbourne, Brisbane, Perth, Adelaide, Canberra",
  BE: "Brussels, Bruxelles, Brussel, Antwerp, Antwerpen, Ghent, Gent, Leuven, Liège",
  BG: "Sofia, Plovdiv, Varna",
  BR: "Porto Alegre, Porto Velho, Porto Seguro, São Paulo, Rio de Janeiro, Belo Horizonte, Florianópolis, Curitiba",
  CA: "Toronto, Montreal, Vancouver, Ottawa, Calgary, Edmonton, Quebec City, Mississauga, Kitchener",
  CH: "Zurich, Geneva, Genève, Basel, Bern, Lausanne, Zug, Lugano",
  CL: "Santiago, Santiago de Chile",
  CN: "Beijing, Shanghai, Shenzhen, Hangzhou, Guangzhou",
  CO: "Santiago de Cali, Bogotá, Medellín",
  CY: "Nicosia, Limassol, Larnaca",
  CZ: "Prague, Praha, Brno, Ostrava",
  DE: "Berlin, Munich, München, Hamburg, Frankfurt, Cologne, Köln, Düsseldorf, Stuttgart, Leipzig, Dresden, Nuremberg, Nürnberg, Hannover, Karlsruhe, Heidelberg, Mannheim, Darmstadt, Bonn, Dortmund, Potsdam, Aachen, Freiburg, Münster, Walldorf",
  DK: "Copenhagen, København, Aarhus, Odense, Aalborg",
  EE: "Tallinn, Tartu",
  EG: "Cairo",
  ES: "Santiago de Compostela, Madrid, Barcelona, Valencia, Málaga, Seville, Sevilla, Bilbao, Zaragoza, Palma de Mallorca",
  FI: "Helsinki, Espoo, Tampere, Turku, Oulu, Vantaa",
  FR: "Paris, Lyon, Marseille, Toulouse, Bordeaux, Lille, Nantes, Grenoble, Montpellier, Rennes, Strasbourg, Sophia Antipolis",
  GE: "Tbilisi, Batumi",
  GB: "London, Manchester, Edinburgh, Glasgow, Bristol, Leeds, Belfast, Oxford, Cardiff, Liverpool, Sheffield, Nottingham",
  GR: "Athens, Thessaloniki",
  HR: "Zagreb",
  HU: "Budapest",
  ID: "Jakarta",
  IE: "Dublin, Cork, Galway, Limerick",
  IL: "Tel Aviv, Tel Aviv-Yafo, Haifa, Jerusalem, Herzliya, Ramat Gan",
  IN: "Bangalore, Bengaluru, Mumbai, Delhi, New Delhi, Hyderabad, Chennai, Pune, Gurugram, Gurgaon, Noida, Kolkata",
  IS: "Reykjavik",
  IT: "Milan, Milano, Rome, Roma, Turin, Torino, Bologna, Florence, Firenze, Naples, Napoli, Trieste",
  JP: "Tokyo, Osaka, Kyoto",
  KE: "Nairobi",
  KR: "Seoul",
  LT: "Vilnius, Kaunas",
  LV: "Riga",
  MT: "Valletta",
  MX: "Santiago de Querétaro, Mexico City, Guadalajara, Monterrey",
  MY: "Kuala Lumpur",
  NG: "Lagos",
  NL: "Bergen op Zoom, Amsterdam, Rotterdam, The Hague, Den Haag, Utrecht, Eindhoven, Delft, Groningen, Enschede, Almere",
  NO: "Oslo, Bergen, Trondheim, Stavanger",
  NZ: "Auckland, Wellington",
  PH: "Manila",
  PL: "Warsaw, Warszawa, Krakow, Wrocław, Gdańsk, Poznań, Łódź, Katowice, Gdynia, Lublin, Szczecin",
  PT: "Lisbon, Lisboa, Porto, Braga, Coimbra, Aveiro",
  QA: "Doha",
  RO: "Bucharest, București, Cluj-Napoca, Cluj, Iași, Timișoara",
  RS: "Belgrade, Beograd, Novi Sad",
  SA: "Riyadh, Jeddah",
  SE: "Stockholm, Gothenburg, Göteborg, Malmö, Lund, Uppsala, Linköping",
  SI: "Ljubljana",
  SK: "Bratislava, Košice",
  TH: "Bangkok",
  TR: "Istanbul, Ankara, Izmir",
  TW: "Taipei",
  UA: "Kyiv, Kiev, Lviv, Kharkiv",
  US:
    "New York, New York City, NYC, Jersey City, San Francisco, SF, Los Angeles, San Diego, San Jose, Palo Alto, Mountain View, Menlo Park, Redwood City, Foster City, San Mateo, " +
    "South San Francisco, Sunnyvale, Santa Clara, Cupertino, Berkeley, Oakland, Santa Monica, Irvine, Seattle, Bellevue, Redmond, Portland, Boston, Chicago, " +
    "Austin, Dallas, Houston, San Antonio, Denver, Boulder, Atlanta, Miami, Tampa, Philadelphia, Pittsburgh, Washington DC, Raleigh, Durham, Charlotte, " +
    "Nashville, Minneapolis, Detroit, Phoenix, Salt Lake City, Las Vegas, St. Louis, Baltimore, Brooklyn, Manhattan",
  UY: "Montevideo",
  VN: "Ho Chi Minh City, Hanoi",
  ZA: "Cape Town, Johannesburg",
};

const EU = "AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK";
const EUROPE = `${EU} AD AL AX BA BY CH FO GB GG GI IM IS JE LI MC MD ME MK NO RS RU SJ SM TR UA VA XK`;
const MIDDLE_EAST = "AE BH EG IL IQ IR JO KW LB OM PS QA SA SY TR YE";
const AFRICA =
  "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD " +
  "TG TN TZ UG YT ZA ZM ZW";
const NORTH_AMERICA = "US CA MX";
const LATIN_AMERICA =
  "AG AR AW BB BO BQ BR BS BZ CL CO CR CU CW DM DO EC FK GD GF GP GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PR PY SR SV SX TC TT UY VC VE VG VI";
const OCEANIA = "AU FJ GU NC NZ PF PG SB TO VU WS";
const APAC = `${OCEANIA} AF BD BN BT CN HK ID IN JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN`;
const NORDICS = "DK FI IS NO SE AX FO";
const WORLD = COUNTRY_CODES.join(" ");

/** Regions and the countries that can be meant; when it is not sure that a country belongs to a region, it does. */
export const REGIONS: Record<string, string> = {
  "EU, European Union": EU,
  EEA: `${EU} IS LI NO`,
  "Europe, European": EUROPE,
  EMEA: `${EUROPE} ${MIDDLE_EAST} ${AFRICA}`,
  "Middle East": MIDDLE_EAST,
  MENA: `${MIDDLE_EAST} DZ LY MA TN`,
  Africa: AFRICA,
  "Americas, AMER, The Americas": `${NORTH_AMERICA} ${LATIN_AMERICA}`,
  "North America, NAMER": NORTH_AMERICA,
  "Latin America, LATAM, South America, Central America": LATIN_AMERICA,
  "APAC, Asia Pacific, APJ": APAC,
  "Asia, Southeast Asia": `${APAC} ${MIDDLE_EAST} AM AZ GE`,
  "Oceania, ANZ": OCEANIA,
  "Nordics, Nordic, Scandinavia": NORDICS,
  "Baltics, Baltic": "EE LT LV",
  DACH: "AT CH DE LI",
  Benelux: "BE LU NL",
  Iberia: "ES PT",
  "Global, Globally, Worldwide, World, Anywhere": WORLD,
};
