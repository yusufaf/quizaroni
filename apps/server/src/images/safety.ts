import { type ExtMetadata, textOf } from './license';
import {
    ANATOMY,
    ARTWORK,
    GORE,
    HARMLESS,
    HOUSEKEEPING,
    IN_ART,
    MINORS,
    NUDE,
    PHOTO_OF_PERSON,
    REFUSED,
    SEXUAL,
    type WordList,
} from './safety-words';

/** The fields of Commons' `extmetadata` that the filter reads. */
export const SAFETY_FIELDS = 'Categories|ImageDescription|ObjectName';

export type HiddenReason = 'minors' | 'sexual' | 'nude' | 'gore' | 'unlabelled';

/**
 * One spelling for everything that is compared. Only Latin letters lose their
 * accents: in Japanese, the marks make a different letter.
 */
function fold(text: string): string {
    return text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/\p{Cf}/gu, '')
        .replace(/ß/g, 'ss')
        .normalize('NFD')
        .replace(/(\p{Script=Latin})\p{Mn}+/gu, '$1')
        .normalize('NFC')
        .replace(/_/g, ' ');
}

const LETTER = String.raw`[\p{L}\p{M}]`;

function matcher({ words, parts = [] }: WordList, flags = 'u'): RegExp {
    const pattern = (entry: string) =>
        fold(entry)
            .replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)
            .replace(/ /g, String.raw`[\s\-–]+`)
            .replace(/\*/g, `${LETTER}*`);
    const whole = `(?<!${LETTER})(?:${words.map(pattern).join('|')})(?!${LETTER})`;
    return new RegExp([whole, ...parts.map(pattern)].join('|'), flags);
}

const harmless = matcher(HARMLESS, 'gu');
const minors = matcher(MINORS);
const sexual = matcher(SEXUAL);
const nude = matcher(NUDE);
const gore = matcher(GORE);
const artwork = matcher(ARTWORK);
const anatomy = matcher(ANATOMY);
const inArt = matcher(IN_ART);
const photoOfPerson = matcher(PHOTO_OF_PERSON);
const refused = matcher(REFUSED);

// Commons adds this to any file with an artwork template, photos included.
const NOT_ART = /^artworks without/;

const clean = (text: string) => fold(text).replace(harmless, ' ');

/**
 * Why an image may not be shown or imported, going by what Commons says about
 * it, or undefined when it may. An image Commons says nothing about is hidden.
 */
export function hiddenReason(
    fileTitle: string,
    meta: ExtMetadata
): HiddenReason | undefined {
    const categories = clean(textOf(meta, 'Categories'));
    const title = clean(`${fileTitle} | ${textOf(meta, 'ObjectName')}`);
    const label = `${title} | ${categories}`;
    const all = `${label} | ${clean(textOf(meta, 'ImageDescription'))}`;

    const isSexual = sexual.test(all);
    const isNude = nude.test(all);
    if ((isSexual || isNude) && minors.test(all)) return 'minors';
    if (isSexual) return 'sexual';

    // Only categories can vouch for an image: anyone can title a photo "art".
    const names = categories.split('|').map((name) => name.trim());
    const some = (test: (name: string) => boolean) => names.some(test);
    const isPhoto = photoOfPerson.test(label);
    const isDrawn =
        !isPhoto &&
        (some((name) => artwork.test(name) && !NOT_ART.test(name)) ||
            (some((name) => inArt.test(name)) &&
                !some((name) => nude.test(name) && !inArt.test(name))) ||
            (/\.(png|svg)$/i.test(fileTitle) && anatomy.test(categories)));
    // The license of a copy of an old artwork. Old photos of the dead have it
    // too, so it says nothing about those.
    const isOldArt = !isPhoto && some((name) => name.startsWith('pd-art'));
    if (isNude && !isDrawn && !isOldArt) return 'nude';
    // Descriptions of history photos mention the dead without showing them.
    if (gore.test(label) && !isDrawn) return 'gore';

    const topics = fold(textOf(meta, 'Categories'))
        .split('|')
        .map((name) => name.trim())
        .filter((name) => name && !HOUSEKEEPING.test(name));
    return topics.length === 0 ? 'unlabelled' : undefined;
}

/** Whether a search is for adult images and nothing else. */
export const isRefusedSearch = (words: string): boolean =>
    refused.test(clean(words));
