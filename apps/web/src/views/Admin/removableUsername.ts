export type RemovableUsername = { id: string; username: string; email: string };

/** Null without an email address: the username is then the only way to sign in. */
export const removableUsername = ({
    id,
    username,
    email,
}: {
    id: string;
    username: string | null;
    email: string | null;
}): RemovableUsername | null =>
    username !== null && email !== null ? { id, username, email } : null;
