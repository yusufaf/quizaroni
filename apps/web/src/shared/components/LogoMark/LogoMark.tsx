import { Box } from '@mui/material';
import { pastaColors } from 'shared/components/PastaShape/pastaColors';
import logo from '../../../../brand/logo.svg?raw';

type Props = {
    label: string;
    /** Width and height, as any CSS length. */
    size?: string;
};

/**
 * The logo, from the same file as the app icons. It is inline rather than an
 * <img> so that its outline can follow the theme.
 */
const LogoMark = ({ label, size = '2.5rem' }: Props) => (
    <Box
        role="img"
        aria-label={label}
        sx={[
            { color: 'text.primary', '& svg': { display: 'block' } },
            pastaColors,
            { width: size, height: size },
        ]}
        dangerouslySetInnerHTML={{ __html: logo }}
    />
);

export default LogoMark;
