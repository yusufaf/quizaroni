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

    it('joins first and last name columns and ignores the rest', () => {
        const ava = {
            ok: true,
            students: [{ name: 'Ava Nguyen', username: null }],
        };
        expect(
            rosterFromCsv([
                ['Last name', 'First name', 'Student ID'],
                ['Nguyen', 'Ava', '1'],
            ])
        ).toEqual(ava);
        expect(
            rosterFromCsv([
                ['First name', 'Last name'],
                ['Ava', 'Nguyen'],
            ])
        ).toEqual(ava);
        expect(
            rosterFromCsv([
                ['Student ID', 'Last_Name', 'FIRST NAME', 'Username'],
                ['1', 'Nguyen', 'Ava', 'ava_n'],
            ])
        ).toEqual({
            ok: true,
            students: [{ name: 'Ava Nguyen', username: 'ava_n' }],
        });
    });

    it.each([
        ['Surname', 'Forename'],
        ['Family name', 'Given name'],
        ['Last', 'First'],
        ['Last name', 'First'],
        ['Last', 'First name'],
        ['Student Last Name', 'Student First Name'],
        ['Student Surname', 'Student Forename'],
        ['StudentLastName', 'StudentFirstName'],
        ['Surname', 'Name'],
        ['Name', 'First name'],
        ['Surname', 'Given names'],
        ['Last name', 'First names'],
        ['Surname', 'Forenames'],
        ['Last name', 'First name(s)'],
    ])('reads %s, %s as last and first name', (last, first) => {
        expect(
            rosterFromCsv([
                [last, first],
                ['Nguyen', 'Ava'],
            ])
        ).toEqual({
            ok: true,
            students: [{ name: 'Ava Nguyen', username: null }],
        });
    });

    it.each([
        [
            ['Last name', 'Preferred first name'],
            ['Nguyen', 'Ava'],
        ],
        [
            ['Last name', 'Legal first name'],
            ['Nguyen', 'Ava'],
        ],
        [
            ['Last name', 'Grade'],
            ['Nguyen', 'Ava'],
        ],
        [
            ['First name', 'Preferred last name'],
            ['Ava', 'Nguyen'],
        ],
        [
            ['Student ID', 'Pupil name', 'Username'],
            ['1001', 'Ava Nguyen', 'ava_n'],
        ],
        [['Username'], ['ava_n']],
    ])('refuses %j, where part of the name is not known', (header, row) => {
        expect(rosterFromCsv([header, row])).toEqual({
            ok: false,
            reason: 'no_name',
        });
    });

    it.each([
        ['Students Name'],
        ["Student's Name"],
        ['Student\u2019s Name'],
        ["Students' Name"],
    ])('reads %s as the name', (header) => {
        expect(rosterFromCsv([[header], ['Ava Nguyen']])).toEqual({
            ok: true,
            students: [{ name: 'Ava Nguyen', username: null }],
        });
    });

    it.each([
        // Name is the first name, unless it already has the surname in it.
        ['Name,Surname', 'Ava,Nguyen', 'Ava Nguyen'],
        ['Name,Surname', 'Ava Nguyen,Nguyen', 'Ava Nguyen'],
        ['Name,Surname', 'James,James', 'James James'],
        ['Name,Last initial', 'Mary Ann,A', 'Mary Ann A'],
        ['Name,Last initial', 'Ava Nguyen,N.', 'Ava Nguyen N.'],
        ['Name,Last initial', 'Ava N.,N', 'Ava N.'],
        ['First name,Last initial,Last name', 'Ava,N,Nguyen', 'Ava Nguyen'],
        ['First name,Last name', 'Ava, ', 'Ava'],
        ['First name,Grade', 'Ava,9', 'Ava'],
        ['Student ID,Student Name,Username', '1,Ava Nguyen,', 'Ava Nguyen'],
        ['Name,First name,Last name', 'Ava N,Ava,Nguyen', 'Ava N'],
        ['Pupil,Username,', 'Ava Nguyen,,', 'Ava Nguyen'],
    ])('with the header %s reads %s as %s', (header, row, name) => {
        expect(rosterFromCsv([header.split(','), row.split(',')])).toEqual({
            ok: true,
            students: [{ name, username: null }],
        });
    });

    it('without a header asks what two columns are', () => {
        const rows = [[' Ada ', ' ada_l '], ['Bo']];
        expect(rosterFromCsv(rows)).toEqual({ ok: false, reason: 'columns' });
        expect(rosterFromCsv(rows, 'name_username')).toEqual({
            ok: true,
            students: [
                { name: 'Ada', username: 'ada_l' },
                { name: 'Bo', username: null },
            ],
        });
    });

    it('without a header joins the names in the order given', () => {
        const ava = {
            ok: true,
            students: [{ name: 'Ava Nguyen', username: null }],
        };
        expect(rosterFromCsv([['Nguyen', 'Ava']])).toEqual({
            ok: false,
            reason: 'columns',
        });
        expect(rosterFromCsv([['Nguyen', 'Ava']], 'last_first')).toEqual(ava);
        expect(rosterFromCsv([['Ava', 'Nguyen']], 'first_last')).toEqual(ava);
    });

    it('without a header reads one column as names', () => {
        expect(rosterFromCsv([['Ada'], ['Bo', ' ']])).toEqual({
            ok: true,
            students: [
                { name: 'Ada', username: null },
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
        const nameHeader = ['Last name', 'First name'];
        expect(rosterFromCsv([nameHeader])).toEqual({
            ok: false,
            reason: 'empty',
        });
        expect(
            rosterFromCsv([
                nameHeader,
                ...Array.from({ length: 100 }, () => ['Nguyen', 'Ava']),
            ]).ok
        ).toBe(true);
        const many = Array.from({ length: 101 }, (_, i) => [`S${i}`]);
        expect(rosterFromCsv(many)).toEqual({ ok: false, reason: 'too_many' });
        expect(rosterFromCsv(many.slice(1)).ok).toBe(true);
        expect(rosterFromCsv(many.map((row) => [...row, 'x']))).toEqual({
            ok: false,
            reason: 'too_many',
        });
    });
});
