export interface Entry {
  id: string
  order: number
  word: string
  hint: string
  article: string
  plural: string
  pos: string
  en: string
  theme: string
  note: string
  /** shown on English->Dutch cards to tell apart words with the same English (e.g. 'formal') */
  cue?: string
  exNl: string
  exEn: string
  /** course level A1..B2 (scripts/export_pack.py), or the name of a book set ('Harry Potter') */
  level: string
}

export type Dir = 'nl-en' | 'en-nl'

/** FSRS card as stored in JSON (dates as ISO strings). */
export interface FsrsJson {
  [k: string]: unknown
  state: number
  dueAt: string
  lastReviewAt: string | null
}

export interface StoredCard {
  key: string // `${entryId}|${dir}`
  entryId: string
  dir: Dir
  fsrs: FsrsJson
  /** reverse cards only start the day after their word is learned */
  availableFrom?: number
  suspended?: boolean
  /** when it was last paused or resumed (sync: the later one wins) */
  pausedAt?: number
  leech?: boolean
}

export interface Settings {
  // daily limits
  newPerDay: number
  maxReviews: number // 0 = no limit
  newIgnoreReviewLimit: boolean
  // new cards
  learningSteps: string // e.g. '1m 10m'
  newOrder: 'pack' | 'random'
  /** where new words come from: '' most useful, 't:<topic>', 'l:<level>' or 'b:<book id>' */
  newFrom: string
  /** the chosen book: its short name, and the pack words to learn for it, most common in the book first */
  newBook?: { name: string; ids: string[] }
  reverse: boolean
  // lapses
  relearningSteps: string
  leechThreshold: number
  leechAction: 'tag' | 'suspend'
  // display order
  newReviewOrder: 'mix' | 'after' | 'before'
  reviewSort: 'risk' | 'due' | 'random'
  burySiblings: boolean
  // FSRS
  desiredRetention: number
  maxInterval: number // days
  // busy days
  autoReduceNew: boolean
  quickMinutes: number
  dayStartHour: number
  // audio
  autoplay: boolean
  slowVoice: boolean
  practiceMic: boolean // mic buttons on study cards (Read and Speak always have them)
  aloudChunk: 'sentence' | 'paragraph' // read aloud: one sentence at a time, or 2-3
  aloudAuto: boolean // read aloud hands-free: listen and go on by itself
}

export interface DayStats {
  newSeen: number
  reverseSeen: number
  extra?: number // English to Dutch added to this day's list: when (ms), negative = taken out again
  reviews: number
  extraNew: number
  /** seconds on Read and Speak (study time comes from the answer times in the log) */
  secs?: number
}

export interface LogItem {
  t: number
  key: string
  grade: number
  before: number // FSRS state before the answer
  ms: number
}

export type BookState = 'reading' | 'todo' | 'done'

export interface Progress {
  version: 1
  cards: Record<string, StoredCard>
  days: Record<string, DayStats>
  log: LogItem[]
  settings: Settings
  /** bumped when defaults change, so old saved settings can be updated once */
  settingsVersion?: number
  /** words reported as wrong: entry id -> what is wrong */
  flags?: Record<string, string>
  /** when a report was made or cleared (sync: the later one wins) */
  flagsAt?: Record<string, number>
  /** words picked in the reader with 'Study this word next': they come first among new words */
  queued?: string[]
  /** every word a speech check heard or missed: [word, understood], for the sound scores */
  speech?: [string, boolean, number?][] // [word, understood, time]
  /** Azure scores per sound: [sound id, 0..100, time] */
  soundScores?: [string, number, number][]
  /** each book: reading, to read or finished, and when that was set (sync: the newer wins) */
  books?: Record<string, [BookState, number]>
  /** when 'Delete all progress' was used (sync: the newer reset wins) */
  resetAt?: number
  /** when a setting last changed (sync: the newer settings win) */
  settingsAt?: number
  /** last speech-check score (0..100) per sentence */
  spoken?: Record<string, number>
  /** how each word of a sentence was said last time: one letter per word, g good, o a bit off, r missed */
  spokenMarks?: Record<string, string>
}
