import { create } from 'zustand';
import {
    createJSONStorage,
    persist,
    type PersistStorage,
} from 'zustand/middleware';
import type {
    Card,
    StudySessionState,
    StudyAnswer,
    StudySessionResult,
    StudyStatistics,
    Achievement,
    StudyMode,
    StudySessionSettings,
    UUID,
} from 'shared/types';
import { gradeFromQuality } from 'shared/utilities/srs';
import { cardProgressRepository } from 'state/local/repositories';
import { recordActivity } from 'state/local/activityQueue';
import { completeAnswerSession, enqueueAnswer } from 'state/local/answerQueue';
import {
    getClaimedOwner,
    isClaimCurrent,
    isOwnerSuperseded,
} from 'state/local/owner';
import { flushActivity } from 'state/local/sync/activitySync';
import { flushPendingAnswers } from 'state/local/sync/answerSync';
import { ensureCardProgressPulled } from 'state/local/sync/cardProgressSync';
import { useGamificationStore } from './gamification';
import { guardUnload } from 'shared/utilities/guardUnload';
import { randomUUID } from 'shared/utilities/uuid';
import { shuffle } from 'shared/utilities/shuffle';
import { trackEvent } from '../../analytics/events';

type StudySessionStore = {
    // Active session
    activeSession: StudySessionState | null;

    // Statistics
    statistics: StudyStatistics;

    // Actions
    startSession: (config: Partial<StudySessionState>) => StudySessionState;
    endSession: () => StudySessionResult | null;
    updateCurrentCard: (index: number) => void;
    recordAnswer: (answer: StudyAnswer) => void;
    incrementScore: (points: number) => void;
    updateStreak: (correct: boolean) => void;
    resetSession: () => void;
    // Applies new settings to the running session, keeping its place (#425).
    updateSettings: (settings: StudySessionSettings, setOrder: Card[]) => void;
    // Checks a resumed session against the set's current cards (#244).
    resumeSession: (setCards: Card[], expectedCards?: Card[]) => void;

    // Progress management (FSRS algorithm)
    updateCardProgress: (cardUUID: string, quality: number) => void;

    // Statistics
    recordSessionResult: (result: StudySessionResult) => void;
    unlockAchievement: (achievement: Achievement) => void;
};

export const isSessionFor = (
    session: StudySessionState | null,
    studysetUUID: string,
    mode: StudyMode,
    assignmentId?: string,
    cardFilter = 'all',
    guest = false
): session is StudySessionState =>
    session?.studysetUUID === studysetUUID &&
    session.mode === mode &&
    session.assignmentId === assignmentId &&
    // A guest session left open must not resume once its student signs in:
    // the store would save none of their answers.
    (session.guest ?? false) === guest &&
    (session.cardFilter ?? 'all') === cardFilter;

// Shuffles a session's cards, keeping review's new cards after the due ones
// (#428). Without new cards it is a plain shuffle.
export const shuffleKeepingNewLast = (
    cards: Card[],
    newCards: ReadonlySet<UUID>,
    random?: () => number
): Card[] => {
    if (newCards.size === 0) return shuffle(cards, random);
    const isNew = (card: Card) => newCards.has(card.cardUUID);
    return [
        ...shuffle(
            cards.filter((card) => !isNew(card)),
            random
        ),
        ...shuffle(cards.filter(isNew), random),
    ];
};

/**
 * Reorders the cards still ahead of the student after Shuffle is switched
 * mid-session (#425). Cards up to the current one, and answered cards ahead
 * of it (Flashcards can step back), keep their slots; the unanswered ones
 * ahead are shuffled, or put back in set order when Shuffle is off. Either
 * way review's new cards stay after the others (#428).
 */
export const reorderUpcoming = (
    cards: Card[],
    currentIndex: number,
    shuffleOn: boolean,
    setOrder: Card[],
    answered: ReadonlySet<UUID>,
    random?: () => number,
    newCards: ReadonlySet<UUID> = new Set()
): Card[] => {
    const slots: number[] = [];
    const upcoming: Card[] = [];
    cards.forEach((card, index) => {
        if (index > currentIndex && !answered.has(card.cardUUID)) {
            slots.push(index);
            upcoming.push(card);
        }
    });
    if (upcoming.length < 2) return cards;

    let reordered: Card[];
    if (shuffleOn) {
        reordered = shuffleKeepingNewLast(upcoming, newCards, random);
    } else {
        const position = new Map(setOrder.map((c, i) => [c.cardUUID, i]));
        const rank = (c: Card) => position.get(c.cardUUID) ?? Infinity;
        const group = (c: Card) => (newCards.has(c.cardUUID) ? 1 : 0);
        // Array.prototype.sort is stable, so cards missing from the set
        // order keep their relative order at the end of their group.
        reordered = [...upcoming].sort((a, b) => {
            const diff = rank(a) - rank(b);
            return group(a) - group(b) || (Number.isNaN(diff) ? 0 : diff);
        });
    }

    const next = [...cards];
    slots.forEach((slot, i) => {
        next[slot] = reordered[i]!;
    });
    return next;
};

/**
 * The cards missed in a session (#427): those whose first answer was wrong,
 * the same rule the server scores accuracy by. A wrong answer after a right
 * one doesn't count, a right one after a wrong one doesn't clear it.
 */
export const missedCardUUIDs = (answers: StudyAnswer[]): UUID[] => {
    const first = new Map<UUID, boolean>();
    for (const answer of answers) {
        if (!first.has(answer.cardUUID)) {
            first.set(answer.cardUUID, answer.correct);
        }
    }
    return [...first].filter(([, correct]) => !correct).map(([uuid]) => uuid);
};

/**
 * A session's accuracy as the teacher sees it (#280), mirroring the server's
 * sessionAccuracy: each card's first answer counts, over the cards in the
 * session or the cards answered, whichever is more. Null with no answers.
 */
export const firstAnswerAccuracy = (
    totalCards: number,
    answers: StudyAnswer[]
): number | null => {
    if (answers.length === 0) return null;
    const first = new Map<UUID, boolean>();
    for (const answer of answers) {
        if (!first.has(answer.cardUUID)) {
            first.set(answer.cardUUID, answer.correct);
        }
    }
    const correct = [...first.values()].filter(Boolean).length;
    return Math.min(100, (correct / Math.max(totalCards, first.size)) * 100);
};

const sameCard = (a: Card, b: Card) =>
    a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Brings a resumed session in line with the cards it would start with now
 * (#244). Returns the session itself when nothing changed, a copy with fresh
 * card content when only content changed, and null when the cards changed,
 * so the caller starts a new session.
 *
 * `expectedCards` is what the session should still hold: the set's cards, or
 * in review its own cards that are still due or new. Answered cards are left
 * out on both sides: grading a card in review moves its next review out, so it
 * leaves the due list by design. An unanswered card that is no longer due
 * restarts the session; one that became due waits for the next.
 */
export const reconcileSessionCards = (
    session: StudySessionState,
    setCards: Card[],
    expectedCards: Card[] = setCards
): StudySessionState | null => {
    const current = new Map(setCards.map((c) => [c.cardUUID, c]));
    if (session.cards.some((c) => !current.has(c.cardUUID))) return null;

    const answered = new Set(session.answers.map((a) => a.cardUUID));
    const pending = new Set(
        session.cards
            .map((c) => c.cardUUID)
            .filter((uuid) => !answered.has(uuid))
    );
    const expected = new Set(
        expectedCards
            .map((c) => c.cardUUID)
            .filter((uuid) => !answered.has(uuid))
    );
    if (
        pending.size !== expected.size ||
        [...pending].some((uuid) => !expected.has(uuid))
    ) {
        return null;
    }

    let changed = false;
    const cards = session.cards.map((c) => {
        const fresh = current.get(c.cardUUID)!;
        if (sameCard(c, fresh)) return c;
        changed = true;
        return fresh;
    });
    return changed ? { ...session, cards } : session;
};

// Grades still being written to Dexie. Review waits for them before it
// reloads its queue after a session (#526).
let progressWrites: Promise<void> = Promise.resolve();
export const whenProgressSaved = (): Promise<void> => progressWrites;

const persistedState = (state: StudySessionStore) => ({
    statistics: {
        ...state.statistics,
        progressByStudyset: Array.from(
            state.statistics.progressByStudyset.entries()
        ),
    },
});
type PersistedState = ReturnType<typeof persistedState>;

// The statistics as this tab last read or wrote them. persist writes after
// every change to the store, answers included, so without this check a tab
// left open logged out would put its old statistics over the ones a signed-in
// tab has saved since.
let lastPersisted: string | null = null;

const sessionStorage: PersistStorage<PersistedState> | undefined = (() => {
    const storage = createJSONStorage<PersistedState>(() => localStorage);
    if (!storage) return undefined;
    return {
        getItem: storage.getItem,
        setItem: (name, value) => {
            const next = JSON.stringify(value.state);
            if (next === lastPersisted) return;
            storage.setItem(name, value);
            lastPersisted = next;
        },
        removeItem: (name) => {
            lastPersisted = null;
            storage.removeItem(name);
        },
    };
})();

export const useStudySessionStore = create<StudySessionStore>()(
    persist(
        (set, get) => ({
            activeSession: null,
            statistics: {
                totalSessions: 0,
                totalCardsStudied: 0,
                averageAccuracy: 0,
                totalTimeSpent: 0,
                achievements: [],
                progressByStudyset: new Map(),
            },

            startSession: (config) => {
                const session = {
                    currentCardIndex: 0,
                    answers: [],
                    score: 0,
                    streak: 0,
                    maxStreak: 0,
                    startTime: new Date().toISOString(),
                    sessionId: randomUUID(),
                    ...config,
                    ...(config.settings?.shuffleCards && config.cards
                        ? {
                              cards: shuffleKeepingNewLast(
                                  config.cards,
                                  new Set(config.newCardUUIDs)
                              ),
                          }
                        : {}),
                } as StudySessionState;
                set({ activeSession: session });
                return session;
            },

            endSession: () => {
                const session = get().activeSession;
                if (!session) return null;

                const endTime = new Date();
                const startTime = new Date(session.startTime);
                const timeSpent =
                    (endTime.getTime() - startTime.getTime()) / 1000;

                const correctAnswers = session.answers.filter(
                    (a) => a.correct
                ).length;
                const accuracy =
                    session.answers.length > 0
                        ? (correctAnswers / session.answers.length) * 100
                        : 0;

                let result: StudySessionResult = {
                    sessionUUID: session.sessionId ?? randomUUID(),
                    studysetUUID: session.studysetUUID,
                    mode: session.mode,
                    totalCards: session.cards.length,
                    answeredCards: new Set(
                        session.answers.map((a) => a.cardUUID)
                    ).size,
                    correctAnswers,
                    score: session.score,
                    timeSpent,
                    accuracy,
                    streak: session.maxStreak,
                    completedAt: endTime.toISOString(),
                    achievements: [],
                    ...(session.guest && { guest: true }),
                    ...(session.assignmentId
                        ? {
                              assignmentId: session.assignmentId,
                              assignmentAccuracy: firstAnswerAccuracy(
                                  session.cards.length,
                                  session.answers
                              ),
                          }
                        : {}),
                    missedCardUUIDs: missedCardUUIDs(session.answers),
                };

                // Before any write below: nothing a guest does is saved.
                if (session.guest) {
                    set({ activeSession: null });
                    return result;
                }

                // Assignment answers go to the teacher (#278).
                if (session.assignmentId) {
                    void completeAnswerSession(session, endTime).then(
                        flushPendingAnswers
                    );
                }

                if (session.answers.length > 0) {
                    void recordActivity(session, { completed: true }).then(() =>
                        flushActivity()
                    );
                }

                const statistics = get().statistics;
                result = useGamificationStore
                    .getState()
                    .processSessionEnd(result, statistics);

                get().recordSessionResult(result);

                for (const achievementId of result.achievements) {
                    const achievement = useGamificationStore
                        .getState()
                        .getAchievementById(achievementId);
                    if (achievement) {
                        get().unlockAchievement(achievement);
                    }
                }

                set({ activeSession: null });
                return result;
            },

            updateCurrentCard: (index) =>
                set((state) => ({
                    activeSession: state.activeSession
                        ? { ...state.activeSession, currentCardIndex: index }
                        : null,
                })),

            recordAnswer: (answer) => {
                const session = get().activeSession;
                const guest = session?.guest === true;
                if (session?.assignmentId && !guest) {
                    void enqueueAnswer(session, answer);
                }
                // Counted at the first answer: the views also start a session
                // behind the results screen (and on reload) that nobody may study.
                if (session?.answers.length === 0 && session.mode) {
                    trackEvent('study-started', { mode: session.mode, guest });
                }
                set((state) => ({
                    activeSession: state.activeSession
                        ? {
                              ...state.activeSession,
                              answers: [
                                  ...state.activeSession.answers,
                                  {
                                      ...answer,
                                      answeredAt: new Date().toISOString(),
                                  },
                              ],
                          }
                        : null,
                }));
                const updated = get().activeSession;
                if (updated && !guest) void recordActivity(updated);
            },

            incrementScore: (points) =>
                set((state) => ({
                    activeSession: state.activeSession
                        ? {
                              ...state.activeSession,
                              score: state.activeSession.score + points,
                          }
                        : null,
                })),

            updateStreak: (correct) =>
                set((state) => {
                    if (!state.activeSession) return {};
                    const newStreak = correct
                        ? state.activeSession.streak + 1
                        : 0;
                    return {
                        activeSession: {
                            ...state.activeSession,
                            streak: newStreak,
                            maxStreak: Math.max(
                                state.activeSession.maxStreak,
                                newStreak
                            ),
                        },
                    };
                }),

            resetSession: () => set({ activeSession: null }),

            updateSettings: (settings, setOrder) => {
                const session = get().activeSession;
                if (!session) return;
                const cards =
                    settings.shuffleCards === session.settings.shuffleCards
                        ? session.cards
                        : reorderUpcoming(
                              session.cards,
                              session.currentCardIndex,
                              settings.shuffleCards,
                              setOrder,
                              new Set(session.answers.map((a) => a.cardUUID)),
                              undefined,
                              new Set(session.newCardUUIDs)
                          );
                set({ activeSession: { ...session, settings, cards } });
            },

            resumeSession: (setCards, expectedCards) => {
                const session = get().activeSession;
                if (!session) return;
                const next = reconcileSessionCards(
                    session,
                    setCards,
                    expectedCards
                );
                if (next !== session) set({ activeSession: next });
            },

            // FSRS spaced repetition — pure math in shared/utilities/srs,
            // persisted to Dexie via cardProgressRepository (local-first).
            updateCardProgress: (cardUUID, quality) => {
                const session = get().activeSession;
                if (session?.guest) return;
                const studysetUUID = session?.studysetUUID;
                if (!studysetUUID || isOwnerSuperseded()) return;

                const owner = isClaimCurrent() ? getClaimedOwner() : null;
                // Stored before the wait, so closing the app can't lose it (#643).
                const stored = cardProgressRepository.addPendingGrade({
                    cardUUID,
                    studysetUUID,
                    grade: gradeFromQuality(quality),
                    gradedAt: new Date().toISOString(),
                });
                // Builds on the server's state for the card once it's pulled,
                // instead of starting the card over (#289).
                const pulled = ensureCardProgressPulled();
                const save = async () => {
                    const id = await stored;
                    if (id === 0 || isOwnerSuperseded()) return;
                    await pulled;
                    // Signing out while this waited wiped the card's row and
                    // the stored grade. A grade stored just after the wipe
                    // would start the card over, and that would replace its
                    // history on the server at the next sign-in.
                    if (
                        isOwnerSuperseded() ||
                        (owner !== null &&
                            !(isClaimCurrent() && getClaimedOwner() === owner))
                    ) {
                        return;
                    }
                    // This card only: other cards' stored grades may still
                    // need a pull.
                    await cardProgressRepository.applyPendingGrades(
                        id,
                        cardUUID
                    );
                };
                // The grade is only in memory until it's stored, so closing the
                // page then would lose it.
                const stopGuarding = guardUnload();
                stored.then(stopGuarding, () => {});
                // One at a time, so two grades of a card that waited for the
                // same pull both count.
                progressWrites = progressWrites
                    .then(save)
                    .catch((error: unknown) => {
                        console.error('Could not save card progress', error);
                    })
                    .finally(stopGuarding);
            },

            recordSessionResult: (result) => {
                set((state) => {
                    const newTotalSessions = state.statistics.totalSessions + 1;
                    const newAverageAccuracy =
                        (state.statistics.averageAccuracy *
                            state.statistics.totalSessions +
                            result.accuracy) /
                        newTotalSessions;

                    return {
                        statistics: {
                            ...state.statistics,
                            totalSessions: newTotalSessions,
                            totalCardsStudied:
                                state.statistics.totalCardsStudied +
                                result.totalCards,
                            totalTimeSpent:
                                state.statistics.totalTimeSpent +
                                result.timeSpent,
                            averageAccuracy: newAverageAccuracy,
                        },
                    };
                });
            },

            unlockAchievement: (achievement) => {
                const existing = get().statistics.achievements.find(
                    (a) => a.id === achievement.id
                );
                if (existing) return;

                const newAchievement = achievement;

                set((state) => ({
                    statistics: {
                        ...state.statistics,
                        achievements: [
                            ...state.statistics.achievements,
                            newAchievement,
                        ],
                    },
                }));
            },
        }),
        {
            name: 'study-session-storage',
            storage: sessionStorage,
            partialize: persistedState,
            onRehydrateStorage: () => (state) => {
                if (state)
                    lastPersisted = JSON.stringify(persistedState(state));
            },
            merge: (persistedState, currentState) => {
                // Undefined when nothing is saved yet.
                const persisted = (persistedState ?? {}) as any;
                return {
                    ...currentState,
                    statistics: {
                        ...currentState.statistics,
                        ...persisted.statistics,
                        progressByStudyset: new Map(
                            persisted.statistics?.progressByStudyset || []
                        ),
                    },
                };
            },
        }
    )
);
