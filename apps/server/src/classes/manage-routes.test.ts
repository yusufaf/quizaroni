import { afterEach, describe, expect, test } from 'bun:test';
import { CLASS_NAME_MAX } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { classroom } from '../db/schema';
import {
    addCoTeacher,
    apiDelete,
    createClassAs,
    createInviteAs,
    joinAs,
    teacherOf,
    userIdOf,
} from '../testing/classes';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { createSet, getSet, okJson } from '../testing/studysets';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

async function setup() {
    h = await createRouteHarness({ classes: true });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const owner = await teacherOf(h, admin);
    const classId = await createClassAs(h, owner.cookie, 'Biology');
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    const coTeacher = await teacherOf(h, admin);
    addCoTeacher(h, classId, coTeacher.id);
    const stranger = await signUp(h);
    return {
        h,
        classId,
        owner,
        coTeacher,
        student: { ...student, id: userIdOf(h, student.email) },
        stranger,
    };
}

const rename = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    body: unknown
) =>
    apiRequest(harness, `/api/classes/${classId}/name`, { cookie, body });

const remove = (harness: RouteHarness, cookie: string, classId: string) =>
    apiDelete(harness, `/api/classes/${classId}`, { cookie });

const nameOf = (harness: RouteHarness, classId: string) =>
    harness.db
        .select({ name: classroom.name })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get()?.name;

const codeOf = (harness: RouteHarness, classId: string) =>
    harness.db
        .select({ code: classroom.joinCode })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get()!.code!;

describe('renaming a class', () => {
    test('the owner renames, and students see the new name', async () => {
        const { h, classId, owner, student } = await setup();
        const { class: cls } = await okJson<{ class: { name: string } }>(
            rename(h, owner.cookie, classId, { name: 'Chemistry' })
        );
        expect(cls.name).toBe('Chemistry');

        const detail = await okJson<{ class: { name: string } }>(
            apiGet(h, `/api/classes/${classId}`, { cookie: student.cookie })
        );
        expect(detail.class.name).toBe('Chemistry');
        const list = await okJson<{ classes: { name: string }[] }>(
            apiGet(h, '/api/classes', { cookie: student.cookie })
        );
        expect(list.classes.map((c) => c.name)).toEqual(['Chemistry']);
    });

    test('rename trims the name', async () => {
        const { h, classId, owner } = await setup();
        await okJson(rename(h, owner.cookie, classId, { name: '  Chem  ' }));
        expect(nameOf(h, classId)).toBe('Chem');
    });

    test('rename rejects a blank, too-long, non-string name, extra keys or bad JSON', async () => {
        const { h, classId, owner } = await setup();
        const bodies: unknown[] = [
            { name: '' },
            { name: '   ' },
            { name: 'x'.repeat(CLASS_NAME_MAX + 1) },
            { name: 42 },
            {},
            { name: 'Chem', extra: true },
        ];
        for (const body of bodies) {
            const res = await rename(h, owner.cookie, classId, body);
            expect(res.status).toBe(400);
        }
        const bad = await apiRequest(h, `/api/classes/${classId}/name`, {
            cookie: owner.cookie,
            rawBody: '{nope',
        });
        expect(bad.status).toBe(400);
        expect(nameOf(h, classId)).toBe('Biology');
    });

    test('a name of exactly the maximum length is accepted', async () => {
        const { h, classId, owner } = await setup();
        const name = 'x'.repeat(CLASS_NAME_MAX);
        await okJson(rename(h, owner.cookie, classId, { name }));
        expect(nameOf(h, classId)).toBe(name);
    });

    test('co-teachers and students get 403, strangers 404', async () => {
        const { h, classId, coTeacher, student, stranger } = await setup();
        const body = { name: 'Nope' };
        expect((await rename(h, coTeacher.cookie, classId, body)).status).toBe(
            403
        );
        expect((await rename(h, student.cookie, classId, body)).status).toBe(
            403
        );
        expect((await rename(h, stranger.cookie, classId, body)).status).toBe(
            404
        );
        expect(nameOf(h, classId)).toBe('Biology');
    });

    test('rename checks the body before the role: a student sending a blank name gets 400', async () => {
        const { h, classId, student } = await setup();
        const res = await rename(h, student.cookie, classId, { name: ' ' });
        expect(res.status).toBe(400);
        expect(nameOf(h, classId)).toBe('Biology');
    });
});

describe('deleting a class', () => {
    test('the owner deletes the class; members lose it and the code stops working', async () => {
        const { h, classId, owner, student } = await setup();
        const code = codeOf(h, classId);
        const { token } = await createInviteAs(h, owner.cookie, classId, {
            role: 'student',
            expiresInDays: 7,
            maxUses: null,
        });
        const set = await createSet(h, owner.cookie, { title: 'Cells' });
        await okJson(
            apiRequest(h, `/api/classes/${classId}/sets`, {
                cookie: owner.cookie,
                body: { studysetUUIDs: [set.studysetUUID] },
            })
        );
        await okJson(
            apiGet(h, `/api/classes/studysets/${set.studysetUUID}`, {
                cookie: student.cookie,
            })
        );

        expect(await okJson(remove(h, owner.cookie, classId))).toEqual({
            ok: true,
        });

        expect(
            (await apiGet(h, `/api/classes/${classId}`, { cookie: student.cookie }))
                .status
        ).toBe(404);
        const list = await okJson<{ classes: unknown[] }>(
            apiGet(h, '/api/classes', { cookie: student.cookie })
        );
        expect(list.classes).toEqual([]);
        expect(
            (await apiGet(h, `/api/classes/join/${code}`, {
                cookie: student.cookie,
            })).status
        ).toBe(404);
        expect(
            (await apiGet(h, `/api/classes/join/invite/${token}`, {
                cookie: student.cookie,
            })).status
        ).toBe(404);
        expect(
            (await apiGet(h, `/api/classes/studysets/${set.studysetUUID}`, {
                cookie: student.cookie,
            })).status
        ).toBe(404);
        expect(
            (await getSet(h, owner.cookie, set.studysetUUID)).studysetUUID
        ).toBe(set.studysetUUID);
    });

    test('co-teachers and students get 403 and the class stays; strangers 404; a second delete 404', async () => {
        const { h, classId, owner, coTeacher, student, stranger } =
            await setup();
        expect((await remove(h, coTeacher.cookie, classId)).status).toBe(403);
        expect((await remove(h, student.cookie, classId)).status).toBe(403);
        expect((await remove(h, stranger.cookie, classId)).status).toBe(404);
        expect(nameOf(h, classId)).toBe('Biology');

        await okJson(remove(h, owner.cookie, classId));
        expect((await remove(h, owner.cookie, classId)).status).toBe(404);
    });
});
