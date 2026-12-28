/**
 * Cloze deletions in Anki note fields (`{{c1::answer::hint}}`), ported from
 * Anki's `rslib/src/cloze.rs` so each imported card reads as it does in Anki:
 * the first `::` inside a deletion starts its hint, deletions can nest and
 * belong to several cards (`{{c1,2::…}}`), a `}}` inside a MathJax expression
 * only closes a deletion opened in that same expression, and a deletion still
 * open at the end of the field is dropped. Works on raw field HTML.
 */

export type Cloze = {
    ordinals: number[];
    nodes: ClozeNode[];
    hint: string | null;
};

export type ClozeNode = string | Cloze;

type Token =
    | { kind: 'open'; ordinals: number[] }
    | { kind: 'close' }
    | { kind: 'text'; text: string };

const OPEN_MARKER = /\{\{c([\d,]*)::/y;
const MATHJAX_DELIMITERS = [
    ['\\(', '\\)'],
    ['\\[', '\\]'],
] as const;
const MAX_OPEN_CLOZES = 10;

/** Matches an open marker at `index`, returning its ordinals and length. */
const matchOpen = (
    text: string,
    index: number
): { ordinals: number[]; length: number } | null => {
    OPEN_MARKER.lastIndex = index;
    const match = OPEN_MARKER.exec(text);
    if (!match) return null;
    const ordinals = [
        ...new Set(
            (match[1] ?? '')
                .split(',')
                .filter((part) => part !== '')
                .map(Number)
        ),
    ].sort((a, b) => a - b);
    if (ordinals.length === 0) return null;
    return { ordinals, length: match[0].length };
};

const tokenize = (text: string): Token[] => {
    // Which MathJax expression we're in, and for each open cloze the
    // expression it was opened in.
    const state: {
        current: { close: string; id: number } | null;
        nextId: number;
    } = { current: null, nextId: 0 };
    const clozeRegions: (number | null)[] = [];
    const canClose = () =>
        state.current === null || clozeRegions.at(-1) === state.current.id;
    const consumeDelimiter = (index: number): number | null => {
        const { current } = state;
        if (current === null) {
            for (const [open, close] of MATHJAX_DELIMITERS) {
                // An unterminated delimiter is plain text, so it can't
                // swallow the cloze's closing marker.
                if (
                    text.startsWith(open, index) &&
                    text.includes(close, index + open.length)
                ) {
                    state.current = { close, id: state.nextId };
                    state.nextId += 1;
                    return open.length;
                }
            }
            return null;
        }
        if (text.startsWith(current.close, index)) {
            state.current = null;
            return current.close.length;
        }
        return null;
    };

    const tokens: Token[] = [];
    let index = 0;
    while (index < text.length) {
        const open = matchOpen(text, index);
        if (open) {
            clozeRegions.push(state.current?.id ?? null);
            tokens.push({ kind: 'open', ordinals: open.ordinals });
            index += open.length;
            continue;
        }
        if (canClose() && text.startsWith('}}', index)) {
            clozeRegions.pop();
            tokens.push({ kind: 'close' });
            index += 2;
            continue;
        }
        const start = index;
        while (index < text.length) {
            if (
                matchOpen(text, index) ||
                (canClose() && text.startsWith('}}', index))
            ) {
                break;
            }
            index += consumeDelimiter(index) ?? 1;
        }
        tokens.push({ kind: 'text', text: text.slice(start, index) });
    }
    return tokens;
};

/** Parses a field into text and (possibly nested) cloze deletions. */
export const parseClozes = (html: string): ClozeNode[] => {
    const open: Cloze[] = [];
    const output: ClozeNode[] = [];
    tokenize(html).forEach((token) => {
        if (token.kind === 'open') {
            if (open.length < MAX_OPEN_CLOZES) {
                open.push({ ordinals: token.ordinals, nodes: [], hint: null });
            }
            return;
        }
        if (token.kind === 'text') {
            const cloze = open.at(-1);
            if (!cloze) {
                output.push(token.text);
                return;
            }
            let { text } = token;
            if (!text.startsWith('image-occlusion:')) {
                const split = text.indexOf('::');
                if (split !== -1) {
                    cloze.hint = text.slice(split + 2);
                    text = text.slice(0, split);
                }
            }
            cloze.nodes.push(text);
            return;
        }
        const cloze = open.pop();
        if (!cloze) {
            output.push('}}');
            return;
        }
        (open.at(-1)?.nodes ?? output).push(cloze);
    });
    return output;
};

const collectNumbers = (nodes: ClozeNode[], numbers: Set<number>): void => {
    nodes.forEach((node) => {
        if (typeof node === 'string') return;
        node.ordinals.forEach((ordinal) => {
            if (ordinal !== 0) numbers.add(ordinal);
        });
        collectNumbers(node.nodes, numbers);
    });
};

/** The card numbers a field's deletions belong to, ascending, 0 excluded. */
export const clozeNumbers = (html: string): number[] => {
    const numbers = new Set<number>();
    collectNumbers(parseClozes(html), numbers);
    return [...numbers].sort((a, b) => a - b);
};

const clozedText = (cloze: Cloze): string =>
    cloze.nodes
        .map((node) => (typeof node === 'string' ? node : clozedText(node)))
        .join('');

/** Text whose end is the start of a line in a <pre>, inline tags aside. */
const ENDS_AT_LINE_START =
    /(?:\n|<\/?(?:br|div|p|pre)\b[^>]*>)(?:<[^>]+>)*$/i;
/** Text that opens with a newline, inline tags aside. */
const OPENS_WITH_NEWLINE = /^(?:<[^>]+>)*[ \t\r]*\n/;

/**
 * The question side of card `n` for a field, and the text of each of its
 * deletions. Card `n`'s deletions become `[hint]` or `[...]`, the others
 * show their text. Null when no deletion belongs to card `n`.
 */
export const renderCloze = (
    html: string,
    n: number
): { question: string; answers: string[] } | null => {
    let active = false;
    const render = (node: ClozeNode): string => {
        if (typeof node === 'string') return node;
        if (node.ordinals.includes(n)) {
            active = true;
            return `[${node.hint ?? '...'}]`;
        }
        return node.nodes.map(render).join('');
    };
    const nodes = parseClozes(html);
    const question = nodes.map(render).join('');
    if (!active) return null;
    const answers: string[] = [];
    // Keep the pre context when the opening tag lies outside the deletion.
    // An answer from the middle of a line has padding, not indentation.
    let inPre = false;
    let before = '';
    const collect = (node: ClozeNode) => {
        if (typeof node === 'string') {
            for (const tag of node.matchAll(/<(\/?)pre\b[^>]*>/gi)) {
                inPre = !tag[1];
            }
            before = node || before;
            return;
        }
        if (node.ordinals.includes(n)) {
            const text = clozedText(node);
            const indented =
                inPre &&
                (ENDS_AT_LINE_START.test(before) ||
                    OPENS_WITH_NEWLINE.test(text));
            answers.push(indented ? `<pre>${text}</pre>` : text);
        }
        node.nodes.forEach(collect);
    };
    nodes.forEach(collect);
    return { question, answers };
};

/** Joins a card's answers as Anki's type-the-answer does. */
export const joinClozeAnswers = (answers: string[]): string => {
    if (answers.length === 0) return '';
    if (answers.every((answer) => answer === answers[0])) {
        return answers[0] as string;
    }
    return answers.join(', ');
};
