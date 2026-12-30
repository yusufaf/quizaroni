import { Avatar } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { getUserInitial } from 'shared/utilities/userInitial';
import { useGetUser } from 'state/api/usersAPI';

type Props = {
    /** Width and height in rem. */
    size: number;
    sx?: SxProps<Theme>;
};

/**
 * The signed-in user's picture, or their initial. Decorative: the control
 * around it carries the name. Render it only when signed in, because it loads
 * the user.
 */
const UserAvatar = ({ size, sx }: Props) => {
    const { data } = useGetUser();
    const user = data?.user;

    return (
        <Avatar
            component="span"
            aria-hidden="true"
            alt=""
            src={user?.metadata.avatar?.value}
            sx={[
                {
                    width: `${size}rem`,
                    height: `${size}rem`,
                    fontSize: `${size / 2}rem`,
                    // Most preset avatars are transparent. On the image, so
                    // the initial keeps the theme's colors.
                    '& .MuiAvatar-img': { backgroundColor: 'grey' },
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {user && getUserInitial(user)}
        </Avatar>
    );
};

export default UserAvatar;
