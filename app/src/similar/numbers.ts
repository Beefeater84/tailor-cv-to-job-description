// The numbers of years and of employees that a short passage names. Only those that count them: "founded in 2015, we are
// a team of 40 people" has 40 employees. In the languages of `language.ts` that vacancies are mostly written in.
import { fold } from "../../../vacancy-search/src/contract/index.ts";

/** From one to twelve, after `fold`. */
const NUMBER_WORDS = new Map(
  [
    "one two three four five six seven eight nine ten eleven twelve",
    "ein zwei drei vier funf sechs sieben acht neun zehn elf zwolf",
    "un deux trois quatre cinq six sept huit neuf dix onze douze",
    "un dos tres cuatro cinco seis siete ocho nueve diez once doce",
    "um dois tres quatro cinco seis sete oito nove dez onze doze",
    "un due tre quattro cinque sei sette otto nove dieci undici dodici",
    "een twee drie vier vijf zes zeven acht negen tien elf twaalf",
    "jeden dwa trzy cztery piec szesc siedem osiem dziewiec dziesiec jedenascie dwanascie",
  ].flatMap((list) => list.split(" ").map((word, i) => [word, i + 1] as const)),
);

/** "1,200", "1 200", "2.5", "10k", "five". */
const NUMBER = `(?:\\d{1,3}(?:[., '\\u2019]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d{1,2})?(?!\\d|[.,]\\d)|(?:${[...NUMBER_WORDS.keys()].join("|")})\\b)(?:k\\b)?`;
const START = "(?<![\\p{L}\\d]|\\d[.,/])";
/** Two numbers, as in "3-5", "between 3 and 5" and "one or two", with what can stand behind them. */
const COUNT = `${START}(?:(${NUMBER})\\s*\\+?\\s*(?:-|\\u2010|\\u2013|\\u2014|(?:to|and|or|bis|und|oder|a|et|ou|y|o|e|al|tot|en|of|do|i|lub)\\b)\\s*)?${START}(${NUMBER})(?:\\s*\\+)?`;
/** "5 (five) years", "five (5) years", "5 or more years", "5-year". */
const AFTER = "[)\\s-]*(?:\\(\\p{L}+\\)\\s*)?(?:(?:or more|and more|plus|full|oder mehr|und mehr|ou plus|o mas|ou mais|o piu|of meer|lub wiecej)\\s+)?";

const YEAR = "(?:years?|yrs?|yoe|jahre?n?|jahrige?\\p{L}*|anos?|ans|annees?|anni|anno|jaar|jaren|lat|lata|rok|roku)\\b";
const PEOPLE =
  "(?:employees?|people|persons?|staff|colleagues?|team[ -]?mates?|team[ -]?members?|members?|heads?|headcount|of us|strong|ftes?|mitarbeite\\p{L}*|beschaftigte\\p{L}*|kolleg\\p{L}*|personen|personas?|empleados?|empleadas?|trabajadore?s?|" +
  "personnes?|salaries?|employes?|collaborat\\p{L}*|colaborador\\p{L}*|pessoas?|funcionarios?|persone|dipendenti|addetti|medewerkers?|werknemers?|collega'?s|pracowni\\p{L}*|osob\\p{L}*)\\b";
const COMPANY = `(?:team|teams|workforce|company|crew|startup|belegschaft|unternehmen|equipo|equipe|equipa|empresa|squadra|azienda|bedrijf|zespol|${PEOPLE})`;
/** Words that end what a number counts: "10 countries and many employees". */
const OTHER = "(?:and|with|for|in|of|the|our|from|by|to|at|who|that|us|und|mit|fur|unser\\p{L}*|et|avec|pour|y|con|para|e|com|per|en|met|voor|i|z|dla)\\b";
const ABOUT = "(?:(?:about|around|approximately|roughly|nearly|almost|over|some|more than|currently|now|rund|etwa|ca\\.?|circa|uber|mehr als|environ|plus de|mas de|unos|cerca de|mais de|oltre|circa|ongeveer|meer dan|ponad|okolo|~|>)\\s*)?";

const pattern = (source: string): RegExp => new RegExp(source, "gu");
const YEARS = [
  pattern(`${COUNT}${AFTER}${YEAR}`),
  // "Years of experience: 3-5"
  pattern(`(?<!\\p{L})${YEAR}[^\\d.,;:]{0,30}[:=]\\s*${ABOUT}${COUNT}(?!\\s*[\\p{L}%])`),
];
const EMPLOYEES = [
  pattern(`${COUNT}${AFTER}(?:(?!${OTHER}|${YEAR})\\p{L}+[\\s-]+){0,2}${PEOPLE}`),
  // "a team of 40", "Employees: 500", "company size 51-200"
  pattern(`(?<!\\p{L})(?:${COMPANY}\\s*(?:[:=]|(?:of|is|von|aus|de|di|da|van|z)\\b)|(?:company size|headcount|employees)\\s)\\s*${ABOUT}${COUNT}(?![\\d%/]|${AFTER}(?:${YEAR}|months?\\b|days?\\b|hours?\\b))`),
];

function valueOf(number: string): number {
  const word = NUMBER_WORDS.get(number);
  if (word !== undefined) return word;
  const [, digits = "", thousands] = /^(.*?)(k?)$/.exec(number)!;
  const isDecimal = /^\d+[.,]\d{1,2}$/.test(digits);
  return Number(isDecimal ? digits.replace(",", ".") : digits.replace(/\D/g, "")) * (thousands ? 1000 : 1);
}

function countsIn(quote: string, patterns: RegExp[]): number[] {
  const text = fold(quote)
    .replace(/\b24\s*[/x]\s*7(?:\s*\/\s*365)?\b/g, ";")
    // The year in which something began counts nothing: "Since 2015 people trust us".
    .replace(/\b(?:in|since|founded|seit|depuis|en|desde|dal|nel|sinds|od|w|em)\s+(?:19|20)\d\d\b/g, ";");
  const found = patterns.flatMap((each) => [...text.matchAll(each)]).sort((a, b) => a.index - b.index);
  const values = found.flatMap(([, first, last]) => {
    const [from, to] = [first === undefined ? null : valueOf(first), valueOf(last!)];
    return from !== null && from < to ? [from, to] : [to];
  });
  return [...new Set(values)];
}

export const yearsIn = (quote: string): number[] => countsIn(quote, YEARS);
export const employeesIn = (quote: string): number[] => countsIn(quote, EMPLOYEES);
