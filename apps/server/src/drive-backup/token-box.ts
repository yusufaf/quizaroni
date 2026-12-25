import {
    createCipheriv,
    createDecipheriv,
    hkdfSync,
    randomBytes,
} from 'node:crypto';

const IV_BYTES = 12;
const TAG_BYTES = 16;

// The key comes from the Google client secret, which is only in the
// environment, so a copy of the database alone can't open a token. The user's
// id is bound in, so a token moved to another row doesn't open either.
export class TokenBox {
    private readonly key: Buffer;

    constructor(clientSecret: string) {
        this.key = Buffer.from(
            hkdfSync('sha256', clientSecret, '', 'quizaroni-drive-backup', 32)
        );
    }

    seal(token: string, userId: string): string {
        const iv = randomBytes(IV_BYTES);
        const cipher = createCipheriv('aes-256-gcm', this.key, iv);
        cipher.setAAD(Buffer.from(userId));
        const sealed = Buffer.concat([
            cipher.update(token, 'utf8'),
            cipher.final(),
        ]);
        return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString(
            'base64url'
        );
    }

    /** Null when the client secret has changed or the value is damaged. */
    open(value: string, userId: string): string | null {
        try {
            const bytes = Buffer.from(value, 'base64url');
            const decipher = createDecipheriv(
                'aes-256-gcm',
                this.key,
                bytes.subarray(0, IV_BYTES),
                { authTagLength: TAG_BYTES }
            );
            decipher.setAAD(Buffer.from(userId));
            decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
            return Buffer.concat([
                decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
                decipher.final(),
            ]).toString('utf8');
        } catch {
            return null;
        }
    }
}
