import { Box } from '@mui/material';
import { DRAWINGS, type PastaShapeName } from './drawings';
import { pastaColors } from './pastaColors';

type Props = {
    name: PastaShapeName;
    /** Width and height, as any CSS length. */
    size?: string;
    /** Out of 48, the width of the drawing. */
    strokeWidth?: string;
};

/** Decoration only: the control or text beside it carries the name. */
const PastaShape = ({ name, size = '3rem', strokeWidth = '2.4' }: Props) => (
    <Box
        component="svg"
        viewBox="0 0 48 48"
        fill="none"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        sx={[{ width: size, height: size }, pastaColors]}
    >
        {DRAWINGS[name]}
    </Box>
);

export default PastaShape;
