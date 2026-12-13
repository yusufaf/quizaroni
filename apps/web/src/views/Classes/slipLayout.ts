// Credential slips (#275): one grid that fits inside the printable area of
// both Letter and A4, so nobody has to pick a paper size.
export const PAPER_MM = {
    letter: { width: 215.9, height: 279.4 },
    a4: { width: 210, height: 297 },
} as const;

export const SLIP_LAYOUT = {
    pageMarginMm: 12,
    columns: 2,
    rows: 5,
    slipWidthMm: 90,
    slipHeightMm: 48,
    gapMm: 3,
} as const;

export const SLIPS_PER_PAGE = SLIP_LAYOUT.columns * SLIP_LAYOUT.rows;

const span = (count: number, size: number, gap: number) =>
    count * size + (count - 1) * gap;

export const fitsPaper = (paper: { width: number; height: number }) => {
    const { pageMarginMm, columns, rows, slipWidthMm, slipHeightMm, gapMm } =
        SLIP_LAYOUT;
    return (
        span(columns, slipWidthMm, gapMm) <= paper.width - 2 * pageMarginMm &&
        span(rows, slipHeightMm, gapMm) <= paper.height - 2 * pageMarginMm
    );
};

export const chunk = <T>(items: T[], size: number): T[][] => {
    const pages: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        pages.push(items.slice(i, i + size));
    }
    return pages;
};
