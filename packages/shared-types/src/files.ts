import type { ImageCredit } from './imageCredit';

export type FileMetadata = {
    key: string;
    name: string;
    signedURL: string;
    size: number;
    uploadedAt?: string;
    /**
     * Read from the file's bytes by the server on upload. Missing on files
     * stored before it was recorded. The editor only took images then, so
     * treat those as images.
     */
    contentType?: string;
};

export type CardFileMetadata = FileMetadata & {
    association: 'term' | 'definition';
    /** Set on images that came from a library of free images. */
    credit?: ImageCredit;
};
