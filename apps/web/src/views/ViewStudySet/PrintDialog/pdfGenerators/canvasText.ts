// jsPDF's built-in fonts hold Latin-1 only; other characters print as garbage.
export const isStandardFontText = (text: string): boolean =>
    /^[\x20-\x7e\xa0-\xff]*$/.test(text);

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

// Drawn larger than shown, so it stays sharp in print.
const SCALE = 4;

/** Text drawn with the browser's fonts, one picture a line, sizes in points. */
export function drawTextLines(
    text: string,
    maxWidth: number,
    fontSize: number
): { dataURL: string; width: number; height: number }[] {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get canvas context');
    const font = `${fontSize * SCALE}px Helvetica, Arial, sans-serif`;
    ctx.font = font;
    const measure = (value: string) => ctx.measureText(value).width / SCALE;

    return wrapMeasured(text, maxWidth, measure).map((line) => {
        const width = Math.ceil(measure(line));
        const height = Math.ceil(fontSize * 1.4);
        // Resizing clears the canvas and its settings.
        canvas.width = width * SCALE;
        canvas.height = height * SCALE;
        ctx.font = font;
        ctx.fillStyle = '#000000';
        ctx.fillText(line, 0, fontSize * SCALE);
        return { dataURL: canvas.toDataURL('image/png'), width, height };
    });
}
