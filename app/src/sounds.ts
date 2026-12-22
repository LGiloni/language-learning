// Dutch sounds that are hard for learners, how to say them, and which spellings make them.
// Scoring is rough: a word the speech check missed counts against every sound its spelling has.

export interface Sound {
  id: string
  name: string
  group: string
  tip: string
  /** word pairs that differ only in this sound: [dutch, english, dutch, english] */
  pairs: [string, string, string, string][]
  /** other sound ids taught on the same page (long and short vowels) */
  also?: string[]
}

export const SOUNDS: Sound[] = [
  { id: 'g', name: 'g / ch', group: 'Consonants', tip: 'A rough sound at the back of the throat, like ch in Scottish "loch" or Hebrew ח (chet). In Dutch g and ch sound the same: goed, acht.', pairs: [['goed', 'good', 'hoed', 'hat']] },
  { id: 'sch', name: 'sch', group: 'Consonants', tip: 'First s, then the g sound: s + ch. Never "sk" or "sh": school, schrijven.', pairs: [] },
  { id: 'r', name: 'r', group: 'Consonants', tip: 'Roll it with the tip of the tongue, or make it at the back of the throat: both are normal. At the end of a word it is softer: voor, maar.', pairs: [] },
  { id: 'vz', name: 'v and z', group: 'Consonants', tip: 'In the Netherlands v sounds close to f and z close to s, especially at the start of a word. Don\'t buzz them like in English: vader, zon.', pairs: [] },
  { id: 'w', name: 'w', group: 'Consonants', tip: 'Softer than English w: let your lower lip touch your upper teeth lightly, between v and w: water, wat.', pairs: [] },
  { id: 'ui', name: 'ui', group: 'Vowel sounds', tip: 'No English sound like it. Start with the u of "cut", round your lips, and glide to a short "ee": huis, uit.', pairs: [['tuin', 'garden', 'toen', 'then'], ['huid', 'skin', 'hoed', 'hat']] },
  { id: 'eu', name: 'eu', group: 'Vowel sounds', tip: 'Say "ay" while rounding your lips, like French "deux": leuk, neus.', pairs: [['deur', 'door', 'duur', 'expensive'], ['leuk', 'nice', 'look', 'garlic']] },
  { id: 'ij', name: 'ij / ei', group: 'Vowel sounds', tip: 'One sound with two spellings, between "ay" in "day" and "eye": mijn, klein.', pairs: [['mijn', 'my', 'meen', 'I mean']] },
  { id: 'oe', name: 'oe', group: 'Vowel sounds', tip: 'Like "oo" in "food", but short: boek, goed.', pairs: [['boek', 'book', 'buik', 'belly']] },
  { id: 'ou', name: 'ou / au', group: 'Vowel sounds', tip: 'One sound with two spellings, like "ow" in "how" but starting from an o: oud, blauw.', pairs: [['oud', 'old', 'uit', 'out']] },
  { id: 'aai', name: 'aai, ooi, oei', group: 'Vowel sounds', tip: 'aa, oo or oe with a short "ee" glide at the end: mooi, saai, groeien.', pairs: [] },
  { id: 'eeuw', name: 'eeuw, ieuw', group: 'Vowel sounds', tip: 'ee or ie with a soft "oo" at the end, as if a w follows: nieuw, sneeuw.', pairs: [] },
  { id: 'ie', name: 'ie and i', group: 'Long and short', also: ['i'], tip: 'ie is like "ee" in "see". i is short, like i in "sit": ziet, zit.', pairs: [['ziet', 'sees', 'zit', 'sits'], ['liep', 'walked', 'lip', 'lip']] },
  { id: 'aa', name: 'aa and a', group: 'Long and short', also: ['a'], tip: 'aa is long and open, like a in "father". a is short and further back: maan, man. A single a before one consonant and a vowel is long too: maken.', pairs: [['maan', 'moon', 'man', 'man'], ['taak', 'task', 'tak', 'branch']] },
  { id: 'ee', name: 'ee and e', group: 'Long and short', also: ['e'], tip: 'ee is long, like "ay" in "day" without the glide. e is short, like e in "bed": peen, pen.', pairs: [['peen', 'carrot', 'pen', 'pen'], ['beet', 'bite', 'bed', 'bed']] },
  { id: 'oo', name: 'oo and o', group: 'Long and short', also: ['o'], tip: 'oo is long, like o in "go" without the glide. o is short, like o in British "hot": boot, bot.', pairs: [['boot', 'boat', 'bot', 'bone'], ['rook', 'smoke', 'rok', 'skirt']] },
  { id: 'uu', name: 'uu and u', group: 'Long and short', also: ['u'], tip: 'uu: say "ee" with your lips rounded as for "oo", like French "tu". u is short, like i in "sit" with rounded lips: uur, bus.', pairs: [['uur', 'hour', 'oor', 'ear'], ['duur', 'expensive', 'door', 'through']] },
  { id: 'en', name: '-en at the end', group: 'Endings', tip: 'At the end of a word, -en usually sounds like a soft "uh": the n is dropped. lopen sounds like "lope".', pairs: [] },
  { id: 'schwa', name: 'weak e ("uh")', group: 'Endings', tip: 'The e in de, het, een and at the end of a word is a short weak "uh". een (a) sounds like "un", één (one) like "ayn": de, grote.', pairs: [['een', 'a', 'één', 'one']] },
  { id: 'dev', name: 'd and b at the end', group: 'Endings', tip: 'At the end of a word d sounds like t, and b like p. rad (wheel) and rat sound the same: hond, web.', pairs: [] },
  { id: 'tje', name: '-tje and -je', group: 'Endings', tip: 'Small-word endings. -tje melts t and j together, a bit like "tyuh"; -sje sounds like "shuh": kaartje, meisje.', pairs: [] },
]
export const SOUND_BY_ID = new Map(SOUNDS.map((s) => [s.id, s]))
export const SOUND_NAME: Record<string, string> = {
  ...Object.fromEntries(SOUNDS.map((s) => [s.id, s.id === 'ie' || s.id === 'aa' || s.id === 'ee' || s.id === 'oo' ? s.id : s.name])),
  i: 'i (short)', a: 'a (short)', e: 'e (short)', o: 'o (short)', u: 'u (short)',
}
/** the lesson page a sound id is taught on */
export const lessonOf = (id: string) => SOUNDS.find((s) => s.id === id || s.also?.includes(id))?.id ?? id

const C = '[bcdfghjklmnpqrstvwxz]'
const WEAK = new Set(['de', 'het', 'een', 'je', 'me', 'we', 'ze', 'te', 'ge'])
const vowelGroups = (w: string) => (w.match(/[aeiouy]+/g) ?? []).length
/** Sounds in a word, from its spelling (lower case, no accents). */
export function soundsIn(word: string): string[] {
  const w = word.toLowerCase()
  const out = new Set<string>()
  if (WEAK.has(w)) return ['schwa'] // small words said with a weak 'uh': de, het, een, je, te
  const x = w.replace(/sch/g, '§').replace(/ng/g, 'ŋ')
  if (/§/.test(x)) out.add('sch')
  if (/g|ch/.test(x)) out.add('g')
  if (/r/.test(w)) out.add('r')
  if (/(^|[^aeiou])w/.test(w)) out.add('w')
  if (/[vz]/.test(w)) out.add('vz')
  if (/aai|ooi|oei/.test(w)) out.add('aai')
  if (/eeuw|ieuw/.test(w)) out.add('eeuw')
  if (new RegExp(`(?<![aeiou])u(?![aeiouw])(?=${C}{2}|${C}$)`).test(w)) out.add('u')
  if (/[db]$/.test(w)) out.add('dev')
  if (/(tje|sje)s?$/.test(w)) out.add('tje')
  if (vowelGroups(w) > 1 && /[^aeiou]e$/.test(w)) out.add('schwa')
  if (/ui/.test(w)) out.add('ui')
  if (/eu/.test(w.replace(/eeuw|ieuw/g, '§'))) out.add('eu') // not the eu inside nieuw, sneeuw
  const y = w.replace(/aai|ooi|oei/g, '§') // the i of mooi, groeien is a glide, not ij or ie
  if (/ij|ei/.test(y)) out.add('ij')
  if (/oe/.test(w)) out.add('oe')
  if (/ou|au/.test(w)) out.add('ou')
  if (/ie/.test(y)) out.add('ie')
  if (/uu/.test(w) || w === 'u') out.add('uu')
  if (/aa/.test(w) || new RegExp(`(?<![aeiou])a(?=${C}[aeiou])`).test(w) || /(?<![aeiou])a$/.test(w)) out.add('aa')
  if (new RegExp(`(?<![aeiou])a(?=${C}{2}|${C}$)`).test(w)) out.add('a')
  if (/ee/.test(w)) out.add('ee')
  const stem = w.replace(/^(ge|be|ver|te)(?=..)/, '') // unstressed prefixes have a weak e
  if (new RegExp(`(?<![aeiou])e(?![aeiouj])(?=${C}{2})`).test(stem) || (vowelGroups(w) === 1 && new RegExp(`(?<![aeiou])e${C}+$`).test(w))) out.add('e')
  if (/oo/.test(w) || new RegExp(`(?<![aeiou])o(?=${C}[aeiou])`).test(w) || /(?<![aeiou])o$/.test(w)) out.add('oo')
  if (new RegExp(`(?<![aeiou])o(?![eiu])(?=${C}{2}|${C}$)`).test(w)) out.add('o')
  if (new RegExp(`(?<![aeiou])i(?![ej])(?=${C})`).test(w)) out.add('i')
  if (vowelGroups(w) > 1 && new RegExp(`${C}en$`).test(w)) out.add('en')
  return [...out]
}

export type SpeechLog = [string, boolean][] // checked words: [word, understood]

/** Per sound: words checked and how many were understood. */
export function soundStats(log: SpeechLog): Map<string, { ok: number; n: number }> {
  const m = new Map<string, { ok: number; n: number }>()
  for (const [w, ok] of log) for (const s of soundsIn(w)) {
    const v = m.get(s) ?? { ok: 0, n: 0 }
    v.n++; if (ok) v.ok++
    m.set(s, v)
  }
  return m
}
