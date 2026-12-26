// What Windows-1252 puts at 0x80-0x9f, in order. A space marks an unused code.
const WINDOWS_1252 = '€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ';

/**
 * The text as jsPDF's built-in fonts need it, or null when they can't print
 * it. They read Windows-1252, but jsPDF writes only the low byte of anything
 * past U+00FF, so a curly quote has to be sent as its Windows-1252 code.
 */
export const toStandardFontText = (text: string): string | null => {
    const encoded = text.normalize('NFC').replace(/[^\x20-\xff]/g, (char) => {
        const index = WINDOWS_1252.indexOf(char);
        return index === -1 ? char : String.fromCharCode(0x80 + index);
    });
    // Codes the text already held at 0x80-0x9f are control characters, but
    // they print as nothing worse than the wrong symbol.
    return /^[\x20-\x7e\x80-\xff]*$/.test(encoded) ? encoded : null;
};

/**
 * Break text into lines that fit, at spaces where there are any. Japanese has
 * none, so a line may also end between any two characters.
 */
export function wrapMeasured(
    text: string,
    maxWidth: number,
    measure: (text: string) => number
): string[] {
    const lines: string[] = [];
    let line = '';
    for (const { segment } of new Intl.Segmenter().segment(text)) {
        if (line && measure(line + segment) > maxWidth) {
            const space = line.lastIndexOf(' ');
            const end = segment === ' ' || space <= 0 ? line.length : space;
            lines.push(line.slice(0, end));
            line = line.slice(end).trimStart();
        }
        if (line || segment !== ' ') line += segment;
    }
    if (line) lines.push(line);
    return lines;
}

export type TextStyle = {
    fontSize: number;
    bold: boolean;
    italic: boolean;
    color: string;
};

// Drawn larger than shown, so it stays sharp in print.
const SCALE = 4;

const RTL_LETTER =
    /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

let canvas: HTMLCanvasElement | undefined;

const contextFor = ({ fontSize, bold, italic }: TextStyle) => {
    canvas ??= document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get canvas context');
    ctx.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${fontSize * SCALE}px Helvetica, Arial, sans-serif`;
    return { canvas, ctx };
};

/** The width in points of text drawn with the browser's fonts. */
export const measureCanvasText = (text: string, style: TextStyle): number =>
    contextFor(style).ctx.measureText(text).width / SCALE;

/** One line drawn with the browser's fonts, sizes in points. */
export function drawCanvasText(
    text: string,
    style: TextStyle
): { dataURL: string; width: number; height: number } {
    // Slanted letters lean past their measured width.
    const width = Math.ceil(
        measureCanvasText(text, style) + style.fontSize * 0.2
    );
    const height = Math.ceil(style.fontSize * 1.4);
    const { canvas } = contextFor(style);
    // Resizing clears the canvas and its settings.
    canvas.width = width * SCALE;
    canvas.height = height * SCALE;
    const { ctx } = contextFor(style);
    // The first letter with a direction sets the line's, as in dir="auto".
    const firstLetter = /\p{L}/u.exec(text)?.[0] ?? '';
    ctx.direction = RTL_LETTER.test(firstLetter) ? 'rtl' : 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = style.color;
    ctx.fillText(text, 0, style.fontSize * SCALE);
    return { dataURL: canvas.toDataURL('image/png'), width, height };
}
