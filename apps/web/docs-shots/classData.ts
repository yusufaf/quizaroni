import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { post } from '../smoke/account';
import { BIOLOGY, createSet, signIn } from './seed';

export const CLASS_NAME = 'Biology, period 3';

/** Switches to another account, in the same window. */
export async function switchTo(page: Page, login: string, name: string) {
    await page.context().clearCookies();
    await signIn(page, login, name);
}

/** Signs in as Ms. Ortega and makes her class, with the cell biology set. */
export async function createClass(page: Page, login: string) {
    await signIn(page, login, 'Ms. Ortega');
    await post(page, 'teacher/request', {});
    const { class: cls } = await post(page, 'classes', { name: CLASS_NAME });
    const setId = await createSet(page, BIOLOGY);
    await post(page, `classes/${cls.id}/sets`, { studysetUUIDs: [setId] });
    return { id: cls.id as string, joinCode: cls.joinCode as string, setId };
}

/** Signs in as a student who has joined the class. */
export async function joinClass(
    page: Page,
    joinCode: string,
    login: string,
    name: string
): Promise<string> {
    await switchTo(page, login, name);
    await post(page, `classes/join/${joinCode}`, {});
    return page.evaluate(
        async () =>
            (await (await fetch('/api/auth/get-session')).json()).user.id
    );
}

export async function cardIds(page: Page, studysetUUID: string) {
    const { studyset } = await post(page, 'studysets/get-studyset', {
        studysetUUID,
    });
    return studyset.cards.map(
        (card: { cardUUID: string; term: string }) => card
    ) as { cardUUID: string; term: string }[];
}

/** Sends one round of an assignment the way a student's device does. */
export async function answerAssignment(
    page: Page,
    {
        userId,
        assignmentId,
        setId,
        cards,
        missed,
        endedAt,
        finished = true,
    }: {
        userId: string;
        assignmentId: string;
        setId: string;
        cards: { cardUUID: string; term: string }[];
        missed: string[];
        endedAt: number;
        finished?: boolean;
    }
) {
    const sessionId = randomUUID();
    const at = (i: number) =>
        new Date(endedAt - (cards.length - i) * 20_000).toISOString();
    const answered = finished ? cards : cards.slice(0, 2);
    const result = await post(page, 'classes/assignments/sync', {
        sessions: [
            {
                id: sessionId,
                userId,
                assignmentId,
                studysetUUID: setId,
                mode: 'multiple-choice',
                totalCards: cards.length,
                startedAt: at(0),
                completedAt: finished ? at(cards.length) : null,
            },
        ],
        attempts: answered.map((card, i) => ({
            id: randomUUID(),
            sessionId,
            userId,
            cardUUID: card.cardUUID,
            correct: !missed.includes(card.term),
            answeredAt: at(i + 1),
            prompt: card.term,
        })),
    });
    const { rejected } = result.attempts;
    if (rejected.length || result.sessions.rejected.length) {
        throw new Error(JSON.stringify(result));
    }
}
