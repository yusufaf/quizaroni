import { lineCount } from './officeText';

/** A text box, in points. */
export type TextBox = { width: number; height: number };

export type FittedText = {
    fontSize: number;
    /** The text of each slide, in order. */
    parts: string[];
};

// Smaller text is hard to read from the back of a room, so a text that doesn't
// fit at the smallest size goes on to another slide.
const MIN_FONT_SIZE = 24;
const FONT_SIZES = [54, 44, 36, 28, MIN_FONT_SIZE];

/** Roughly how much text a box holds at a font size. */
export const capacityOf = (box: TextBox, fontSize: number) => ({
    // A letter is about half as wide as its font size. The rest is slack for
    // words that wrap whole.
    columns: Math.floor((box.width / (fontSize * 0.5)) * 0.9),
    lines: Math.floor(box.height / (fontSize * 1.2)),
});

/** Splits text into parts of at most `maxLines` lines, between words. */
export const splitText = (
    text: string,
    columns: number,
    maxLines: number
): string[] => {
    const fits = (part: string) =>
        lineCount(part.trimEnd(), columns) <= maxLines;
    const parts: string[] = [];
    let current = '';
    const add = (piece: string) => {
        if (current && !fits(current + piece)) {
            parts.push(current.trimEnd());
            current = piece.trimStart();
        } else current += piece;
    };
    for (const word of text.match(/\s*\S+/g) ?? []) {
        // Languages without spaces make one very long "word". Spreading it
        // keeps each emoji whole.
        if (fits(word.trimStart())) add(word);
        else for (const character of word) add(character);
    }
    if (current || !parts.length) parts.push(current);
    return parts;
};

/** Picks the largest size that fits one slide, or splits at the smallest. */
export const fitText = (text: string, box: TextBox): FittedText => {
    const fontSize =
        FONT_SIZES.find((size) => {
            const { columns, lines } = capacityOf(box, size);
            return lineCount(text, columns) <= lines;
        }) ?? MIN_FONT_SIZE;
    const { columns, lines } = capacityOf(box, fontSize);
    return { fontSize, parts: splitText(text, columns, lines) };
};
