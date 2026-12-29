/** The languages offered for a set. An imported set can hold any other tag. */
const OFFERED = `
    af sq am ar hy az eu be bn bs bg my ca zh-CN zh-TW hr cs da nl en eo et
    fil fi fr gl ka de el grc gu he hi hu is id ga it ja kn kk km ko lo la
    lv lt mk ms ml mr mn ne no fa pl pt pt-BR pa ro ru sa sr si sk sl es
    es-MX sw sv ta te th tr uk ur uz vi cy yi zu
`
    .trim()
    .split(/\s+/);

/** A language's name in the app's language, or its tag if it has none. */
export function languageName(tag: string, locale: string): string {
    try {
        return (
            new Intl.DisplayNames([locale], { type: 'language' }).of(tag) ?? tag
        );
    } catch {
        return tag;
    }
}

/** The languages to choose from, by name, always with the current one. */
export function languageOptions(
    locale: string,
    current?: string
): { tag: string; name: string }[] {
    const tags = new Set(current ? [...OFFERED, current] : OFFERED);
    return [...tags]
        .map((tag) => ({ tag, name: languageName(tag, locale) }))
        .sort((a, b) => a.name.localeCompare(b.name, locale));
}
