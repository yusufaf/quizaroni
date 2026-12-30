import { describe, it, expect } from 'vite-plus/test';
import de from 'i18n/locales/de/common.json';
import en from 'i18n/locales/en/common.json';
import es from 'i18n/locales/es/common.json';
import fr from 'i18n/locales/fr/common.json';
import ja from 'i18n/locales/ja/common.json';
import ptBR from 'i18n/locales/pt-BR/common.json';

const flatKeys = (obj: object, prefix = ''): string[] =>
    Object.entries(obj).flatMap(([key, value]) =>
        typeof value === 'object' && value !== null
            ? flatKeys(value, `${prefix}${key}.`)
            : [`${prefix}${key}`]
    );

describe('share strings', () => {
    it('has the same dialogs.share keys in en and es', () => {
        expect(flatKeys(es.dialogs.share).sort()).toEqual(
            flatKeys(en.dialogs.share).sort()
        );
    });

    it.each([
        'linkLabel',
        'copy',
        'copied',
        'copyFailed',
        'intro',
    ] as const)('translates dialogs.share.%s in en and es', (key) => {
        expect(en.dialogs.share[key]).toBeTruthy();
        expect(es.dialogs.share[key]).toBeTruthy();
    });

    it.each(Object.entries({ de, en, es, fr, ja, 'pt-BR': ptBR }))(
        'has the share link strings in %s',
        (_locale, { dialogs, publish }) => {
            const { errors, ...share } = dialogs.share;
            for (const text of [
                share.intro,
                share.anyoneTitle,
                share.anyoneLabel,
                share.anyoneNote,
                share.listedNote,
                share.createLink,
                share.turnOff,
                share.turnOffNote,
                share.linkOff,
                share.linkOffForLicense,
                errors.licenseConflict,
                errors.hidden,
                errors.generic,
                publish.unpublishSuccessLinkOn,
            ]) {
                expect(text).toBeTruthy();
            }
        }
    );
});
