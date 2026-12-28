type Person = {
    name: string;
    username: string | null;
    email: string | null;
};

// Display names aren't unique, and acting on the wrong account is slow or
// impossible to undo.
export const ownerLabel = ({ name, username, email }: Person): string => {
    const handle = username ? `@${username}` : email;
    return handle ? `${name} (${handle})` : name;
};
