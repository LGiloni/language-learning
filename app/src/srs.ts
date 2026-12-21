import { DefaultScheduler, Rating } from 'ts-fsrs'
import type { FsrsJson, Settings } from './types'

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler>>
let sched: Scheduler

export const Grades = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as const
export const State = { New: 0, Learning: 1, Review: 2, Relearning: 3 } as const

const steps = (s: string) => s.trim().split(/\s+/).filter(Boolean) as any

/** (Re)build the scheduler from the settings; call again after a settings change. */
export async function initScheduler(st: Settings): Promise<void> {
  sched = await DefaultScheduler({
    desiredRetention: st.desiredRetention,
    maximumInterval: st.maxInterval,
    enableFuzz: true,
    enableShortTerm: true,
    allowModelOverride: false, // keep the user's steps, e.g. a new word comes back after 1 and 10 minutes
    learningSteps: steps(st.learningSteps),
    relearningSteps: steps(st.relearningSteps),
  })
}

// ts-fsrs needs Date objects; we store ISO strings.
function revive(c: FsrsJson): any {
  return { ...c, dueAt: new Date(c.dueAt), lastReviewAt: c.lastReviewAt ? new Date(c.lastReviewAt) : null }
}
function toJson(c: any): FsrsJson {
  return JSON.parse(JSON.stringify(c))
}

export function newCard(now: Date): FsrsJson {
  return toJson(sched.newCard({ now }))
}

/** Next due time for each grade (Again, Hard, Good, Easy). */
export function previewDue(c: FsrsJson, now: Date): number[] {
  const out: number[] = []
  for (const p of sched.preview({ card: revive(c), now })) out[p.grade - 1] = new Date(p.card.dueAt).getTime()
  return out
}

export function review(c: FsrsJson, grade: number, now: Date): FsrsJson {
  return toJson(sched.review({ card: revive(c), grade: grade as any, now }).card)
}

/** Chance (0..1) that the word is still remembered now. */
export function recall(c: FsrsJson, now: Date): number {
  if (!c.lastReviewAt || c.state === State.New) return 1
  const card = revive(c)
  return sched.model.forgettingCurve(card, sched.chrono.difference(card.lastReviewAt, now))
}
