import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
    type ClassRole,
    STREAM_PAGE_SIZE,
    STREAM_POLICIES,
    type StreamPolicy,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import { classroom, classroomMember, classroomPost, user } from '../db/schema';
import {
    createStreamComment,
    createStreamPost,
    getClassStream,
    latestStreamId,
    readStreamEventsAfter,
    setStreamPin,
    setStreamPolicy,
    streamPermissions,
} from './stream';

const T0 = new Date('2026-12-01T10:00:00.000Z');

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

function addUser(id: string): void {
    db.insert(user)
        .values({
            id,
            name: `Name ${id}`,
            email: `${id}@example.com`,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
}

function addClass(id: string, ownerId: string): void {
    db.insert(classroom)
        .values({
            id,
            name: `Class ${id}`,
            joinCode: id.toUpperCase().padEnd(8, 'X'),
            createdAt: T0,
        })
        .run();
    addMember(id, ownerId, 'owner');
}

function addMember(classId: string, userId: string, role: ClassRole): void {
    db.insert(classroomMember)
        .values({ classroomId: classId, userId, role, joinedAt: T0 })
        .run();
}

function post(classId: string, actor: string, body = 'hello') {
    const result = createStreamPost(db, classId, actor, body, T0);
    if (typeof result === 'string') throw new Error(result);
    return result;
}

function comment(classId: string, actor: string, postId: number) {
    const result = createStreamComment(db, classId, actor, postId, 'reply', T0);
    if (typeof result === 'string') throw new Error(result);
    return result;
}

function setPolicy(policy: StreamPolicy): void {
    expect(setStreamPolicy(db, 'cls', 'teacher', policy)).toBe('ok');
}

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of ['teacher', 'co', 'student', 'other']) addUser(id);
    addClass('cls', 'teacher');
    addMember('cls', 'co', 'co_teacher');
    addMember('cls', 'student', 'student');
    addClass('cls2', 'other');
});

afterEach(() => closeDatabase(sqlite));

describe('streamPermissions', () => {
    const cases: [ClassRole, StreamPolicy, boolean, boolean][] = [
        ['owner', 'all', true, true],
        ['owner', 'comment_only', true, true],
        ['owner', 'teacher_only', true, true],
        ['co_teacher', 'all', true, true],
        ['co_teacher', 'comment_only', true, true],
        ['co_teacher', 'teacher_only', true, true],
        ['student', 'all', true, true],
        ['student', 'comment_only', false, true],
        ['student', 'teacher_only', false, false],
    ];
    for (const [role, policy, canPost, canComment] of cases) {
        test(`${role} under ${policy}`, () => {
            expect(streamPermissions(role, policy, false)).toEqual({
                canPost,
                canComment,
            });
        });
    }

    test('an archived class allows no one to write', () => {
        for (const role of ['owner', 'co_teacher', 'student'] as const) {
            for (const policy of STREAM_POLICIES) {
                expect(streamPermissions(role, policy, true)).toEqual({
                    canPost: false,
                    canComment: false,
                });
            }
        }
    });
});

describe('createStreamPost', () => {
    test("a teacher's post is an announcement, a student's a post", () => {
        const t = post('cls', 'teacher');
        const c = post('cls', 'co');
        const s = post('cls', 'student');
        expect(t.post.kind).toBe('announcement');
        expect(c.post.kind).toBe('announcement');
        expect(s.post.kind).toBe('post');
        expect(s.event).toEqual({
            id: s.post.id,
            postId: s.post.id,
            kind: 'post',
            authorId: 'student',
            authorName: 'Name student',
        });
        expect(s.post.authorRole).toBe('student');
    });

    test('students may post only under the all policy', () => {
        setPolicy('comment_only');
        expect(createStreamPost(db, 'cls', 'student', 'x')).toBe('forbidden');
        setPolicy('teacher_only');
        expect(createStreamPost(db, 'cls', 'student', 'x')).toBe('forbidden');
        expect(typeof createStreamPost(db, 'cls', 'teacher', 'x')).toBe(
            'object'
        );
        expect(typeof createStreamPost(db, 'cls', 'co', 'x')).toBe('object');
    });

    test('a non-member or missing class is not_member', () => {
        expect(createStreamPost(db, 'cls', 'other', 'x')).toBe('not_member');
        expect(createStreamPost(db, 'nope', 'teacher', 'x')).toBe('not_member');
    });

    test('an archived class refuses posts and comments from everyone', () => {
        const p = post('cls', 'teacher');
        db.update(classroom)
            .set({ archivedAt: T0 })
            .where(eq(classroom.id, 'cls'))
            .run();
        expect(createStreamPost(db, 'cls', 'teacher', 'x')).toBe('archived');
        expect(createStreamPost(db, 'cls', 'student', 'x')).toBe('archived');
        expect(createStreamComment(db, 'cls', 'teacher', p.post.id, 'x')).toBe(
            'archived'
        );
    });
});

describe('createStreamComment', () => {
    test('students may comment unless the policy is teacher_only', () => {
        const p = post('cls', 'teacher');
        setPolicy('comment_only');
        const c = comment('cls', 'student', p.post.id);
        expect(c.event).toMatchObject({ postId: p.post.id, kind: 'comment' });
        expect(c.event.id).toBeGreaterThan(p.post.id);
        setPolicy('teacher_only');
        expect(createStreamComment(db, 'cls', 'student', p.post.id, 'x')).toBe(
            'forbidden'
        );
        expect(typeof comment('cls', 'co', p.post.id)).toBe('object');
    });

    test('a policy change applies to the very next write', () => {
        const p = post('cls', 'teacher');
        comment('cls', 'student', p.post.id);
        setPolicy('teacher_only');
        expect(createStreamComment(db, 'cls', 'student', p.post.id, 'x')).toBe(
            'forbidden'
        );
        setPolicy('all');
        expect(typeof comment('cls', 'student', p.post.id)).toBe('object');
    });

    test('a comment must target a top-level post in the same class', () => {
        const p = post('cls', 'teacher');
        const c = comment('cls', 'student', p.post.id);
        const elsewhere = post('cls2', 'other');
        expect(
            createStreamComment(db, 'cls', 'student', c.comment.id, 'x')
        ).toBe('no_target');
        expect(
            createStreamComment(db, 'cls', 'student', elsewhere.post.id, 'x')
        ).toBe('no_target');
        expect(createStreamComment(db, 'cls', 'student', 9999, 'x')).toBe(
            'no_target'
        );
    });
});

describe('setStreamPin', () => {
    test('only teachers pin, and only announcements', () => {
        const a = post('cls', 'teacher');
        const s = post('cls', 'student');
        expect(setStreamPin(db, 'cls', 'student', a.post.id, true)).toBe(
            'forbidden'
        );
        expect(setStreamPin(db, 'cls', 'teacher', s.post.id, true)).toBe(
            'not_announcement'
        );
        expect(setStreamPin(db, 'cls', 'teacher', 9999, true)).toBe(
            'no_target'
        );
        expect(setStreamPin(db, 'cls', 'other', a.post.id, true)).toBe(
            'not_member'
        );
        expect(setStreamPin(db, 'cls', 'co', a.post.id, true)).toBe('ok');
    });

    test('pinning a pinned post again keeps its place', () => {
        const a = post('cls', 'teacher', 'first');
        const b = post('cls', 'teacher', 'second');
        const later = new Date(T0.getTime() + 60_000);
        setStreamPin(db, 'cls', 'teacher', a.post.id, true, T0);
        setStreamPin(db, 'cls', 'teacher', b.post.id, true, later);
        expect(
            setStreamPin(
                db,
                'cls',
                'co',
                a.post.id,
                true,
                new Date(later.getTime() + 60_000)
            )
        ).toBe('ok');
        const view = getClassStream(db, 'cls', 'student')!;
        expect(view.pinned.map((p) => p.body)).toEqual(['second', 'first']);
        expect(view.pinned[1]!.pinnedAt).toBe(T0.toISOString());
    });

    test('pinning moves a post from the feed to pinned and back', () => {
        const a = post('cls', 'teacher', 'first');
        post('cls', 'teacher', 'second');
        expect(setStreamPin(db, 'cls', 'teacher', a.post.id, true, T0)).toBe(
            'ok'
        );
        let view = getClassStream(db, 'cls', 'student')!;
        expect(view.pinned.map((p) => p.body)).toEqual(['first']);
        expect(view.pinned[0]!.pinnedAt).toBe(T0.toISOString());
        expect(view.posts.map((p) => p.body)).toEqual(['second']);
        setStreamPin(db, 'cls', 'teacher', a.post.id, false);
        view = getClassStream(db, 'cls', 'student')!;
        expect(view.pinned).toEqual([]);
        expect(view.posts.map((p) => p.body)).toEqual(['second', 'first']);
    });
});

describe('setStreamPolicy', () => {
    test('owners and co-teachers set it; students cannot', () => {
        expect(setStreamPolicy(db, 'cls', 'student', 'all')).toBe('forbidden');
        expect(setStreamPolicy(db, 'cls', 'other', 'all')).toBe('not_member');
        expect(setStreamPolicy(db, 'cls', 'co', 'comment_only')).toBe('ok');
        expect(getClassStream(db, 'cls', 'teacher')!.policy).toBe(
            'comment_only'
        );
    });

    test('a new class defaults to all', () => {
        expect(getClassStream(db, 'cls', 'student')!.policy).toBe('all');
    });
});

describe('getClassStream', () => {
    test('is null for a non-member', () => {
        expect(getClassStream(db, 'cls', 'other')).toBeNull();
        expect(getClassStream(db, 'nope', 'teacher')).toBeNull();
    });

    test('reports permissions for the viewer', () => {
        setPolicy('comment_only');
        expect(getClassStream(db, 'cls', 'student')).toMatchObject({
            canPost: false,
            canComment: true,
            canModerate: false,
        });
        expect(getClassStream(db, 'cls', 'co')).toMatchObject({
            canPost: true,
            canComment: true,
            canModerate: true,
        });
    });

    test('pages posts newest first, with comments oldest first', () => {
        const ids: number[] = [];
        for (let i = 0; i < STREAM_PAGE_SIZE + 1; i++) {
            ids.push(post('cls', 'student', `post ${i}`).post.id);
        }
        const first = ids[0]!;
        const c1 = comment('cls', 'teacher', first);
        const c2 = comment('cls', 'student', first);
        const page1 = getClassStream(db, 'cls', 'student')!;
        expect(page1.posts).toHaveLength(STREAM_PAGE_SIZE);
        expect(page1.posts[0]!.body).toBe(`post ${STREAM_PAGE_SIZE}`);
        expect(page1.nextBefore).toBe(ids[1]!);
        expect(page1.cursor).toBe(c2.comment.id);
        const page2 = getClassStream(db, 'cls', 'student', {
            before: page1.nextBefore!,
        })!;
        expect(page2.posts.map((p) => p.id)).toEqual([first]);
        expect(page2.pinned).toEqual([]);
        expect(page2.nextBefore).toBeNull();
        expect(page2.posts[0]!.comments.map((c) => c.id)).toEqual([
            c1.comment.id,
            c2.comment.id,
        ]);
        expect(page2.posts[0]!.comments[0]!.authorRole).toBe('owner');
    });

    test('authorRole is null once the author has left', () => {
        post('cls', 'student');
        db.delete(classroomMember)
            .where(eq(classroomMember.userId, 'student'))
            .run();
        expect(getClassStream(db, 'cls', 'teacher')!.posts[0]!.authorRole).toBe(
            null
        );
    });

    test('an empty class has cursor 0', () => {
        expect(getClassStream(db, 'cls', 'student')).toMatchObject({
            posts: [],
            pinned: [],
            nextBefore: null,
            cursor: 0,
        });
    });
});

describe('readStreamEventsAfter', () => {
    test('returns posts and comments after an id, oldest first', () => {
        const a = post('cls', 'teacher');
        const b = post('cls', 'student');
        const c = comment('cls', 'student', a.post.id);
        post('cls2', 'other');
        expect(readStreamEventsAfter(db, 'cls', a.post.id, 10)).toEqual([
            b.event,
            c.event,
        ]);
        expect(readStreamEventsAfter(db, 'cls', 0, 2)).toEqual([
            a.event,
            b.event,
        ]);
    });

    test('ids keep rising after the newest row is deleted', () => {
        post('cls', 'teacher');
        const b = post('cls', 'teacher');
        db.delete(classroomPost).where(eq(classroomPost.id, b.post.id)).run();
        const c = post('cls', 'teacher');
        expect(c.post.id).toBeGreaterThan(b.post.id);
        expect(latestStreamId(db, 'cls')).toBe(c.post.id);
    });
});
