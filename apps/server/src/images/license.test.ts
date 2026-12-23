import { describe, expect, test } from 'bun:test';
import { type ExtMetadata, textOf, toCredit } from './license';

const meta = (fields: Record<string, string>): ExtMetadata =>
    Object.fromEntries(
        Object.entries(fields).map(([name, value]) => [name, { value }])
    );

// Fields as Wikimedia Commons really sends them.
const BY_SA = {
    License: 'cc-by-sa-4.0',
    LicenseShortName: 'CC BY-SA 4.0',
    LicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    Artist: '<a href="//commons.wikimedia.org/wiki/User:Rama" title="User:Rama">Rama</a> &amp; Musée Bolo',
    Restrictions: '',
};
const CC0 = {
    License: 'cc0',
    LicenseShortName: 'CC0',
    LicenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en',
    Artist: 'DePiep',
};
const PD = { License: 'pd', LicenseShortName: 'Public domain' };

describe('textOf', () => {
    test('turns HTML into one line of text', () => {
        const html =
            '<style>a{}</style><p>Ana<br>B. &#39;Bo&#x27;</p>\n<b>C</b>&lt;i&gt;';
        expect(textOf(meta({ Artist: html }), 'Artist')).toBe(
            "Ana B. 'Bo' C<i>"
        );
    });

    test('leaves out text the page hides', () => {
        const html =
            '<span>Unknown author</span><span style="display: none;">Unknown author</span>';
        expect(textOf(meta({ Artist: html }), 'Artist')).toBe('Unknown author');
    });

    test('is empty for a missing or odd field', () => {
        expect(textOf({}, 'Artist')).toBe('');
        expect(textOf({ Artist: { value: 7 } }, 'Artist')).toBe('');
    });
});

describe('toCredit', () => {
    test('credits a CC BY-SA image', () => {
        expect(toCredit(meta(BY_SA))).toEqual({
            author: 'Rama & Musée Bolo',
            license: 'CC BY-SA 4.0',
            licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
        });
    });

    test('prefers the wording the author asked for', () => {
        const credit = toCredit(meta({ ...BY_SA, Attribution: 'Foto: Rama' }));
        expect(credit?.author).toBe('Foto: Rama');
    });

    test('upgrades an http licence link', () => {
        expect(toCredit(meta(CC0))?.licenseUrl).toBe(
            'https://creativecommons.org/publicdomain/zero/1.0/deed.en'
        );
    });

    test('keeps other restrictions', () => {
        const credit = toCredit(meta({ ...PD, Restrictions: 'trademarked' }));
        expect(credit?.restrictions).toBe('trademarked');
    });

    test('public domain needs no author or link, and gets no empty keys', () => {
        expect(Object.entries(toCredit(meta(PD)) ?? {})).toEqual([
            ['license', 'Public domain'],
        ]);
    });

    test.each(['cc-by-2.0', 'cc-by-4.0', 'cc-by-sa-1.0', 'cc-by-sa-2.0-fr'])(
        'allows %s',
        (License) => expect(toCredit(meta({ ...BY_SA, License }))).toBeDefined()
    );

    test.each([
        '',
        'cc-by-nc-4.0',
        'cc-by-nd-4.0',
        'cc-by-nc-sa-4.0',
        'cc-by-sa',
        'cc-by-sa-4.0-nc',
        'xcc-by-4.0',
        'cc0-ish',
        'gfdl',
    ])('refuses %p', (License) => {
        expect(toCredit(meta({ ...BY_SA, License }))).toBeUndefined();
    });

    test('refuses CC BY-SA whose link goes somewhere else', () => {
        const LicenseUrl = 'https://creativecommons.org.evil.example/by-sa';
        expect(toCredit(meta({ ...BY_SA, LicenseUrl }))).toBeUndefined();
    });

    test.each(['Artist', 'LicenseUrl', 'LicenseShortName'] as const)(
        'refuses CC BY-SA without %s',
        (field) => {
            expect(toCredit(meta({ ...BY_SA, [field]: '' }))).toBeUndefined();
        }
    );
});
