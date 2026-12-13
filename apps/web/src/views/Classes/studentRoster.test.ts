import { describe, expect, it } from 'vite-plus/test';
import { rosterFromCsv } from './studentRoster';

describe('rosterFromCsv', () => {
    it('reads a name,username header', () => {
        expect(
            rosterFromCsv([
                ['name', 'username'],
                ['Ada Lovelace', 'ada_l'],
                ['Bo', ''],
            ])
        ).toEqual({
            ok: true,
            students: [
                { name: 'Ada Lovelace', username: 'ada_l' },
                { name: 'Bo', username: null },
            ],
        });
    });

    it('reads the columns in either order, ignoring case and extras', () => {
        expect(
            rosterFromCsv([
                ['Username', 'Grade', ' NAME '],
                ['ada_l', '9', 'Ada'],
            ])
        ).toEqual({ ok: true, students: [{ name: 'Ada', username: 'ada_l' }] });
    });

    it('takes "Student Name" as the name next to a username column', () => {
        expect(
            rosterFromCsv([
                ['Student Name', 'username'],
                ['Ada', 'ada_l'],
            ])
        ).toEqual({ ok: true, students: [{ name: 'Ada', username: 'ada_l' }] });
        expect(
            rosterFromCsv([
                ['username', 'Full name'],
                ['ada_l', 'Ada'],
            ])
        ).toEqual({ ok: true, students: [{ name: 'Ada', username: 'ada_l' }] });
    });

    it('a name header alone has no username column', () => {
        expect(
            rosterFromCsv([
                ['Name', 'Notes'],
                ['Ada', 'front row'],
            ])
        ).toEqual({ ok: true, students: [{ name: 'Ada', username: null }] });
    });

    it('without a header reads name then username', () => {
        expect(rosterFromCsv([[' Ada ', ' ada_l '], ['Bo']])).toEqual({
            ok: true,
            students: [
                { name: 'Ada', username: 'ada_l' },
                { name: 'Bo', username: null },
            ],
        });
    });

    it('refuses an empty file or one over the limit', () => {
        expect(rosterFromCsv([])).toEqual({ ok: false, reason: 'empty' });
        expect(rosterFromCsv([['name']])).toEqual({
            ok: false,
            reason: 'empty',
        });
        const many = Array.from({ length: 101 }, (_, i) => [`S${i}`]);
        expect(rosterFromCsv(many)).toEqual({ ok: false, reason: 'too_many' });
        expect(rosterFromCsv(many.slice(1)).ok).toBe(true);
    });
});
