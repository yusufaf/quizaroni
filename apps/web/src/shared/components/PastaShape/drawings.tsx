import type { ReactNode } from 'react';

export type PastaShapeName =
    | 'ravioli'
    | 'rigatoni'
    | 'farfalle'
    | 'penne'
    | 'fusilli';

// Drawn on a 48-unit grid. pastaColors gives the classes their colours.
export const DRAWINGS: Record<PastaShapeName, ReactNode> = {
    ravioli: (
        <>
            <path
                className="pasta-fill pasta-line"
                d="M6 6A3.6 3.6 0 0 1 13.2 6A3.6 3.6 0 0 1 20.4 6A3.6 3.6 0 0 1 27.6 6A3.6 3.6 0 0 1 34.8 6A3.6 3.6 0 0 1 42 6A3.6 3.6 0 0 1 42 13.2A3.6 3.6 0 0 1 42 20.4A3.6 3.6 0 0 1 42 27.6A3.6 3.6 0 0 1 42 34.8A3.6 3.6 0 0 1 42 42A3.6 3.6 0 0 1 34.8 42A3.6 3.6 0 0 1 27.6 42A3.6 3.6 0 0 1 20.4 42A3.6 3.6 0 0 1 13.2 42A3.6 3.6 0 0 1 6 42A3.6 3.6 0 0 1 6 34.8A3.6 3.6 0 0 1 6 27.6A3.6 3.6 0 0 1 6 20.4A3.6 3.6 0 0 1 6 13.2A3.6 3.6 0 0 1 6 6Z"
            />
            <path
                className="pasta-detail"
                d="M17 13.5Q24 11.5 31 13.5Q34.5 13.5 34.5 17Q36.5 24 34.5 31Q34.5 34.5 31 34.5Q24 36.5 17 34.5Q13.5 34.5 13.5 31Q11.5 24 13.5 17Q13.5 13.5 17 13.5Z"
            />
        </>
    ),
    rigatoni: (
        <>
            <path
                className="pasta-line"
                d="M9.3 7.3L5.1 11.5A7.4 7.4 0 0 0 15.5 21.9L19.7 17.7"
            />
            <circle className="pasta-line" cx="14.5" cy="12.5" r="7.4" />
            <circle
                className="pasta-line"
                cx="14.5"
                cy="12.5"
                r="3.4"
                strokeWidth="1.8"
            />
            <path
                className="pasta-fill pasta-line"
                d="M31.3 7.3L27.1 11.5A7.4 7.4 0 0 0 37.5 21.9L41.7 17.7"
            />
            <circle
                className="pasta-fill pasta-line"
                cx="36.5"
                cy="12.5"
                r="7.4"
            />
            <circle className="pasta-solid" cx="36.5" cy="12.5" r="3.4" />
            <path
                className="pasta-line"
                d="M9.3 29.3L5.1 33.5A7.4 7.4 0 0 0 15.5 43.9L19.7 39.7"
            />
            <circle className="pasta-line" cx="14.5" cy="34.5" r="7.4" />
            <circle
                className="pasta-line"
                cx="14.5"
                cy="34.5"
                r="3.4"
                strokeWidth="1.8"
            />
            <path
                className="pasta-line"
                d="M31.3 29.3L27.1 33.5A7.4 7.4 0 0 0 37.5 43.9L41.7 39.7"
            />
            <circle className="pasta-line" cx="36.5" cy="34.5" r="7.4" />
            <circle
                className="pasta-line"
                cx="36.5"
                cy="34.5"
                r="3.4"
                strokeWidth="1.8"
            />
        </>
    ),
    farfalle: (
        <>
            <path
                className="pasta-fill pasta-line"
                d="M5 9L8.2 13L5 17L8.2 20.5L5 24L8.2 27.5L5 31L8.2 35L5 39Q17 35 22 29.5Q24 28 26 29.5Q31 35 43 39L39.8 35L43 31L39.8 27.5L43 24L39.8 20.5L43 17L39.8 13L43 9Q31 13 26 18.5Q24 20 22 18.5Q17 13 5 9Z"
            />
            <path
                className="pasta-detail"
                d="M22.2 19.5Q19.6 24 22.2 28.5M25.8 19.5Q28.4 24 25.8 28.5M18.4 24H12.5M29.6 24H35.5"
            />
        </>
    ),
    penne: (
        <>
            <g transform="translate(24 24) scale(1) rotate(-45)">
                <path
                    className="pasta-fill pasta-line"
                    d="M-10 -7.5H23L10 7.5H-23C-25.5 6.5 -13 -7.5 -10 -7.5Z"
                />
                <ellipse
                    className="pasta-fill pasta-line"
                    cx="16.5"
                    cy="0"
                    rx="9.9"
                    ry="4.2"
                    transform="rotate(-49.1 16.5 0)"
                />
                <ellipse
                    className="pasta-solid"
                    cx="16.5"
                    cy="0"
                    rx="6.7"
                    ry="1.9"
                    transform="rotate(-49.1 16.5 0)"
                />
                <path
                    className="pasta-detail"
                    d="M-7 -2.8H8M-11 2.8H4"
                    strokeWidth="2"
                />
            </g>
        </>
    ),
    fusilli: (
        <>
            <g transform="rotate(20 24 24) translate(24 24) scale(0.93) translate(-24 -24)">
                <g transform="translate(0 11.5)">
                    <path
                        className="pasta-shade pasta-line"
                        d="M34.5 -0.6L33.7 0.7L31.4 2L28 3.1L24 4L20 4.7L16.6 5.1L14.3 5.4L13.5 5.6L13.5 13.1L14.3 12.9L16.6 12.6L20 12.2L24 11.5L28 10.6L31.4 9.5L33.7 8.2L34.5 6.9Z"
                    />
                    <path
                        className="pasta-shade pasta-line"
                        d="M34.5 11.9L33.7 13.2L31.4 14.5L28 15.6L24 16.5L20 17.2L16.6 17.6L14.3 17.9L13.5 18.1L13.5 25.6L14.3 25.4L16.6 25.1L20 24.7L24 24L28 23.1L31.4 22L33.7 20.7L34.5 19.4Z"
                    />
                    <path
                        className="pasta-fill pasta-line"
                        d="M13.5 -6.9L14.3 -6.7L16.6 -6.4L20 -5.9L24 -5.3L28 -4.4L31.4 -3.2L33.7 -2L34.5 -0.6L34.5 6.9L33.7 5.5L31.4 4.3L28 3.1L24 2.3L20 1.6L16.6 1.1L14.3 0.8L13.5 0.6Z"
                    />
                    <path
                        className="pasta-fill pasta-line"
                        d="M13.5 5.6L14.3 5.8L16.6 6.1L20 6.6L24 7.3L28 8.1L31.4 9.3L33.7 10.5L34.5 11.9L34.5 19.4L33.7 18L31.4 16.8L28 15.6L24 14.8L20 14.1L16.6 13.6L14.3 13.3L13.5 13.1Z"
                    />
                    <path
                        className="pasta-fill pasta-line"
                        d="M13.5 18.1L14.3 18.3L16.6 18.6L20 19.1L24 19.8L28 20.6L31.4 21.8L33.7 23L34.5 24.4L34.5 31.9L33.7 30.5L31.4 29.3L28 28.1L24 27.3L20 26.6L16.6 26.1L14.3 25.8L13.5 25.6Z"
                    />
                </g>
            </g>
        </>
    ),
};
