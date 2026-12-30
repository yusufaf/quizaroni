/** The letters in these texts that a plain Latin keyboard doesn't have. */
export const accentedLetters = (texts: string[], lang?: string): string[] => {
    const found = new Set<string>();
    for (const text of texts) {
        for (const letter of text.normalize('NFC').toLowerCase()) {
            if (/\p{Script=Latin}/u.test(letter) && !/[a-zªº]/.test(letter)) {
                found.add(letter);
            }
        }
    }
    return [...found].sort((a, b) => a.localeCompare(b, lang));
};
