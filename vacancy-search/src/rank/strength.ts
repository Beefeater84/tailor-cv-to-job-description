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

/** The spans from the first to the last number, of which one is enough: "Python, Java or Go". */
export interface Choice {
  first: number;
  last: number;
  /** Only written with "/": "Java/Kotlin" is a choice, "Python/FastAPI" is a stack. */
  isSlashed: boolean;
}

export interface Mention {
  /** Null: it is an investor, a customer or an earlier employer, and nothing the text asks for. */
  strength: Strength | null;
  /** The same object for all mentions of one choice. */
  choice: Choice | null;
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
  if (current === null) return undefined;
  if (hasMore) return OTHER_HEADING.test(head) ? { section: null, isOnlyThisLine: true } : undefined;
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
    let own = heading ? heading.section : section;
    if (spans[next]!.start < end) {
      let from = start;
      for (const sentenceEnd of [...placesOf(SENTENCE_END, line), { start: line.length, end: line.length }]) {
        // "Must have: Python. Nice to have: Go." has two headings in one line.
        if (from > start) {
          const sentence = text.slice(from, start + sentenceEnd.start);
          if (sentence.slice(0, HEADING_LENGTH).includes(":")) own = (headingOf(sentence, own) ?? { section: own }).section;
        }
        sentences.push({ start: from, end: start + sentenceEnd.start, section: own });
        from = start + sentenceEnd.end;
      }
      while (next < spans.length && spans[next]!.start < end) next++;
    }
    start = end + 1;
  }
  return sentences;
}

/** What follows is the name of an investor, a customer or an earlier employer. */
const OF_COMPANY =
  /\b(?:backed by|(?:investors|backers|customers|clients|partners|brands) (?:include|including|such as|like|are)|trusted by|(?:co-?)?founded by|(?:co-?)?(?:ceo|cto|founders?) (?:of|at)|former (?:employees|engineers|founders|leaders|executives) (?:of|at|from)|(?:formerly|previously),? (?:at|of)|alumni (?:of|from))(?!\p{L})/gu;
/** Between such a sign and a name there are only other names and these words. */
const ONLY_NAMES = /^(?:[\s,:]*(?:top|leading|global|the|some|many|of|like|such|as|and|or|by|including|investors|companies|brands|customers|clients|world(?:['\u2019]s)?|biggest|largest|\p{Lu}[\p{L}\p{N}.'\u2019-]*|&)(?=[\s,:]))*[\s,:]*$/u;
const INVESTMENT_AFTER = /^['\u2019]s (?:\p{L}+ ){0,2}(?:investment|funding)(?!\p{L})/u;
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

const NICE_BEFORE = /\b(?:(?:plus|bonus|bonus points|advantage|preferred|desirable|optional|(?:nice|good)[ -]to[ -]have|von vorteil|w\u00fcnschenswert)(?=\s*:)|(?<=^\W*)(?:nice|good)[ -]to[ -]have|ideally|preferably|optionally|bonus(?: points?)? (?:if|for)|idealerweise|gerne|(?:big |huge )?plus if|even better if)(?!\p{L})/gu;
/** Not with a colon: that speaks of what follows. */
const NICE_AFTER =
  /\b(?:(?:plus|bonus|advantage|asset)(?<=\b(?:a|an|as|is|are|big|strong|huge|definite|real|considered)\s+(?:\p{L}+\s+)?\p{L}+)|nice[ -]to[ -]have|good to have|preferred|desirable|beneficial|advantageous|optional|not (?:required|necessary|a must)|von vorteil|w\u00fcnschenswert|pluspunkt|un plus)(?!\p{L})(?!\s*:)/gu;

/** A quick look: a sentence without any of these needs no search for the signs above. */
const MAYBE_NICE = /plus|bonus|advantage|asset|nice|good to|prefer|desirable|beneficial|optional|ideal|even better|not (?:required|nec|a must)|vorteil|gerne|w\u00fcnschenswert/u;

const ASKS = /\b(?:experience|knowledge|skills?|background|hands-on|worked|built|shipped|written|erfahrung|kenntnisse|exp\u00e9rience|experiencia)(?!\p{L})/u;
/** A sentence with more skills is a list of a stack. */
const LIST_LENGTH = 5;
const SHORT_ITEM = 40;

const OR_GAP = /^\)?\s*,?\s*(?:and\/or|or|oder|ou|lub)\s+\(?$/iu;
const AND_GAP = /^\)?\s*,?\s*(?:and|und|&|et)\s+\(?$/iu;
const COMMA_GAP = /^\s*,\s*$/;
const SLASH_GAP = /^\s?\/\s?$/;
/** Longer than any gap in a list. */
const GAP_LENGTH = 20;
/** "One or more of Python, Java and Go", "at least one language (Python, Java)". */
const CHOICE_BEFORE =
  /\b(?:(?:one|any)(?: or (?:more|several))? of(?! (?:our|your|its|their|the (?!following)))|(?:at least one|one or (?:more|several))|either|(?:mindestens )?einer? der folgenden|mindestens eine\p{L}*)(?!\p{L})[^.;,]*$/u;
/** A quick look, as with `MAYBE_NICE`. */
const MAYBE_CHOICE = /\b(?:one|any of|either|eine)/u;
const CHOICE_DISTANCE = 70;
/** "Java or another compiled language": the skill is only one way to meet it. */
const OPEN_END = /^\)?(?:\s*,)?\s*(?:or|oder)\s+(?:an(?:other|y)?|(?:a |an )?(?:other|similar|equivalent|comparable)|the like|\u00e4hnliche\p{L}*|vergleichbare\p{L}*)(?!\p{L})/u;

/** The text between two spans; null when it is too long for a list. */
function gapAfter(text: string, spans: Span[], i: number): string | null {
  const { end } = spans[i]!;
  const next = spans[i + 1]!.start;
  return next - end > GAP_LENGTH ? null : text.slice(end, next);
}

/** Finds the choices among the spans `from` to `to` of one sentence. */
function markChoices(text: string, sentence: string, spans: Span[], from: number, to: number, start: number, mentions: Mention[]): void {
  const isMaybeOffered = MAYBE_CHOICE.test(sentence);
  const mark = (first: number, last: number, isSlashed: boolean): void => {
    const choice = { first, last, isSlashed };
    for (let i = first; i <= last; i++) mentions[i]!.choice = choice;
  };
  for (let first = from; first < to; ) {
    const at = spans[first]!.start;
    const isOffered = isMaybeOffered && first + 1 < to && CHOICE_BEFORE.test(sentence.slice(Math.max(0, at - start - CHOICE_DISTANCE), at - start));
    let last = first;
    let isChoice = isOffered;
    let slashFrom: number | null = null;
    const endSlashes = (): void => {
      if (slashFrom !== null) mark(slashFrom, last, true);
      slashFrom = null;
    };
    for (; last + 1 < to; last++) {
      const gap = gapAfter(text, spans, last);
      if (gap !== null && SLASH_GAP.test(gap)) {
        slashFrom ??= last;
        continue;
      }
      endSlashes();
      if (gap === null) break;
      if (OR_GAP.test(gap)) isChoice = true;
      else if (!COMMA_GAP.test(gap) && !(isOffered && AND_GAP.test(gap))) break;
    }
    endSlashes();
    if (isChoice) mark(first, last, false);
    first = last + 1;
  }
}

/** Leaves out the names that directly follow a sign of the company: "backed by X and Y". */
function dropCompanies(text: string, sentence: string, spans: Span[], from: number, to: number, start: number, mentions: Mention[]): void {
  let i = from;
  for (const sign of placesOf(OF_COMPANY, sentence)) {
    while (i < to && spans[i]!.start < start + sign.end) i++;
    for (let after = start + sign.end; i < to; i++) {
      const { start: at, end } = spans[i]!;
      if (at - after > 200 || !ONLY_NAMES.test(text.slice(after, at))) break;
      mentions[i]!.strength = null;
      after = end;
    }
  }
  for (i = from; i < to; i++) if (INVESTMENT_AFTER.test(text.slice(spans[i]!.end, spans[i]!.end + 60))) mentions[i]!.strength = null;
}

/** Where a sign such as "ideally" ends: "(nice to have: Django)" says nothing about what stands behind it. */
function niceEnd(sentence: string, at: number): number {
  const isInside = /\(\s*$/.test(sentence.slice(Math.max(0, at - 3), at));
  const end = isInside ? sentence.indexOf(")", at) : -1;
  return end < 0 ? sentence.length : end;
}

/** The strength of each mention; `spans` in the order of the text. */
export function mentionsIn(text: string, spans: Span[]): Mention[] {
  const mentions = spans.map((): Mention => ({ strength: "mentioned", choice: null }));
  let from = 0;
  for (const { start, end, section } of sentencesOf(text, spans)) {
    let to = from;
    while (to < spans.length && spans[to]!.start < end) to++;
    if (to === from) continue;
    const sentence = lowerOf(text.slice(start, end));
    if (section === null && !ABOUT_CANDIDATE.test(sentence)) dropCompanies(text, sentence, spans, from, to, start, mentions);
    if (to - from > 1) markChoices(text, sentence, spans, from, to, start, mentions);

    const isRequired = section === "must" || section === "required";
    const found = section === "nice" || (!isRequired && !OF_CANDIDATE.test(sentence)) ? [] : [...placesOf(MUST_SIGN, sentence), ...(isRequired ? placesOf(HANDS_ON, sentence) : [])];
    const signs = found.map((sign) => start + sign.end).sort((a, b) => a - b);
    const isMaybeNice = section !== "nice" && MAYBE_NICE.test(sentence);
    const nice = (isMaybeNice ? placesOf(NICE_BEFORE, sentence) : []).map((sign) => ({ from: start + sign.start, to: start + niceEnd(sentence, sign.start) }));
    const niceAfter = isMaybeNice ? placesOf(NICE_AFTER, sentence) : [];
    const asks = isRequired && to - from <= LIST_LENGTH && (sentence.length <= SHORT_ITEM || ASKS.test(sentence));
    /** Mentions with a must-have sign of their own, and not of one before them in a list. */
    const own = new Set<number>();
    let nextSign = 0;
    let nextNice = 0;
    let niceFrom = -1;
    let niceTo = -1;
    for (let i = from; i < to; i++) {
      const { start: at, end: after } = spans[i]!;
      const mention = mentions[i]!;
      while (nextSign < signs.length && signs[nextSign]! <= at) nextSign++;
      for (; nextNice < nice.length && nice[nextNice]!.from < at; nextNice++) {
        niceFrom = nice[nextNice]!.from;
        niceTo = Math.max(niceTo, nice[nextNice]!.to);
      }
      if (mention.strength === null) continue;
      if (section === "nice") {
        mention.strength = "nice_to_have";
        continue;
      }
      const isNice = at < niceTo;
      const sign = signs[nextSign - 1] ?? -Infinity;
      const isBefore = at - sign <= MUST_DISTANCE && !WEAKENED.test(sentence.slice(sign - start, at - start));
      const isAfter = MUST_AFTER.test(sentence.slice(after - start, after - start + 60));
      if (isAfter || (isBefore && sign > niceFrom && (i === from || spans[i - 1]!.end <= sign))) own.add(i);
      if (isNice && !own.has(i)) mention.strength = "nice_to_have";
      else if (OPEN_END.test(sentence.slice(after - start, after - start + 40))) continue;
      else if (isBefore || isAfter) mention.strength = "must_have";
      else if (asks && !WEAKENED.test(sentence.slice(0, at - start))) mention.strength = section === "must" ? "must_have" : "required";
    }

    // "Go, Rust or C++ is a plus" is about the last skill before it, and about the list when it surely is one.
    let i = from;
    for (const sign of niceAfter) {
      while (i < to && spans[i]!.end <= start + sign.start) i++;
      const last = i - 1;
      if (last < from || start + sign.start - spans[last]!.end > MUST_DISTANCE) continue;
      const between = sentence.slice(spans[last]!.end - start, sign.start);
      if (mentions[last]!.strength === "nice_to_have" || OTHER_THING.test(between) || MUST_AFTER.test(between)) continue;
      lower(last);
      let isList = /\b(?:are|sind)\b/.test(between);
      for (let n = last - 1; n >= from && !own.has(n); n--) {
        const gap = gapAfter(text, spans, n);
        if (gap === null) break;
        const isComma = COMMA_GAP.test(gap);
        if (!isComma && !OR_GAP.test(gap) && !AND_GAP.test(gap) && !SLASH_GAP.test(gap)) break;
        // "5+ years with Python, Kubernetes is a plus" is no list.
        if (isComma && !isList) break;
        isList = true;
        lower(n);
      }
    }
    from = to;
  }
  return mentions;

  function lower(i: number): void {
    if (mentions[i]!.strength !== null) mentions[i]!.strength = "nice_to_have";
  }
}
