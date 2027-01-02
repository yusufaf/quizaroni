import { Avatar } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { publicAvatarUrl } from 'state/api/publicProfileAPI';

type Props = {
    /** Null on sets whose author has no username. */
    username: string | null;
    hasAvatar?: boolean;
    sx?: SxProps<Theme>;
};

/**
 * Someone else's preset picture, or their initial. Decorative: the username
 * beside it carries the name.
 */
const PublicAvatar = ({ username, hasAvatar = false, sx }: Props) => (
    <Avatar
        component="span"
        aria-hidden="true"
        alt=""
        src={username && hasAvatar ? publicAvatarUrl(username) : undefined}
        sx={[
            {
                // Most presets are transparent. On the image, so the initial
                // keeps the theme's colors.
                '& .MuiAvatar-img': {
                    backgroundColor: 'other.accentFill.main',
                },
            },
            ...(Array.isArray(sx) ? sx : [sx]),
        ]}
    >
        {username ? username.charAt(0).toUpperCase() : null}
    </Avatar>
);

export default PublicAvatar;
