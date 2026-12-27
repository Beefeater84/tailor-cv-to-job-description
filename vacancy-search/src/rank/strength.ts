// How strongly a text asks for the skills it names. Only simple and sure signs count: what is not sure is a plain mention.

/**
 * must_have: the text insists on it, by its own words or by a heading such as "Must have". required: it only stands in a
 * list of requirements, which often names more than anybody has. nice_to_have: the text says that it is not needed.
 */
export type Strength = "must_have" | "required" | "mentioned" | "nice_to_have";

/** A place in the text that names a skill. */
interface Span {
  start: number;
  end: number;
}

export interface Mention {
  /** Null: the sentence is about the company, its investors or its customers, and asks for nothing. */
  strength: Strength | null;
  /** Numbers of the other spans of which one is enough: "Python, Java or Go". */
  alternatives: number[];
}

type Section = "must" | "required" | "nice" | null;

// The patterns read the text in lower case: ignoring the case in the patterns is several times slower.

const NICE_HEADING =
  /^(?:\W*)(?:(?:some\s+)?(?:nice|good|great)[ -]to[ -]haves?|bonus(?:\s+(?:points?|skills?|if))?|(?:strong\s+)?plus(?:es)?\b|preferred|desirable|desired|advantageous|optional|ideally|it(?:'|\u2019)s a plus|what (?:will|would|makes?) (?:make )?you stand out|(?:it(?:'|\u2019)s |it is )?(?:a |an )?(?:big |huge |strong )?(?:bonus|plus|advantage)(?: if\b.*)?\W*$|even better|experience that would be a plus|extra (?:points|credit)|von vorteil|w(?:\u00fc|ue)nschenswert|(?:das )?w(?:\u00e4|ae)re (?:toll|sch(?:\u00f6|oe)n)|idealerweise|atouts?|deseable|mile widziane)/u;
const MUST_HEADING = /^(?:\W*)(?:(?:the\s+)?must[ -]haves?|(?:minimum|basic|required|essential|mandatory)\s+(?:\w+\s+)?(?:qualifications?|requirements?|skills?|experience)|required|requirements that must)/u;
const REQUIRED_HEADING =
  /^(?:\W*)(?:(?:(?:job|key|technical|core|main|your|our|the|role|position|candidate)\s+)*(?:requirements?|qualifications?)\b|what (?:you(?:'|\u2019)?(?:ll)?|you will) (?:need|bring)|what we(?:'|\u2019)?(?:re| are)? (?:looking for|expect)|you (?:may|might|could|will|(?:'|\u2019)ll) be a (?:good|great|strong) (?:fit|match)|we(?:'|\u2019)?(?:re| are) looking for(?: someone)?\b|(?:the )?qualifications you|who (?:you are|we(?:'|\u2019)?(?:re| are) looking for)|about you\b|(?:your|the) (?:profile|background|skills)|(?:technical |key )?skills\b|(?:skills|experience) (?:and|&)|you (?:have|bring)\b\W*$|(?:dein|ihr|das) profil|anforderungen|(?:das|was) (?:bringst du|du) mit|profil recherch|requisitos|wymagania)/u;
const OTHER_HEADING =
  /^(?:\W*)(?:(?:key |your |main |the |our |job )*(?:responsibilit|tasks|duties|role|mission|benefits|perks|offer|stack|tech stack|team|company|location|salary|compensation|process|project)|what (?:you(?:'|\u2019)?(?:ll)?|you will|we) (?:do|be|build|own|work|offer|get|learn)|(?:in this role|as an?\b)|about\b|why\b|how (?:we|to)|we (?:also )?offer|life at|join|diversity|equal|deine aufgaben|ihre aufgaben|wir bieten|additional information)/u;

/** In lower case, but as it is when that moves the places: a few letters get longer. */
function lowerOf(text: string): string {
  const lower = text.toLowerCase();
  return lower.length === text.length ? lower : text;
}

/** Each place where a pattern with the flag "g" matches; `matchAll` copies the pattern each time. */
function placesOf(pattern: RegExp, text: string): Span[] {
  const places: Span[] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) places.push({ start: match.index, end: pattern.lastIndex });
  return places;
}

/** A line this short can be a heading. */
const HEADING_LENGTH = 80;

/** "Life At Acorn": every longer word with a capital letter. "Good knowledge of data" is an item of a list. */
function isTitled(line: string): boolean {
  if (/[.,;]\s*$/.test(line)) return false;
  const long = line.match(/[\p{L}\u2019']{4,}/gu) ?? [];
  return long.length >= 2 && long.every((word) => /^\p{Lu}/u.test(word));
}

/** What a line says about itself or about the lines after it; undefined: it is no heading. `current`: the section so far. */
function headingOf(line: string, current: Section): { section: Section; isOnlyThisLine: boolean } | undefined {
  const colon = line.indexOf(":");
  const hasMore = colon > 0 && colon < line.trimEnd().length - 1;
  if ((hasMore ? colon : line.length) > HEADING_LENGTH) return undefined;
  const isMarked = hasMore || /:\s*$/.test(line) || /^\s*#/.test(line);
  // An item of a list is no heading: "- Required to travel".
  if (!isMarked && /^\s*[-\u2022+]\s/.test(line)) return undefined;
  const head = lowerOf(hasMore ? line.slice(0, colon) : line);
  // And neither is a sentence: "Preferred tools are Go and Rust."
  if (!/[.!]\s*$/.test(head) && (isMarked || head.trim().split(/\s+/).length <= 8)) {
    const section = NICE_HEADING.test(head) ? "nice" : MUST_HEADING.test(head) ? "must" : REQUIRED_HEADING.test(head) ? "required" : null;
    if (section) return { section, isOnlyThisLine: hasMore };
  }
  // Another heading only ends a list, so without one there is nothing to look for.
  if (hasMore || current === null) return undefined;
  return isMarked || OTHER_HEADING.test(head) || isTitled(line) ? { section: null, isOnlyThisLine: false } : undefined;
}

interface Sentence extends Span {
  section: Section;
}

const SENTENCE_END = /[!?;](?=\s)|(?<!\b(?:e\.g|i\.e|etc|incl|vs|z\.B|bzw))\.(?=\s+[\p{Lu}\d"\u201c(])/gu;

/** The sentences, with the section they stand in; those without a skill are not looked for. */
function sentencesOf(text: string, spans: Span[]): Sentence[] {
  const sentences: Sentence[] = [];
  let section: Section = null;
  let next = 0;
  for (let start = 0; start < text.length && next < spans.length; ) {
    const lineEnd = text.indexOf("\n", start);
    const end = lineEnd < 0 ? text.length : lineEnd;
    const line = text.slice(start, end);
    const heading: ReturnType<typeof headingOf> = line.length <= HEADING_LENGTH || line.lastIndexOf(":", HEADING_LENGTH) > 0 ? headingOf(line, section) : undefined;
    if (heading && !heading.isOnlyThisLine) section = heading.section;
    const own = heading ? heading.section : section;
    if (spans[next]!.start < end) {
      let from = start;
      for (const place of placesOf(SENTENCE_END, line)) {
        sentences.push({ start: from, end: start + place.start, section: own });
        from = start + place.end;
      }
      sentences.push({ start: from, end, section: own });
      while (next < spans.length && spans[next]!.start < end) next++;
    }
    start = end + 1;
  }
  return sentences;
}

const ABOUT_COMPANY =
  /\b(?:backed by|our (?:investors|backers)|investors (?:include|such as|like)|(?:led|strategic|series [a-e]) (?:investment|funding|round)|(?:customers|clients|partners|brands) (?:include|including|such as|like)|trusted by|(?:co-?)?founded (?:by|in)|co-?(?:founders?|ceos?|ctos?)|(?:ceo|cto|founders?) (?:of|at)|former (?:employees|engineers|founders|leaders|executives)|(?:formerly|previously),? (?:at|of|he|she|they)|alumni (?:of|from))(?!\p{L})/u;
/** Then the sentence asks for something after all: "You have worked for clients such as ...". */
const ABOUT_CANDIDATE = /\b(?:you|your|experience|knowledge|skills?|proficien\p{L}*|required)(?!\p{L})/u;

const YEARS = String.raw`(?:\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|zwei|drei|vier|f\u00fcnf)\s*\+?\s*(?:(?:-|\u2013|to|bis)\s*\d{1,2}\s*\+?\s*)?(?:or more |plus )?(?:years?|yrs|jahren?|ans|a\u00f1os|lat)(?!\p{L})`;
const MUST_SIGN = new RegExp(
  String.raw`\b(?:${YEARS}|expert(?= (?:in|at|with|level|knowledge)\b)|(?:very )?(?:strong|deep|solid|excellent|advanced|extensive|proven|in-depth|substantial)(?!\p{L})|expertise|proficien(?:t|cy)|mastery|must (?:have|know|be)|fundierte|sehr gute|flie\u00dfend)`,
  "gu",
);
/** Outside a list of requirements a sign needs one of these: "advanced machine learning" can be what the company does. */
const OF_CANDIDATE = /\b(?:experience|knowledge|skills?|proficien\p{L}*|expertise|must|years?|erfahrung|kenntnisse|jahren?)(?!\p{L})/u;
/** Sure only in a list of requirements: a text about the company or the work uses these words too. */
const HANDS_ON = /\b(?:hands-on|practical|professional|production|commercial|praktische)(?!\p{L})[^.]{0,30}?(?:experience|erfahrung)(?!\p{L})/gu;
/** Then the plus is another thing: "Python, German is a plus", "Python (pytest preferred)". */
const OTHER_THING = /[,(](?!\s*(?:or|oder)\b)\s*[^\s,()]|\bbut\b/u;
/** Between a sign and a skill these say that the skill is an example, or that the sign is of something else. */
const WEAKENED =
  /\b(?:such as|e\.g|for example|for instance|including|includes?|like|incl|familiar\p{L}*|exposure|basic|some|understanding|interest\p{L}*|willing\p{L}*|curio\p{L}*|learn|z\.b|wie|etc|even if|not yet|we|our|communicat\p{L}*|collaborat\p{L}*)(?!\p{L})|\((?![^()]*\))/u;
const MUST_DISTANCE = 100;
const MUST_AFTER = new RegExp(String.raw`^\W{0,3}(?:(?:experience|skills?|knowledge)\W{1,3})?(?:(?:is|are|ist|sind)\s+)?(?:(?:strictly |absolutely )?(?:required|mandatory|essential|a must|must[ -]have|erforderlich|zwingend|(?:ein )?muss)(?!\p{L})|(?:[(:\u2013-]\s*)?(?:at least |min\.? |mindestens )?${YEARS})`, "u");

const NICE_BEFORE = /\b(?:ideally|preferably|nice[ -]to[ -]have|good to have|bonus(?: points?)?(?: if| for)?|desirable|optional(?:ly)?|idealerweise|gerne|w\u00fcnschenswert|(?:big |huge )?plus if|even better if)(?!\p{L})/gu;
const NICE_AFTER =
  /\b(?:(?:plus|bonus|advantage|asset)(?<=\b(?:a|an|as|is|are|big|strong|huge|definite|real|considered)\s+(?:\p{L}+\s+)?\p{L}+)|nice[ -]to[ -]have|good to have|preferred|desirable|beneficial|advantageous|optional|not (?:required|necessary|a must)|von vorteil|w\u00fcnschenswert|pluspunkt|un plus)(?!\p{L})/gu;

/** A quick look: a sentence without any of these needs no search for the signs above. */
const MAYBE_NICE = /plus|bonus|advantage|asset|nice|good to|prefer|desirable|beneficial|optional|ideal|even better|not (?:required|nec|a must)|vorteil|gerne|w\u00fcnschenswert/u;

const ASKS = /\b(?:experience|knowledge|skills?|background|hands-on|worked|built|shipped|written|erfahrung|kenntnisse|exp\u00e9rience|experiencia)(?!\p{L})/u;
/** A sentence with more skills is a list of a stack. */
const LIST_LENGTH = 5;
const SHORT_ITEM = 40;

const OR_GAP = /^\)?\s*,?\s*(?:and\/or|or|oder|ou|lub)\s+\(?$/iu;
const COMMA_GAP = /^\s*,\s*$/;
/** "Java or another compiled language": the skill is only one way to meet it. */
const OPEN_END = /^\)?(?:\s*,)?\s*(?:or|oder)\s+(?:an(?:other|y)?|(?:a |an )?(?:other|similar|equivalent|comparable)|the like|\u00e4hnliche\p{L}*|vergleichbare\p{L}*)(?!\p{L})/u;

/** For each span, the numbers of the others it is an alternative to. `from` and `to`: the spans of one sentence. */
function markAlternatives(text: string, spans: Span[], from: number, to: number, mentions: Mention[]): void {
  for (let first = from; first < to; ) {
    let last = first;
    let isChoice = false;
    for (; last + 1 < to; last++) {
      const gap = text.slice(spans[last]!.end, spans[last + 1]!.start);
      if (OR_GAP.test(gap)) isChoice = true;
      else if (!COMMA_GAP.test(gap)) break;
    }
    if (isChoice) for (let i = first; i <= last; i++) for (let other = first; other <= last; other++) if (other !== i) mentions[i]!.alternatives.push(other);
    first = last + 1;
  }
}

/** The strength of each mention; `spans` in the order of the text. */
export function mentionsIn(text: string, spans: Span[]): Mention[] {
  const mentions = spans.map((): Mention => ({ strength: "mentioned", alternatives: [] }));
  let from = 0;
  for (const { start, end, section } of sentencesOf(text, spans)) {
    let to = from;
    while (to < spans.length && spans[to]!.start < end) to++;
    if (to === from) continue;
    const sentence = lowerOf(text.slice(start, end));
    if (section === null && !ABOUT_CANDIDATE.test(sentence) && ABOUT_COMPANY.test(sentence)) {
      for (let i = from; i < to; i++) mentions[i]!.strength = null;
      from = to;
      continue;
    }
    if (to - from > 1) markAlternatives(text, spans, from, to, mentions);

    const isRequired = section === "must" || section === "required";
    const found = section === "nice" || (!isRequired && !OF_CANDIDATE.test(sentence)) ? [] : [...placesOf(MUST_SIGN, sentence), ...(isRequired ? placesOf(HANDS_ON, sentence) : [])];
    const signs = found.map((sign) => start + sign.end);
    const isMaybeNice = section !== "nice" && MAYBE_NICE.test(sentence);
    const niceFrom = (isMaybeNice ? placesOf(NICE_BEFORE, sentence) : []).map((sign) => start + sign.start);
    const niceAfter = (isMaybeNice ? placesOf(NICE_AFTER, sentence) : []).map((sign) => start + sign.start);
    const asks = isRequired && (sentence.length <= SHORT_ITEM || ASKS.test(sentence)) && to - from <= LIST_LENGTH;
    for (let i = from; i < to; i++) {
      const { start: at, end: after } = spans[i]!;
      const mention = mentions[i]!;
      if (section === "nice" || niceFrom.some((nice) => nice < at)) {
        mention.strength = "nice_to_have";
        continue;
      }
      const sign = Math.max(...signs.filter((each) => each <= at));
      const isOpen = OPEN_END.test(sentence.slice(after - start, after - start + 40));
      const bySign = (at - sign <= MUST_DISTANCE && !WEAKENED.test(sentence.slice(sign - start, at - start))) || MUST_AFTER.test(sentence.slice(after - start, after - start + 50));
      if (isOpen) continue;
      if (bySign) mention.strength = "must_have";
      else if (asks && !WEAKENED.test(sentence.slice(0, at - start))) mention.strength = section === "must" ? "must_have" : "required";
    }
    // "Go, Rust or C++ is a plus" is about the last skill before it and the list it ends.
    for (const nice of niceAfter) {
      let i = to - 1;
      while (i >= from && spans[i]!.end > nice) i--;
      if (i < from) continue;
      const between = sentence.slice(spans[i]!.end - start, nice - start);
      if (OTHER_THING.test(between) || MUST_AFTER.test(between)) continue;
      mentions[i]!.strength = "nice_to_have";
      for (; i > from; i--) {
        const gap = text.slice(spans[i - 1]!.end, spans[i]!.start);
        if (!OR_GAP.test(gap) && !COMMA_GAP.test(gap) && !/^\s*(?:and|und|\/)\s*$/i.test(gap)) break;
        mentions[i - 1]!.strength = "nice_to_have";
      }
    }
    from = to;
  }
  return mentions;
}
