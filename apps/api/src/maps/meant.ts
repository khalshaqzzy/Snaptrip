/** Words that many places share say little about which one is meant, and neither do times of the day. */
const COMMON = new Set(
  `the and for with near from visit walk stroll stop trip lunch dinner breakfast brunch snack morning afternoon
  evening sunset sunrise dusk dawn before after pagi siang sore senja subuh sarapan makan santai jalan
  coffee kopi cafe kafe restaurant resto restoran warung rumah kedai temple pura candi beach pantai island pulau
  museum market pasar park taman garden grove forest hutan hotel resort villa guesthouse homestay hostel penginapan losmen
  bar shop store toko street road station stasiun terminal harbour harbor port pelabuhan mosque masjid church gereja
  town city central centre center pusat complex area district tour view viewpoint cabang branch official`.split(
    /\s+/,
  ),
);

const words = (text: string): string[] =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** "terraces" and "terrace", "kraton" and "keraton", "sari" in "tamansari". */
function alike(a: string, b: string): boolean {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short === long) return true;
  // A short word inside another one is chance: there is a “top” in “Entopia”.
  const [starts, ends] = [long.startsWith(short), long.endsWith(short)];
  if (short.length >= 3 && (starts || ends)) return true;
  if (short.length >= 5 && long.includes(short)) return true;
  if (short.length < 5 || long.length - short.length > 1) return false;
  let i = 0;
  while (short[i] === long[i]) i += 1;
  return short.slice(i) === long.slice(i + 1) || short.slice(i + 1) === long.slice(i + 1);
}

/** The words that make a name special. "Ku De Ta" has short words only. "The beach" is no name. */
function special(all: string[]): string[] {
  const rare = all.filter((word) => word.length > 2 && !COMMON.has(word));
  return [...new Set(rare.length ? rare : all.filter((word) => !COMMON.has(word)))];
}

/**
 * Whether a place that was found is the one that was asked for. Google always answers with something,
 * and a stop on the wrong place gives wrong rides, hours and costs, so a name in doubt is no match.
 * One of the two names may say more than the other: “Prambanan before dusk” means Prambanan Temple.
 * When each has a special word that the other lacks, they are two places: “Bakso Boedjangan” is not
 * “Coklat Boedjangan”.
 */
export function isMeant(asked: string, found: string, city = ''): boolean {
  // "Tirta Empul, Tampaksiring": the part after the comma only says where.
  const [askedAll, foundAll] = [words(asked.split(',')[0]!), words(found)];
  const wanted = special(askedAll);
  if (!wanted.length) return false;
  const named = special(foundAll);
  // The name of the city stands in one name and not in the other, and means nothing then.
  const here = words(city);
  const isLeft = (word: string, others: string[]) =>
    !others.some((other) => alike(word, other)) && !here.includes(word);
  const hits = wanted.filter((word) => foundAll.some((other) => alike(word, other)));
  if (!hits.length) return false;
  const missing = wanted.filter((word) => isLeft(word, foundAll)).length;
  const extra = named.filter((word) => isLeft(word, askedAll)).length;
  // A place that shares only the name of its city is any place there.
  if (hits.every((word) => here.includes(word)) && missing + extra > 0) return false;
  // Two long names that differ in one word are often two branches of the same shop.
  return !missing || !extra;
}
