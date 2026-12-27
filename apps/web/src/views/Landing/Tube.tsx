import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import type { SystemStyleObject } from '@mui/system';
import type { Theme } from '@mui/material/styles';
import { useId } from 'react';
import { PASTA_INK, PASTA_TUBE } from 'shared/theme/pasta';

// Units are CSS pixels at full size.
export const TUBE_WIDTH = 236;
const HALF = TUBE_WIDTH / 2;
const RIM_X = TUBE_WIDTH * 0.19;
const RIM_WALL = TUBE_WIDTH * 0.085;
const HOLE_X = RIM_X - RIM_WALL * 0.62;
const HOLE_Y = HALF - RIM_WALL;
const RIDGES = [-0.3, -0.15, 0, 0.15, 0.3];

const useTubeColors = () => {
    const { palette } = useTheme();
    if (palette.other.highContrast) {
        return {
            body: palette.background.paper,
            rim: palette.background.paper,
            ridge: palette.text.primary,
            hole: palette.text.primary,
            edge: palette.text.primary,
        };
    }
    return {
        ...PASTA_TUBE,
        hole: palette.mode === 'dark' ? '#101115' : PASTA_INK,
        edge: undefined,
    };
};

type Bend = { radius: number; drop: number };

// The centre line shifted by `offset`: along, then around the bend and down.
const route = (offset: number, start: number, length: number, bend?: Bend) =>
    bend
        ? `M${start} ${offset}H${length}A${bend.radius - offset} ${bend.radius - offset} 0 0 1 ${length + bend.radius - offset} ${bend.radius}V${bend.drop}`
        : `M${start} ${offset}H${length}`;

type TubeEndProps = {
    /** The inside goes behind the card and the outside in front of it. */
    layer: 'inside' | 'outside';
    length: number;
    bend?: Bend;
    sx?: SystemStyleObject<Theme>;
};

/** One open end facing left, its opening centred on the element's corner. */
export const TubeEnd = ({ layer, length, bend, sx = {} }: TubeEndProps) => {
    const colors = useTubeColors();
    const id = useId();
    const edge = { stroke: colors.edge, strokeWidth: colors.edge ? 4 : 0 };
    const box = {
        x: -RIM_X - 6,
        y: -HALF - 6,
        width: length + (bend?.radius ?? 0) + HALF + RIM_X + 12,
        height: (bend?.drop ?? HALF) + HALF + 12,
    };

    return (
        <Box
            component="svg"
            viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
            width={box.width}
            height={box.height}
            fill="none"
            aria-hidden="true"
            sx={[
                {
                    position: 'absolute',
                    left: box.x,
                    top: box.y,
                    pointerEvents: 'none',
                },
                sx,
            ]}
        >
            {layer === 'inside' ? (
                <>
                    <ellipse rx={RIM_X} ry={HALF} fill={colors.rim} {...edge} />
                    <ellipse rx={HOLE_X} ry={HOLE_Y} fill={colors.hole} />
                </>
            ) : (
                <>
                    <mask id={`${id}hole`} maskUnits="userSpaceOnUse" {...box}>
                        <rect {...box} fill="#fff" />
                        <ellipse rx={HOLE_X} ry={HOLE_Y} fill="#000" />
                    </mask>
                    <clipPath id={`${id}near`}>
                        <rect
                            x={0}
                            y={-HALF - 4}
                            width={RIM_X + 6}
                            height={TUBE_WIDTH + 8}
                        />
                    </clipPath>
                    <g mask={`url(#${id}hole)`}>
                        {colors.edge && (
                            <path
                                d={route(0, 0, length, bend)}
                                stroke={colors.edge}
                                strokeWidth={TUBE_WIDTH}
                            />
                        )}
                        <path
                            d={route(0, 0, length, bend)}
                            stroke={colors.body}
                            strokeWidth={TUBE_WIDTH - (colors.edge ? 8 : 0)}
                        />
                        <ellipse
                            rx={RIM_X}
                            ry={HALF}
                            fill={colors.rim}
                            clipPath={`url(#${id}near)`}
                            {...edge}
                        />
                        {RIDGES.map((ridge, i) => (
                            <path
                                key={ridge}
                                d={route(
                                    ridge * TUBE_WIDTH,
                                    RIM_X + 14 + (i % 2) * 16,
                                    length,
                                    bend
                                )}
                                stroke={colors.ridge}
                                strokeWidth={TUBE_WIDTH * 0.022}
                                strokeLinecap="round"
                            />
                        ))}
                    </g>
                </>
            )}
        </Box>
    );
};

/** The bent tube's lower end, which opens downwards. */
export const TubeTail = ({ length }: { length: number }) => {
    const colors = useTubeColors();
    const edge = { stroke: colors.edge, strokeWidth: colors.edge ? 4 : 0 };
    const height = length + RIM_X + 4;

    return (
        <Box
            component="svg"
            viewBox={`0 0 ${TUBE_WIDTH} ${height}`}
            width={TUBE_WIDTH}
            height={height}
            fill="none"
            aria-hidden="true"
            sx={{ display: 'block', overflow: 'visible' }}
        >
            <rect
                y={-2}
                width={TUBE_WIDTH}
                height={length + 2}
                fill={colors.body}
            />
            {colors.edge && (
                <path
                    d={`M2 -2V${length}M${TUBE_WIDTH - 2} -2V${length}`}
                    {...edge}
                />
            )}
            {RIDGES.map((ridge, i) => (
                <path
                    key={ridge}
                    d={`M${HALF - ridge * TUBE_WIDTH} 0V${length - RIM_X - 14 - (i % 2) * 16}`}
                    stroke={colors.ridge}
                    strokeWidth={TUBE_WIDTH * 0.022}
                    strokeLinecap="round"
                />
            ))}
            <ellipse
                cx={HALF}
                cy={length}
                rx={HALF - (colors.edge ? 2 : 0)}
                ry={RIM_X}
                fill={colors.rim}
                {...edge}
            />
            <ellipse
                cx={HALF}
                cy={length}
                rx={HOLE_Y}
                ry={HOLE_X}
                fill={colors.hole}
            />
        </Box>
    );
};

/** A short piece, open on the right. */
export const TubePiece = ({ sx = {} }: { sx?: SystemStyleObject<Theme> }) => {
    const colors = useTubeColors();
    const edge = { stroke: colors.edge, strokeWidth: colors.edge ? 6 : 0 };
    const right = 330 - RIM_X;

    return (
        <Box
            component="svg"
            viewBox={`-3 -3 336 ${TUBE_WIDTH + 6}`}
            fill="none"
            aria-hidden="true"
            sx={[{ display: 'block', flex: 'none' }, sx]}
        >
            <path
                d={`M${right} 0H${RIM_X}a${RIM_X} ${HALF} 0 0 0 0 ${TUBE_WIDTH}H${right}`}
                fill={colors.body}
                {...edge}
            />
            <ellipse
                cx={right}
                cy={HALF}
                rx={RIM_X}
                ry={HALF}
                fill={colors.rim}
                {...edge}
            />
            <ellipse
                cx={right}
                cy={HALF}
                rx={HOLE_X}
                ry={HOLE_Y}
                fill={colors.hole}
            />
            {RIDGES.map((ridge, i) => (
                <path
                    key={ridge}
                    d={`M${RIM_X * (0.65 + (i % 2) * 0.4)} ${HALF + ridge * TUBE_WIDTH}H${right - RIM_X - 14 - (i % 2) * 16}`}
                    stroke={colors.ridge}
                    strokeWidth={TUBE_WIDTH * 0.022}
                    strokeLinecap="round"
                />
            ))}
        </Box>
    );
};
