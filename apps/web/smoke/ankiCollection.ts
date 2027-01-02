import initSqlJs from 'sql.js';

// An Anki collection: schema 11 keeps deck names in col.decks, schema 18 in
// a decks table with levels separated by \x1f.
export async function buildCollection(
    schema: 11 | 18,
    decks: { id: number; name: string }[],
    notes: {
        tags: string;
        flds: string;
        did: number;
        /** Days from the collection's creation to a review; none if new. */
        due?: number;
    }[],
    created = 0
): Promise<Uint8Array> {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(
        'CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, tags TEXT, flds TEXT)'
    );
    db.run(
        'CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER, type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER, factor INTEGER, reps INTEGER, lapses INTEGER, odue INTEGER, odid INTEGER, data TEXT)'
    );
    db.run(
        'CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, conf TEXT, decks TEXT)'
    );
    notes.forEach((note, index) => {
        db.run('INSERT INTO notes (id, tags, flds) VALUES (?, ?, ?)', [
            index + 1,
            note.tags,
            note.flds,
        ]);
        const [type, ivl, factor, reps] =
            note.due === undefined ? [0, 0, 0, 0] : [2, 30, 2500, 5];
        db.run(
            "INSERT INTO cards (nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, data) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, 0, 0, 0, '')",
            [
                index + 1,
                note.did,
                type,
                type,
                note.due ?? index,
                ivl,
                factor,
                reps,
            ]
        );
    });
    if (schema === 11) {
        db.run(
            "INSERT INTO col (id, crt, conf, decks) VALUES (1, ?, '{}', ?)",
            [
                created,
                JSON.stringify(
                    Object.fromEntries(decks.map((deck) => [deck.id, deck]))
                ),
            ]
        );
    } else {
        db.run(
            "INSERT INTO col (id, crt, conf, decks) VALUES (1, ?, '{}', '')",
            [created]
        );
        db.run('CREATE TABLE decks (id INTEGER PRIMARY KEY, name TEXT)');
        decks.forEach((deck) =>
            db.run('INSERT INTO decks (id, name) VALUES (?, ?)', [
                deck.id,
                deck.name,
            ])
        );
    }
    const bytes = db.export();
    db.close();
    return bytes;
}
