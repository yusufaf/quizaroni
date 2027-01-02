import type { ReactNode } from 'react';
import { Link } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { Link as RouterLink } from 'react-router-dom';
import { profilePath } from 'shared/utilities/profilePaths';

type Props = { username: string; children: ReactNode; sx?: SxProps<Theme> };

/** Leads to the author's public profile. Underlined, so it shows without color. */
const AuthorLink = ({ username, children, sx }: Props) => (
    <Link
        component={RouterLink}
        to={profilePath(username)}
        color="inherit"
        underline="always"
        sx={[
            {
                display: 'inline-flex',
                alignItems: 'center',
                // The smallest target WCAG 2.2 allows.
                minHeight: '1.5rem',
                '&:hover': { color: 'other.primaryText' },
            },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    >
        {children}
    </Link>
);

export default AuthorLink;
