import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import PptxGenJS from 'pptxgenjs';
import { MIME_TYPES } from 'shared/constants';
import { pageSources } from '../textbookSources';
import { fitText, type TextBox } from './fitText';
import {
    charactersOf,
    cleanText,
    type OfficeFileBuilder,
    textWidth,
    toOfficeSet,
} from './officeText';

const POINTS_PER_INCH = 72;
const INSET = 0.1;
const HEADING_SIZE = 28;
const HEADING_COLUMNS = 50;
// The library ignores 0, and PowerPoint's own gap would push long lists off
// the slide.
const NO_SPACE = 0.01;

// Positions are in inches, on a 13.33 by 7.5 inch slide.
const FULL = { x: 0.75, y: 0.75, w: 11.83, h: 6 };
const COVER_TITLE = { ...FULL, y: 1, h: 2.4 };
const COVER_BODY = { ...FULL, y: 3.6, h: 3.2 };
const HEADING = { x: 0.75, y: 0.4, w: 11.83, h: 0.9 };
const BODY = { x: 0.75, y: 1.5, w: 11.83, h: 5.4 };
// Below every other box, with room for four lines.
const SOURCES = { x: 0.75, y: 6.93, w: 11.83, h: 0.54 };

const boxOf = ({ w, h }: { w: number; h: number }): TextBox => ({
    width: (w - INSET * 2) * POINTS_PER_INCH,
    height: (h - INSET * 2) * POINTS_PER_INCH,
});

/** One line for the top of a slide, ending in an ellipsis if it's cut. */
const toHeading = (text: string): string => {
    const line = text.replace(/\s+/g, ' ').trim();
    if (textWidth(line) <= HEADING_COLUMNS) return line;
    let heading = '';
    for (const character of charactersOf(line)) {
        if (textWidth(heading + character) >= HEADING_COLUMNS) break;
        heading += character;
    }
    return `${heading.trimEnd()}…`;
};

const numbered = (text: string, index: number, total: number): string =>
    total > 1 ? `${text} (${index + 1} of ${total})`.trimStart() : text;

/**
 * pptxgenjs doesn't compress, and puts all of a slide's notes in one paragraph,
 * where PowerPoint ignores line breaks.
 */
const finish = (file: Uint8Array): Uint8Array => {
    const files = unzipSync(file);
    for (const [name, content] of Object.entries(files)) {
        if (!/^ppt\/notesSlides\/[^/]+\.xml$/.test(name)) continue;
        files[name] = strToU8(
            strFromU8(content).replace(/<a:t>[^<]*<\/a:t>/g, (text) =>
                text.replace(
                    /\r?\n/g,
                    '</a:t></a:r></a:p><a:p><a:r><a:rPr lang="en-US"/><a:t>'
                )
            )
        );
    }
    return zipSync(files);
};

export const buildPowerPointFile: OfficeFileBuilder = async (
    studyset,
    options
) => {
    const { includeMetadata, includeNotes, downloadedOn } = options;
    const { title, description, labels, cards } = toOfficeSet(studyset);

    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    pptx.title = title;
    pptx.author = 'Quizaroni';
    pptx.company = 'Quizaroni';
    pptx.theme = { headFontFace: 'Calibri', bodyFontFace: 'Calibri' };

    // Real title placeholders give each slide a name in the outline and to
    // screen readers. A font size set here would override the slides' own.
    const placeholder = (
        type: 'title' | 'body',
        position: typeof FULL,
        style: { align: 'left' | 'center'; valign: 'top' | 'middle' | 'bottom' }
    ) => ({
        placeholder: {
            options: { name: type, type, ...position, ...style },
            text: '',
        },
    });
    const coverTitle = placeholder('title', COVER_TITLE, {
        align: 'center',
        valign: 'bottom',
    });
    // An unfilled placeholder shows as an empty box in PowerPoint's editor.
    pptx.defineSlideMaster({ title: 'Cover', objects: [coverTitle] });
    pptx.defineSlideMaster({
        title: 'Cover with details',
        objects: [
            coverTitle,
            placeholder('body', COVER_BODY, { align: 'center', valign: 'top' }),
        ],
    });
    pptx.defineSlideMaster({
        title: 'Term',
        objects: [
            placeholder('title', FULL, { align: 'center', valign: 'middle' }),
        ],
    });
    pptx.defineSlideMaster({
        title: 'Definition',
        objects: [
            placeholder('title', HEADING, { align: 'left', valign: 'middle' }),
            placeholder('body', BODY, { align: 'left', valign: 'top' }),
        ],
    });

    const sources = pageSources(studyset.credits);
    const addSlide = (masterName: string) => {
        const slide = pptx.addSlide({ masterName });
        if (sources.page.length > 0) {
            slide.addText(
                sources.page.map(({ text, url }, i) => ({
                    text: cleanText(text),
                    options: {
                        breakLine: i < sources.page.length - 1,
                        ...(url && { hyperlink: { url } }),
                    },
                })),
                {
                    ...SOURCES,
                    margin: 0,
                    fontSize: 8,
                    color: '595959',
                    valign: 'bottom',
                }
            );
        }
        return slide;
    };

    let truncated = false;
    const cover = addSlide(
        includeMetadata ? 'Cover with details' : 'Cover'
    );
    const addToCover = (
        name: 'title' | 'body',
        text: string,
        box: TextBox,
        maxFontSize: number
    ) => {
        const { fontSize, parts } = fitText(text, box);
        if (parts.length > 1) truncated = true;
        cover.addText(parts[0]!, {
            placeholder: name,
            fontSize: Math.min(fontSize, maxFontSize),
            paraSpaceBefore: NO_SPACE,
        });
    };
    addToCover('title', title.trim(), boxOf(COVER_TITLE), 44);
    if (includeMetadata) {
        const details = [
            description.trim(),
            labels.length ? `Labels: ${labels.join(', ')}` : '',
            `Downloaded on: ${downloadedOn}`,
        ].filter(Boolean);
        addToCover('body', details.join('\n'), boxOf(COVER_BODY), 24);
    }

    for (const card of cards) {
        // A line break at the end stops the library splitting the others.
        const term = fitText(card.term.trim(), boxOf(FULL));
        for (const part of term.parts) {
            addSlide('Term').addText(part, {
                placeholder: 'title',
                fontSize: term.fontSize,
            });
        }

        const definition = fitText(card.definition.trim(), boxOf(BODY));
        const heading = toHeading(card.term);
        definition.parts.forEach((part, i) => {
            const slide = addSlide('Definition');
            slide.addText(numbered(heading, i, definition.parts.length), {
                placeholder: 'title',
                fontSize: HEADING_SIZE,
                bold: true,
            });
            slide.addText(part, {
                placeholder: 'body',
                fontSize: definition.fontSize,
                paraSpaceBefore: NO_SPACE,
            });
            if (i === 0 && includeNotes && card.notes.length) {
                slide.addNotes(card.notes.join('\n'));
            }
        });
    }

    if (sources.end.length > 0) {
        const list = fitText(
            sources.end.map(({ text }) => cleanText(text)).join('\n'),
            boxOf(BODY)
        );
        list.parts.forEach((part, i) => {
            const slide = addSlide('Definition');
            slide.addText(numbered('Sources', i, list.parts.length), {
                placeholder: 'title',
                fontSize: HEADING_SIZE,
                bold: true,
            });
            slide.addText(part, {
                placeholder: 'body',
                fontSize: list.fontSize,
                paraSpaceBefore: NO_SPACE,
            });
        });
    }

    const file = await pptx.write({ outputType: 'uint8array' });
    const blob = new Blob([finish(file as Uint8Array) as BlobPart], {
        type: MIME_TYPES.PPTX,
    });
    return { blob, truncated };
};
