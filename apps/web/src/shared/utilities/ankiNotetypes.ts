/**
 * Anki note types: which fields a note has and which of them each card's
 * template shows. Schema 15 and later keep them in the `notetypes`, `fields`
 * and `templates` tables, with protobuf `config` blobs; older collections
 * keep them in the `col.models` JSON. Field names are localized in Anki, so
 * fields are mapped through the templates that reference them, not by name.
 */

type Database = import('sql.js').Database;

export type ProtoFields = Map<number, (number | Uint8Array)[]>;

/**
 * Decodes the top level of a protobuf message: field number to its values.
 * Throws on a truncated buffer or an unknown wire type.
 */
export const readProto = (bytes: Uint8Array): ProtoFields => {
    const fields: ProtoFields = new Map();
    let pos = 0;
    const need = (count: number) => {
        if (pos + count > bytes.length) throw new Error('Truncated protobuf');
    };
    const varint = (): number => {
        let value = 0;
        let scale = 1;
        for (;;) {
            need(1);
            const byte = bytes[pos] as number;
            pos += 1;
            // Multiplication, not bit shifts, which would wrap at 32 bits.
            value += (byte & 0x7f) * scale;
            if (byte < 0x80) return value;
            scale *= 128;
            if (scale > 2 ** 63) throw new Error('Varint too long');
        }
    };
    while (pos < bytes.length) {
        const key = varint();
        const field = Math.floor(key / 8);
        const wire = key % 8;
        let value: number | Uint8Array;
        if (wire === 0) {
            value = varint();
        } else if (wire === 2) {
            const length = varint();
            need(length);
            value = bytes.subarray(pos, pos + length);
            pos += length;
        } else if (wire === 1 || wire === 5) {
            const length = wire === 1 ? 8 : 4;
            need(length);
            pos += length;
            continue;
        } else {
            throw new Error(`Unsupported protobuf wire type ${wire}`);
        }
        const values = fields.get(field);
        if (values) values.push(value);
        else fields.set(field, [value]);
    }
    return fields;
};

export const protoString = (fields: ProtoFields, field: number): string => {
    const value = fields.get(field)?.[0];
    return value instanceof Uint8Array ? new TextDecoder().decode(value) : '';
};

export const protoNumber = (fields: ProtoFields, field: number): number => {
    const value = fields.get(field)?.[0];
    return typeof value === 'number' ? value : 0;
};

export type AnkiTemplate = { qfmt: string; afmt: string };

export type AnkiNotetype = {
    cloze: boolean;
    imageOcclusion: boolean;
    /** Indexed by field ord. */
    fieldNames: string[];
    /** Keyed by template ord. */
    templates: Map<number, AnkiTemplate>;
};

export type TemplateRef = {
    field: string;
    filters: string[];
    conditional: boolean;
};

/** The field references in a card template, classified as Anki does. */
export const templateRefs = (template: string): TemplateRef[] =>
    [
        ...template
            .replace(/<!--[\s\S]*?-->/g, '')
            .matchAll(/\{\{([\s\S]*?)\}\}/g),
    ].map((match) => {
        const tag = (match[1] ?? '').replace(/^\{+/, '').trim();
        if (tag.length >= 2 && '#^/'.includes(tag[0] as string)) {
            return {
                field: tag.slice(1).trim(),
                filters: [],
                conditional: true,
            };
        }
        const parts = tag.split(':');
        return {
            field: parts.at(-1) as string,
            filters: parts.slice(0, -1),
            conditional: false,
        };
    });

const fieldOrds = (notetype: AnkiNotetype, refs: TemplateRef[]): number[] => [
    ...new Set(
        refs
            .map((ref) => notetype.fieldNames.indexOf(ref.field))
            .filter((ord) => ord >= 0)
    ),
];

/**
 * The fields card `ord` shows on its front and, beyond those, on its back,
 * in template order. A `type:` or `hint:` reference on the front shows an
 * answer box or a hint link rather than the field, so it isn't the front.
 */
export const cardFields = (
    notetype: AnkiNotetype,
    ord: number
): { front: number[]; back: number[] } => {
    const template = notetype.templates.get(ord);
    if (!template) return { front: [0], back: [1] };
    let front = fieldOrds(
        notetype,
        templateRefs(template.qfmt).filter(
            (ref) =>
                !ref.conditional &&
                !ref.filters.includes('type') &&
                !ref.filters.includes('hint')
        )
    );
    if (front.length === 0) front = [0];
    let back = fieldOrds(
        notetype,
        templateRefs(template.afmt).filter((ref) => !ref.conditional)
    ).filter((field) => !front.includes(field));
    if (back.length === 0) {
        const count = Math.max(notetype.fieldNames.length, 2);
        const first = [...Array(count).keys()].find(
            (field) => !front.includes(field)
        );
        back = first === undefined ? [] : [first];
    }
    return { front, back };
};

/** The fields a cloze note type's template reads deletions from. */
export const clozeFields = (notetype: AnkiNotetype): number[] => {
    const firstOrd = Math.min(...notetype.templates.keys());
    const template = notetype.templates.get(firstOrd);
    const fields = template
        ? fieldOrds(
              notetype,
              templateRefs(template.qfmt).filter(
                  (ref) => !ref.conditional && ref.filters.includes('cloze')
              )
          )
        : [];
    return fields.length > 0 ? fields : [0];
};

/**
 * Fields the templates only test (`{{#Add Reverse}}`) and never show: flags,
 * not content.
 */
export const conditionalOnlyFields = (notetype: AnkiNotetype): Set<number> => {
    const refs = [...notetype.templates.values()].flatMap((template) => [
        ...templateRefs(template.qfmt),
        ...templateRefs(template.afmt),
    ]);
    const shown = new Set(
        fieldOrds(
            notetype,
            refs.filter((r) => !r.conditional)
        )
    );
    return new Set(
        fieldOrds(
            notetype,
            refs.filter((ref) => ref.conditional)
        ).filter((field) => !shown.has(field))
    );
};

/**
 * Anki declares names `COLLATE unicase`, a collation sql.js doesn't have, and
 * sql.js can't plan queries on the schema-15 `fields` and `templates` tables
 * (`without rowid`, with unique indexes on those names). Switching the
 * declarations to `nocase` lets them be read. This edits only the in-memory
 * copy being parsed.
 */
export const relaxUnicase = (db: Database): void => {
    const found = db.exec(
        "SELECT 1 FROM sqlite_master WHERE sql LIKE '%COLLATE unicase%'"
    );
    if (found.length === 0) return;
    db.run('PRAGMA writable_schema = ON');
    db.run(
        "UPDATE sqlite_master SET sql = replace(replace(sql, 'COLLATE unicase', 'COLLATE nocase'), 'collate unicase', 'COLLATE nocase') WHERE sql LIKE '%COLLATE unicase%'"
    );
    db.run('PRAGMA writable_schema = RESET');
};

export const hasTable = (db: Database, name: string): boolean =>
    db.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [
        name,
    ]).length > 0;

const blob = (value: unknown): Uint8Array =>
    value instanceof Uint8Array ? value : new Uint8Array();

const readSchema15 = (db: Database): Map<number, AnkiNotetype> => {
    const notetypes = new Map<number, AnkiNotetype>();
    const rows = db.exec('SELECT id, config FROM notetypes')[0]?.values ?? [];
    rows.forEach(([id, config]) => {
        try {
            const fields = readProto(blob(config));
            notetypes.set(Number(id), {
                cloze: protoNumber(fields, 1) === 1,
                imageOcclusion: protoNumber(fields, 9) === 6,
                fieldNames: [],
                templates: new Map(),
            });
        } catch {
            // An unreadable config leaves the note type unknown: by position.
        }
    });
    // Fields and templates come together or not at all: names without
    // templates (or the reverse) would map every card front to back.
    try {
        const fieldNames = new Map<number, string[]>();
        const fieldRows =
            db.exec('SELECT ntid, ord, name FROM fields ORDER BY ntid, ord')[0]
                ?.values ?? [];
        fieldRows.forEach(([ntid, ord, name]) => {
            const names = fieldNames.get(Number(ntid)) ?? [];
            names[Number(ord)] = String(name ?? '');
            fieldNames.set(Number(ntid), names);
        });
        const templates = new Map<number, Map<number, AnkiTemplate>>();
        const templateRows =
            db.exec(
                'SELECT ntid, ord, config FROM templates ORDER BY ntid, ord'
            )[0]?.values ?? [];
        templateRows.forEach(([ntid, ord, config]) => {
            const fields = readProto(blob(config));
            const list = templates.get(Number(ntid)) ?? new Map();
            list.set(Number(ord), {
                qfmt: protoString(fields, 1),
                afmt: protoString(fields, 2),
            });
            templates.set(Number(ntid), list);
        });
        notetypes.forEach((notetype, id) => {
            notetype.fieldNames = Array.from(
                fieldNames.get(id) ?? [],
                (name) => name ?? ''
            );
            notetype.templates = templates.get(id) ?? new Map();
        });
    } catch {
        // Kind and stock kind alone still split cloze notes and skip Image
        // Occlusion; fields map by position.
    }
    return notetypes;
};

type LegacyModel = {
    id?: unknown;
    type?: unknown;
    originalStockKind?: unknown;
    flds?: { name?: unknown; ord?: unknown }[];
    tmpls?: { ord?: unknown; qfmt?: unknown; afmt?: unknown }[];
};

const readSchema11 = (db: Database): Map<number, AnkiNotetype> => {
    const notetypes = new Map<number, AnkiNotetype>();
    const json = String(
        db.exec('SELECT models FROM col')[0]?.values[0]?.[0] ?? ''
    );
    const models = JSON.parse(json || '{}') as Record<string, LegacyModel>;
    Object.entries(models).forEach(([key, model]) => {
        const fieldNames: string[] = [];
        (Array.isArray(model?.flds) ? model.flds : []).forEach((field, i) => {
            const ord = typeof field?.ord === 'number' ? field.ord : i;
            fieldNames[ord] = typeof field?.name === 'string' ? field.name : '';
        });
        const templates = new Map<number, AnkiTemplate>();
        (Array.isArray(model?.tmpls) ? model.tmpls : []).forEach(
            (template, i) => {
                templates.set(
                    typeof template?.ord === 'number' ? template.ord : i,
                    {
                        qfmt:
                            typeof template?.qfmt === 'string'
                                ? template.qfmt
                                : '',
                        afmt:
                            typeof template?.afmt === 'string'
                                ? template.afmt
                                : '',
                    }
                );
            }
        );
        notetypes.set(Number(model?.id ?? key), {
            cloze: model?.type === 1,
            imageOcclusion: model?.originalStockKind === 6,
            fieldNames: Array.from(fieldNames, (name) => name ?? ''),
            templates,
        });
    });
    return notetypes;
};

/**
 * Reads every note type in the collection, keyed by id. Returns an empty map
 * if they can't be read, so notes fall back to field positions.
 */
export const readNotetypes = (db: Database): Map<number, AnkiNotetype> => {
    try {
        return hasTable(db, 'notetypes') ? readSchema15(db) : readSchema11(db);
    } catch {
        return new Map();
    }
};
