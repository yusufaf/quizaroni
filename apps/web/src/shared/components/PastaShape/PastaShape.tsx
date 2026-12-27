import { Box } from '@mui/material';
import { DRAWINGS, type PastaShapeName } from './drawings';
import { pastaColors } from './pastaColors';

type Props = {
    name: PastaShapeName;
    /** Width and height, as any CSS length. */
    size?: string;
};

/** Decoration only: the control or text beside it carries the name. */
const PastaShape = ({ name, size = '3rem' }: Props) => (
    <Box
        component="svg"
        viewBox="0 0 48 48"
        fill="none"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        sx={[{ width: size, height: size }, pastaColors]}
    >
        {DRAWINGS[name]}
    </Box>
);

export default PastaShape;
