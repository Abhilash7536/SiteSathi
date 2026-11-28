export type DeliveryDraft = {
  supplier: string;
  expected: number;
  received: number;
  damaged: number;
};

export type VoiceIntent =
  | { kind: "delivery"; draft: DeliveryDraft }
  | { kind: "confirm" }
  | { kind: "reminder"; title: string; dueAt: string }
  | { kind: "unknown" };

const unknown = { kind: "unknown" } as const;
const values = new Map<string, number>();
const units = [
  "zero shunya शून्य", "one ek एक", "two do दो", "three teen तीन", "four char chaar चार",
  "five panch paanch पांच पाँच", "six chhe छह छः", "seven saat सात", "eight aath आठ", "nine nau नौ",
  "ten das दस", "eleven gyarah ग्यारह", "twelve barah बारह", "thirteen terah तेरह", "fourteen chaudah चौदह",
  "fifteen pandrah पंद्रह", "sixteen solah सोलह", "seventeen satrah सत्रह", "eighteen atharah अठारह",
  "nineteen unnis उन्नीस",
];
function register(n: number, aliases: string) {
  for (const alias of aliases.split(" ")) values.set(alias, n);
}
units.forEach((aliases, n) => register(n, aliases));
["twenty bees बीस", "thirty tees तीस", "forty chalis चालीस", "fifty pachas पचास",
  "sixty saath साठ", "seventy sattar सत्तर", "eighty assi अस्सी", "ninety nabbe नब्बे"]
  .forEach((aliases, i) => register((i + 2) * 10, aliases));
register(25, "pachis pachchis पच्चीस");
register(92, "baanve banve baanave बानवे बानबे");
register(95, "pachaanve pachanve panchanve पचानवे पंचानवे");

export function normalizeNumbers(input: string) {
  const digits = input.replace(/[०-९]/gu, ch => String(ch.charCodeAt(0) - 0x966))
    .replace(/(?<=[a-z])-(?=[a-z])/gi, " ").replace(/\b(hundred) and /gi, "$1 ");
  const tokens = digits.split(/(\s+|[^\p{L}\p{M}\p{N}]+)/u).filter(Boolean);
  let result = "";
  for (let i = 0; i < tokens.length; i++) {
    const word = tokens[i].toLowerCase();
    const scale = /^(hundred|sau|सौ)$/u;
    const value = values.get(word);
    if (value === undefined && !scale.test(word)) { result += tokens[i]; continue; }
    if (word === "do" && (/(?:kar|कर)\s+$/iu.test(result) || /^(?:we|you|they|i|not)$/iu.test(tokens[i+2]??""))) { result += word; continue; }
    let number = value ?? 100;
    const next = () => /^\s+$/.test(tokens[i + 1] ?? "") ? (tokens[i + 2] ?? "").toLowerCase() : "";
    if (value !== undefined && scale.test(next())) { number *= 100; i += 2; }
    if (number >= 100 && values.has(next())) { number += values.get(next())!; i += 2; }
    const unit = values.get(next());
    if (number % 100 >= 20 && number % 10 === 0 && unit !== undefined && unit < 10) { number += unit; i += 2; }
    result += number;
  }
  return result.trim().replace(/\s+/gu, " ");
}

export const weekdays = [
  "sunday|ravivar|रविवार", "monday|somvar|somvaar|सोमवार", "tuesday|mangalvar|मंगलवार",
  "wednesday|budhvar|बुधवार", "thursday|guruwar|guruvar|गुरुवार", "friday|shukravar|शुक्रवार",
  "saturday|shanivar|शनिवार",
];
const reminderWords = /(?:remind me(?: to)?|set (?:a )?reminder(?: to)?|yaad dila(?:na| dena|o)|याद दिला(?:ना| देना|ओ))/iu;
const dayPart = /(?:subah|सुबह|morning|shaam|sham|शाम|evening|night|raat|रात|afternoon|दोपहर)/iu;

function reminder(text: string, now: Date): VoiceIntent {
  const dayPattern = new RegExp(weekdays.join("|") + "|tomorrow|kal|कल|today|aaj|आज", "iu");
  const day = text.match(dayPattern)?.[0];
  const clock = text.match(/(?<![\d:])(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|baje|बजे)?(?![\d:])/iu);
  if (!day || !clock || !Number.isFinite(now.getTime())) return unknown;
  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? 0);
  const part = text.match(dayPart)?.[0] ?? "";
  const meridiem = clock[3]?.[0].toLowerCase();
  if (minute > 59 || hour > 23 || ((part || meridiem === "a" || meridiem === "p") && (hour < 1 || hour > 12))) return unknown;
  if (meridiem === "p" || /shaam|sham|शाम|evening|night|raat|रात|afternoon|दोपहर/iu.test(part)) hour = hour % 12 + 12;
  else if (meridiem === "a" || part) hour %= 12;

  const istOffset = 330 * 60_000;
  const local = new Date(now.getTime() + istOffset);
  const weekday = weekdays.findIndex(names => new RegExp("^(" + names + ")$", "iu").test(day));
  const offset = weekday >= 0 ? (weekday - local.getUTCDay() + 7) % 7 : /today|aaj|आज/iu.test(day) ? 0 : 1;
  let due = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + offset, hour, minute) - istOffset;
  if (due <= now.getTime() && weekday >= 0) due += 7 * 86_400_000;
  if (due <= now.getTime()) return unknown;
  const title = text.replace(reminderWords, " ").replace(dayPattern, " ").replace(dayPart, " ")
    .replace(clock[0], " ").replace(/\b(on|at|in the)\s*(?=\s|$)/giu, " ")
    .replace(/^[\s,.:।]*(?:to\s+)?|[\s,.:।]+$/giu, "").replace(/\s+/gu, " ");
  return title ? { kind: "reminder", title, dueAt: new Date(due).toISOString() } : unknown;
}

type Quantity = "expected" | "received" | "damaged";
const labels: Record<Quantity, RegExp> = {
  expected: /expected|ordered|aane (?:the|they)|आने थे|मंगाए|मंगाये/iu,
  received: /received|delivered|arrived|aaye|aae|mile|आए|आये|मिले/iu,
  damaged: /damaged|broken|kharab|toote|खराब|क्षतिग्रस्त|टूटे|डैमेज/iu,
};

export function interpret(input: string, draft: DeliveryDraft | null, now = new Date()): VoiceIntent {
  if (typeof input !== "string" || !input.trim()) return unknown;
  const text = normalizeNumbers(input);
  if (reminderWords.test(text)) return reminder(text, now);
  const plain = input.toLowerCase().trim().replace(/[,.!?।]/gu, " ").replace(/\s+/gu, " ").trim();
  if (/^(?:(?:yes|haan|han|हाँ|हां) )?(?:save(?: it| this| delivery| kar do)?|confirm(?: it)?|सेव कर दो|सहेज लो)$|^(?:yes|haan|हाँ|हां)$/u.test(plain)) {
    return draft ? { kind: "confirm" } : unknown;
  }
  if (/-\s*\d|\d\.\d|\b(?:minus|negative|don't|never)\b|मत|नकारात्मक/iu.test(text)) return unknown;
  const fromHindi = text.match(/^([\p{L}\p{M}][\p{L}\p{M}\s.'-]{0,79}?)\s+(?:se|से)\s+(?=\d)/iu);
  const fromEnglish = text.match(/\bfrom\s+([\p{L}\p{M}][\p{L}\p{M} .'-]{0,79}?)(?=\s+(?:and|received|expected|ordered|delivered)\b|[,;!?]|$)/iu);
  const supplier = (fromHindi?.[1] ?? fromEnglish?.[1])?.trim().replace(/[.]+$/u, "");
  const clauses = text.replace(/\d+\s+(?:nahi|nahin|नहीं|नही)(?=\s|[,।]|$)/giu, " ")
    .replace(/(aane (?:the|they)|आने थे|aaye|aae|आए|आये|mile|मिले)(?:\s+(?:hain|हैं))?\s+(?=\d)/giu, "$1, ")
    .replace(/(\S)\s+(?=(?:received|delivered|ordered|expected)\s+\d)/giu, "$1, ")
    .split(/\s*(?:[,;।]|\band\b|\baur\b|और)\s*/iu);
  const counts: Partial<Record<Quantity, number>> = {};
  for (const clause of clauses) {
    const quantities = clause.match(/\d+/gu) ?? [];
    const fields = (Object.keys(labels) as Quantity[]).filter(key => labels[key].test(clause));
    if (!quantities.length && !fields.length) continue;
    if (quantities.length !== 1 || fields.length !== 1 || counts[fields[0]] !== undefined) return unknown;
    counts[fields[0]] = Number(quantities[0]);
  }
  if (!Object.keys(counts).length) return unknown;
  const result = supplier
    ? { supplier, expected: counts.expected, received: counts.received, damaged: counts.damaged ?? 0 }
    : draft && { ...draft, ...counts };
  if (!result || result.expected === undefined || result.received === undefined) return unknown;
  const { expected, received, damaged } = result;
  if (![expected, received, damaged].every(n => Number.isSafeInteger(n) && n >= 0) || damaged > received) return unknown;
  return { kind: "delivery", draft: { supplier: result.supplier, expected, received, damaged } };
}
