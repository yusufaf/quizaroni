// Real names and counts from two free books, as Quizaroni listed them on
// 2027-01-01, and the first words of one lesson. The credits must show in the
// pictures.

/** Biology 2e by OpenStax, CC BY-NC-SA 4.0: each chapter's title and cards. */
export const BOOK = {
    slug: 'biology-2e',
    title: 'Biology 2e',
    subject: 'science',
    credit: {
        provider: 'openstax',
        title: 'Biology 2e',
        license: 'CC BY-NC-SA 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
        url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
    },
};

export const BOOK_CHAPTERS: [title: string, cards: number][] = [
    ['The Study of Life', 52],
    ['The Chemical Foundation of Life', 71],
    ['Biological Macromolecules', 50],
    ['Cell Structure', 44],
    ['Structure and Function of Plasma Membranes', 42],
    ['Metabolism', 29],
    ['Cellular Respiration', 21],
    ['Photosynthesis', 36],
    ['Cell Communication', 40],
    ['Cell Reproduction', 47],
    ['Meiosis and Sexual Reproduction', 20],
    ["Mendel's Experiments and Heredity", 36],
    ['Modern Understandings of Inheritance', 20],
    ['DNA Structure and Function', 27],
    ['Genes and Proteins', 42],
    ['Gene Expression', 42],
    ['Biotechnology and Genomics', 69],
    ['Evolution and the Origin of Species', 29],
    ['The Evolution of Populations', 32],
    ['Phylogenies and the History of Life', 33],
    ['Viruses', 53],
    ['Prokaryotes: Bacteria and Archaea', 56],
    ['Protists', 16],
    ['Fungi', 43],
    ['Seedless Plants', 45],
    ['Seed Plants', 47],
    ['Introduction to Animal Diversity', 33],
    ['Invertebrates', 66],
    ['Vertebrates', 99],
    ['Plant Form and Physiology', 91],
    ['Soil and Plant Nutrition', 29],
    ['Plant Reproduction', 58],
    ['The Animal Body: Basic Form and Function', 41],
    ['Animal Nutrition and the Digestive System', 56],
    ['The Nervous System', 73],
    ['Sensory Systems', 69],
    ['The Endocrine System', 84],
    ['The Musculoskeletal System', 117],
    ['The Respiratory System', 66],
    ['The Circulatory System', 56],
    ['Osmotic Regulation and Excretion', 77],
    ['The Immune System', 51],
    ['Animal Reproduction and Development', 62],
    ['Ecology and the Biosphere', 43],
    ['Population and Community Ecology', 82],
    ['Ecosystems', 40],
    ['Conservation Biology and Biodiversity', 19],
];

/** Semillas: Elementary Spanish I, CC BY 4.0: each lesson's label, title and cards. */
export const COURSE = {
    slug: 'elementary-spanish-i',
    title: 'Semillas: Elementary Spanish I',
    subject: 'languages',
    credit: {
        provider: 'uiowa',
        title: 'Semillas: Elementary Spanish I',
        authors:
            'Gabriela Olivares, eden jones, Rachel Klevar and Giovanni Zimotti',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        url: 'https://pressbooks.uiowa.edu/elementary-spanish-i/',
    },
    languages: {
        termLanguage: 'es',
        definitionLanguage: 'en',
    },
};

export const LESSONS: [label: string, title: string, cards: number][] = [
    ['01AB', 'Greetings, professions, numbers', 95],
    ['01CD', 'Studies, days, months', 88],
    ['02AB', 'My city or town', 77],
    ['02CD', 'My home, colors, numbers', 122],
    ['03AB', 'Family, time, routine', 102],
    ['03CD', 'Clothing, the body, weather', 86],
    ['04AB', 'Food and drinks', 121],
    ['04CD', 'Trips and travel', 102],
];

export const LESSON_WORDS: [term: string, definition: string][] = [
    ['Buenos días', 'Good morning'],
    ['Buenas tardes', 'Good afternoon'],
    ['Buenas noches', 'Good evening'],
    ['Hola', 'Hello'],
    ['Adiós', 'Good-bye'],
    ['Hasta luego', 'See you later'],
    ['Nos vemos', 'See you'],
    ['Hasta pronto', 'See you soon'],
    ['Chau', 'Bye'],
    ['Encantada', 'Pleased to meet you'],
    ['Mucho gusto', 'Pleased to meet you'],
    ['¿Cómo estás?', 'How are you?'],
];
