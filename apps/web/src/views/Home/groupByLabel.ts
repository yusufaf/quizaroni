import type { Studyset } from 'shared/types';

export type LabelFolder = { label: string; studysets: Studyset[] };

/** The folder the URL has open. A null label is the unlabeled sets. */
export type OpenFolder = { label: string | null };

// Two params, so a real label called "Unlabeled" can't clash.
export const LABEL_PARAM = 'label';
export const UNLABELED_PARAM = 'unlabeled';

export function folderFromParams(params: URLSearchParams): OpenFolder | null {
    const label = params.get(LABEL_PARAM);
    if (label !== null) return { label: label.trim() };
    return params.get(UNLABELED_PARAM) === '1' ? { label: null } : null;
}

export function folderHref(label: string | null): string {
    const param =
        label === null ? [UNLABELED_PARAM, '1'] : [LABEL_PARAM, label];
    return `/?${new URLSearchParams([param])}`;
}

/**
 * One folder per label, by name. Labels come from the profile and from the
 * sets, since a label typed in the set editor isn't on the profile. Labels
 * stored before saves trimmed them can be padded or blank, so they are trimmed
 * here and blank ones ignored.
 */
export function groupByLabel(
    studysets: Studyset[],
    profileLabels: string[],
    locale: string
): { folders: LabelFolder[]; unlabeled: Studyset[] } {
    const clean = (labels: string[] = []) =>
        new Set(labels.map((label) => label.trim()).filter(Boolean));

    const byLabel = new Map<string, Studyset[]>();
    for (const label of clean(profileLabels)) byLabel.set(label, []);

    const unlabeled: Studyset[] = [];
    for (const studyset of studysets) {
        const labels = clean(studyset.labels);
        if (labels.size === 0) unlabeled.push(studyset);
        for (const label of labels) {
            const sets = byLabel.get(label);
            if (sets) sets.push(studyset);
            else byLabel.set(label, [studyset]);
        }
    }

    const { compare } = new Intl.Collator(locale, { numeric: true });
    const folders = [...byLabel]
        .map(([label, sets]) => ({ label, studysets: sets }))
        .sort((a, b) => compare(a.label, b.label));
    return { folders, unlabeled };
}
