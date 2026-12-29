import { describe, expect, it } from 'vite-plus/test';
import { pickVoice } from './pickVoice';

const voice = (voiceURI: string, lang: string, flags = {}) => ({
    voiceURI,
    lang,
    default: false,
    localService: false,
    ...flags,
});
const english = voice('english', 'en-US', { default: true });
const spain = voice('spain', 'es-ES', { localService: true });
const mexico = voice('mexico', 'es_MX');
const voices = [english, spain, mexico];

describe('pickVoice', () => {
    it('prefers the exact region, also as Android writes it', () => {
        expect(pickVoice(voices, { lang: 'es-MX' })).toBe(mexico);
    });

    it('takes another region of the language', () => {
        expect(pickVoice(voices, { lang: 'es' })).toBe(spain);
        expect(pickVoice([english, mexico], { lang: 'es-ES' })).toBe(mexico);
    });

    it("keeps the account's voice when it speaks the language", () => {
        const options = { lang: 'es-ES', preferredURI: 'mexico' };
        expect(pickVoice(voices, options)).toBe(mexico);
    });

    it("falls back to the account's voice", () => {
        const options = { lang: 'fr', preferredURI: 'english' };
        expect(pickVoice(voices, options)).toBe(english);
        expect(pickVoice(voices, { lang: 'fr' })).toBeUndefined();
    });

    it("uses the account's voice when no language is set", () => {
        expect(pickVoice(voices, { preferredURI: 'mexico' })).toBe(mexico);
        expect(pickVoice(voices, {})).toBeUndefined();
    });

    it.each([
        ['no', 'nb-NO'],
        ['id', 'in_ID'],
        ['he', 'iw-IL'],
        ['zh-TW', 'cmn-Hant-TW'],
    ])('knows that %s is also %s', (lang, code) => {
        const other = voice('other', code);
        expect(pickVoice([english, other], { lang })).toBe(other);
    });

    it("doesn't read Mandarin in Cantonese", () => {
        const cantonese = voice('cantonese', 'zh-HK');
        const mandarin = voice('mandarin', 'zh-CN');
        const options = { lang: 'zh-TW', preferredURI: 'cantonese' };
        expect(pickVoice([cantonese, mandarin], options)).toBe(mandarin);
        expect(pickVoice([cantonese], { lang: 'zh-CN' })).toBeUndefined();
    });

    it("doesn't take a language whose code only starts the same", () => {
        expect(
            pickVoice([voice('x', 'fil-PH')], { lang: 'fi' })
        ).toBeUndefined();
    });
});
