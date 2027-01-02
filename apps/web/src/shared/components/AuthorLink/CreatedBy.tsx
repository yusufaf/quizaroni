import AuthorLink from './AuthorLink';

// Stands in for the name, to find where a language puts it in the sentence.
const NAME = '\u0000';

type Props = {
    username: string;
    /** Whether the author's public profile is on. */
    hasProfile: boolean;
    /** The sentence in the reader's language, like "Created by turtles". */
    text: (username: string) => string;
};

const CreatedBy = ({ username, hasProfile, text }: Props) => {
    if (!hasProfile) return <>{text(username)}</>;
    const [before, after] = text(NAME).split(NAME);
    return (
        <>
            {before}
            <AuthorLink username={username}>{username}</AuthorLink>
            {after}
        </>
    );
};

export default CreatedBy;
