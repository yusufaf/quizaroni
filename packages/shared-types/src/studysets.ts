import type { Timestamp, UUID } from './primitives';
import type { CardFileMetadata } from './files';
import type { SubjectId } from './subjects';
import type { SetLanguages } from './setLanguages';
import type { TextbookCredit } from './textbookCredit';

export type ViewSetLayout = 'list' | 'grid';

export type Note = {
    text: string;
    noteUUID: UUID;
    createdAt?: Timestamp;
};

export type Card = {
    backgroundColor?: string;
    categories: string[];
    definition: string;
    files: CardFileMetadata[];
    important: boolean;
    notes: Note[];
    term: string;
    textColor?: string;
    cardUUID: UUID;
};

export type PrintConfig = {
    layout: 'flashcard' | 'list' | 'grid';
    includeNotes: boolean;
    includeFiles: boolean;
    includeCategories: boolean;
    showColors: boolean;
    importantOnly: boolean;
};

export type StudysetMetadata = SetLanguages & {
    backgroundColorVisible: boolean;
    contentOnly?: boolean;
    cardCountVisible?: boolean;
    cardIndexVisible?: boolean;
    customLabelTerminology: string;
    customTerminology: string;
    labelTerminology: string;
    notesDrawerInitial: string;
    notesDrawerPosition: 'left' | 'right';
    notesSortBy?: 'alphabetical' | 'date' | 'cardOrder';
    notesSortDirection?: 'asc' | 'desc';
    printConfig?: PrintConfig;
    publiclyViewable: boolean;
    terminology: string;
    textColorVisible: boolean;
    /** The textbook chapter the set was made from. */
    textbook?: { slug: string; chapter: number };
    viewSetLayout?: ViewSetLayout;
};

/**
 * Fields common to both the API's persisted DynamoDB record and the web
 * client's in-memory shape. The API composes its own `Studyset` on top
 * (adding PK/SK/updatedAt); the web client adds an optional updatedAt from
 * responses.
 */
export type StudysetBase = {
    cards: Card[];
    categories: string[];
    createdAt: Timestamp;
    /** The open textbooks its cards came from. A save can only add to them. */
    credits?: TextbookCredit[];
    description: string;
    favorited?: boolean;
    labels: string[];
    lastViewed: Timestamp;
    metadata: StudysetMetadata;
    publishedAt?: Timestamp;
    /** Counts content changes; a save names the one it was built from. */
    revision?: number;
    /** Set while anyone with the link can open it. Owner only. */
    shareToken?: string;
    studysetUUID: UUID;
    subject?: SubjectId;
    title: string;
    userUUID: UUID;
    /** Null for a Logto account without a username (#226). */
    username: string | null;
};
