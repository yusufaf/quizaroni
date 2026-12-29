import { describe, expect, it } from 'vite-plus/test';
import type { TeacherStatusResponse } from 'state/api/teacherAPI';
import { teacherHintKind } from './teacherHintKind';

type On = Extract<TeacherStatusResponse, { enabled: true }>;

const on = (o: Partial<On> = {}): On => ({
    enabled: true,
    policy: 'admin_approved',
    status: 'none',
    createdByTeacher: false,
    ...o,
});

describe('teacherHintKind', () => {
    it('is nothing while the status loads or classes are off', () => {
        expect(teacherHintKind(undefined, false)).toBeNull();
        expect(teacherHintKind({ enabled: false }, false)).toBeNull();
    });

    it('is nothing for an account a teacher made for a student', () => {
        const student = on({ createdByTeacher: true });
        expect(teacherHintKind(student, false)).toBeNull();
        expect(
            teacherHintKind({ ...student, policy: 'self_declared' }, false)
        ).toBeNull();
        expect(
            teacherHintKind({ ...student, status: 'pending' }, false)
        ).toBeNull();
    });

    it("is nothing when an older server doesn't say who made the account", () => {
        expect(
            teacherHintKind(on({ createdByTeacher: undefined }), false)
        ).toBeNull();
    });

    it('is nothing for a teacher', () => {
        expect(teacherHintKind(on({ status: 'approved' }), false)).toBeNull();
    });

    it('says a request is waiting', () => {
        expect(teacherHintKind(on({ status: 'pending' }), false)).toBe(
            'pending'
        );
    });

    it('offers to turn features on where nobody has to approve', () => {
        expect(teacherHintKind(on({ policy: 'self_declared' }), false)).toBe(
            'turnOn'
        );
        // An admin's own request is approved at once.
        expect(teacherHintKind(on(), true)).toBe('turnOn');
    });

    it('offers to ask where an admin approves', () => {
        expect(teacherHintKind(on(), false)).toBe('ask');
    });
});
