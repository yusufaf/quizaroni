import type { ExploreSetSummary } from './explore';
import type { UUID } from './primitives';
import type { SubjectId } from './subjects';

// Matches the shapes in the web app's PastaShape.
export const PASTA_IDS = ['ravioli', 'rigatoni', 'farfalle', 'penne', 'fusilli'] as const;

export type PastaId = (typeof PASTA_IDS)[number];

export const isPastaId = (value: unknown): value is PastaId =>
    (PASTA_IDS as readonly unknown[]).includes(value);

export const PROFILE_ABOUT_MAX_CHARS = 160;
export const PROFILE_PINNED_MAX = 3;

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// A scheme, www., or a name with a common ending. Not every ending: "math.It"
// is a missing space, not a link. With a path after it, like "t.me/ada", any
// two letters count.
const LINK =
    /:\/\/|\bwww\.|[\p{L}\p{N}-]\.(?:com|net|org|edu|gov|io|gg|tv|app|dev|xyz|info|ly|link|site|online|shop|be)(?![\p{L}\p{N}])|[\p{L}\p{N}-]\.[a-z]{2}\/[\p{L}\p{N}]/iu;

export type ProfileAboutProblem = 'too_long' | 'email' | 'link';

// Profiles carry no contact details. This catches the obvious ones; reports
// cover the rest.
export function profileAboutProblem(about: string): ProfileAboutProblem | undefined {
    if (about.length > PROFILE_ABOUT_MAX_CHARS) return 'too_long';
    if (EMAIL.test(about)) return 'email';
    return LINK.test(about) ? 'link' : undefined;
}

/** On a public set whose author has a public profile. */
export type AuthorProfile = { username: string; hasAvatar: boolean };

export type ProfileContent = {
    about: string;
    favoriteSubject: SubjectId | null;
    favoritePasta: PastaId | null;
};

export type PublicProfile = ProfileContent &
    AuthorProfile & {
        /** All the person's sets on Explore, the trophy case included. */
        setCount: number;
        pinnedSets: ExploreSetSummary[];
    };

// `total` counts this list, without the trophy case. Left out when the server's
// read hit its item cap.
export type ProfileSetsResponse = {
    items: ExploreSetSummary[];
    nextCursor: string | null;
    total?: number;
};

// Why someone can't have a public profile, or `ok`.
export type ProfileAvailability =
    | 'ok'
    | 'server_off'
    | 'made_by_teacher'
    | 'teachers_only'
    | 'taken_down'
    | 'needs_username';

export type OwnPublicProfile = ProfileContent & {
    availability: ProfileAvailability;
    enabled: boolean;
    /** It has been public at least once. */
    everEnabled: boolean;
    pinnedSets: UUID[];
};
