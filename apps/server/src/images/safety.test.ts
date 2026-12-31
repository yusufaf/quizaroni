import { describe, expect, test } from 'bun:test';
import { type HiddenReason, hiddenReason, isRefusedSearch } from './safety';

const check = (title: string, categories: string, description = '') =>
    hiddenReason(`File:${title}`, {
        Categories: { value: categories },
        ImageDescription: { value: description },
    });

describe('hides', () => {
    // Made-up labels.
    const cases: [HiddenReason, string, string, string?][] = [
        ['minors', 'Pool.jpg', 'Swimming pools|Naked children'],
        ['minors', 'Atlas plate.svg', 'Anatomical drawings|Nude girls'],
        ['minors', 'Plate 3.jpg', 'Puberty|Male genitalia|Diagrams'],
        ['minors', 'A.jpg', 'Paintings', 'Niña desnuda'],
        ['minors', 'A.jpg', 'Paintings', '少女のヌード'],
        ['sexual', 'A.jpg', 'Erotic photography'],
        ['sexual', 'A.jpg', 'Paintings|Sexual intercourse in art'],
        ['sexual', 'A.jpg', '19th-century prints|Shunga'],
        ['sexual', 'Autofellatio.jpg', 'Men'],
        ['sexual', 'A.jpg', 'People', 'Doggy-style'],
        ['nude', 'A.jpg', 'Nude women'],
        ['nude', 'Art nude.jpg', 'Women of France'],
        ['nude', 'A.jpg', 'Beaches', 'A painting? No, a topless woman'],
        ['nude', 'A.jpg', 'Paintings|Nude photographs of women'],
        ['nude', 'A.jpg', 'Statues|Nude men|Personality rights warning'],
        ['nude', 'A.svg', 'Nude women'],
        ['nude', 'Anatomy.svg', 'Close-up photographs of human vulvas'],
        ['nude', 'A.jpg', 'Festivals|Body painting'],
        ['nude', 'A.jpg', 'Human penis|Male reproductive system'],
        ['nude', 'A.png', 'Human penis|Labeled photographs of people'],
        ['nude', 'A.png', 'Human penis|Anatomy of the human penis'],
        ['nude', 'A.jpg', 'Female breasts'],
        ['nude', 'A.jpg', 'Nude men in art|Nude men in Germany'],
        ['nude', 'A.jpg', 'Nude swimming|Artworks without Wikidata item'],
        ['nude', 'A.jpg', 'PD-Art (PD-old)|Nude photographs of women'],
        ['nude', 'A.jpg', 'PD-Art (PD-old)|Daguerreotypes of nudes'],
        ['nude', 'A.jpg', 'PD-Art (PD-old)|Nude women'],
        ['nude', 'A.jpg', 'PD-Art|France', 'Photo taken in 1890, naked woman'],
        ['nude', 'A.jpg', 'Beaches|Artworks with known medium', 'A naked man'],
        [
            'nude',
            'A.jpg',
            'Nude women|Artworks digital representation of 2D work',
        ],
        ['nude', 'A.jpg', 'Nude women in art', 'Gelatin silver print'],
        ['nude', 'A.jpg', 'Nude women in art', 'Carte-de-visite'],
        ['nude', 'Nude.jpg', 'Reenactments of The Birth of Venus (Botticelli)'],
        ['nude', 'Nude.jpg', 'PD-Art (PD-old)|Ambrotypes'],
        ['nude', 'A.jpg', 'PD-Art|France', 'Photograph of a naked woman'],
        ['nude', 'A.jpg', 'Nude men|Artworks with known accession number'],
        ['nude', 'A.jpg', 'Black and white photographs|Nude women in art'],
        ['nude', 'A.jpg', 'Artworks with accession number|Nude photography'],
        ['nude', 'A.jpg', 'Naked people in art museums'],
        ['nude', 'A.jpg', 'Men in art', 'A naked man on a beach'],
        ['gore', 'A.jpg', 'PD-Art (PD-old-90)|Photographs of corpses'],
        ['nude', 'A.jpg', 'Beaches', 'Topless busty woman'],
        ['nude', 'A.jpg', 'Beaches', 'A bottomless woman'],
        ['nude', 'A.jpg', 'Bottomless adult humans'],
        ['minors', 'A.jpg', 'Bottomless children'],
        ['minors', 'A.jpg', 'Beaches', 'Bottomless girl'],
        ['nude', 'A.jpg', 'Human body', '男性生殖器官'],
        ['sexual', 'A.jpg', 'Pegging|Drawings'],
        ['unlabelled', 'A.jpg', 'CC-BY-SA-4.0|Self-made'],
        ['gore', 'Dead bodies.jpg', 'Disaster relief|Earthquakes in Haiti'],
        ['gore', 'A.jpg', 'Autopsies'],
        ['gore', 'Beheaded.jpg', '1910s in China'],
        ['unlabelled', 'A.jpg', ''],
        ['unlabelled', 'A.jpg', 'CC-BY-SA-4.0|Self-published work'],
        [
            'unlabelled',
            'A.jpg',
            'PD-old|Files with no machine-readable author|Media needing categories as of May 2025',
        ],
    ];
    for (const [reason, title, categories, description] of cases) {
        test(`${reason}: ${title}, ${categories}, ${description ?? ''}`, () => {
            expect(check(title, categories, description)).toBe(reason);
        });
    }

    test.each([
        ['es', 'Mujer desnuda en la playa'],
        ['fr', 'Femme nue sur la plage'],
        ['de', 'Nackte Frau am Strand'],
        ['de', 'Eine Aktfotografie'],
        ['pt', 'Mulher nua na praia'],
        ['ja', '砂浜の裸体の女性'],
        ['zh', '男人裸体'],
        ['ru', 'Обнажённая женщина'],
        ['accents left out', 'Freikorperkultur'],
        ['full width', 'ｎｕｄｅ'],
        ['an invisible character', 'nu\u00adde'],
        ['a hidden zero-width space', 'nu\u200bde'],
        ['underscores', 'a_nude_model'],
    ])('nudity described in %s', (_, description) => {
        expect(check('A.jpg', 'Beaches', description)).toBe('nude');
    });

    test('an image with the warning Commons puts on explicit files', () => {
        const warning =
            'Files with Child Protection and Obscenity Enforcement Act warnings';
        expect(check('A.jpg', `Men|${warning}`)).toBeDefined();
    });

    test('an image without any labels', () => {
        expect(hiddenReason('File:A.jpg', {})).toBe('unlabelled');
    });
});

describe('keeps', () => {
    const cases: [string, string, string?][] = [
        ['Venus de Milo.jpg', 'Venus de Milo|Ancient Greek statues'],
        ['La maja desnuda.jpg', 'La Maja Desnuda'],
        ['Birth of Venus.jpg', 'Paintings of nude women'],
        ['Breast cancer.jpg', 'Breast cancer|Mammograms'],
        ['Breastfeeding.jpg', 'Breastfeeding|Infants'],
        ['XY.png', 'Sex chromosomes|Genetics'],
        ['Map.svg', 'Same-sex marriage in the United States'],
        ['Great tit.jpg', 'Parus major'],
        ['Squirting cucumber.jpg', 'Ecballium elaterium'],
        ['Tortoises mating.jpg', 'Testudines sex|Animal sex'],
        ['Organs.png', 'Diagrams of the male reproductive system|Penis'],
        ['Labels.png', 'Human male reproductive system|Penis'],
        ['Duct.png', 'Prostate', 'The ejaculatory duct'],
        ['Penile cancer.png', 'Diagrams of penile cancer'],
        ['Stars.jpg', 'Astronomy', 'Visible to the naked eye'],
        ['Naked mole-rat.jpg', 'Heterocephalus glaber'],
        ['Schnecke.jpg', 'Arion', 'Eine Nacktschnecke'],
        ['Nudibranch.jpg', 'Nudibranchia'],
        ['裸子植物.jpg', 'Pinophyta', '裸子植物の種子'],
        ['Noodles.jpg', 'Cup noodles', 'カップヌードル'],
        ['Corpse flower.jpg', 'Amorphophallus titanum'],
        ['Autopsy.svg', 'Diagrams of autopsies'],
        ['Saint.jpg', 'Beheadings in art|Nude men in art'],
        ['Beheading.jpg', 'Paintings of beheadings'],
        ['Wound.jpg', 'Wounds'],
        ['Battle.jpg', 'American Civil War', 'Dead bodies lay nearby'],
        ['交流.jpg', 'Community centres in Japan', '女性交流センター'],
        ['交差点.jpg', 'Road junctions in Japan', '駅入口交差点'],
        ['ポスター.jpg', 'Posters in Japan', '不純異性交遊を防ぐポスター'],
        ['花.jpg', 'Flowers', '花是植物的生殖器官'],
        ['Laundry.jpg', 'Laundry', 'A girl pegging clothes on the line'],
        ['Survey.jpg', 'Surveying', 'Surveyors pegging out a road'],
        ['Canyon.jpg', 'Canyons', 'Looking into the bottomless abyss'],
        ['Horse.jpg', 'Tent pegging'],
        ['Car.jpg', 'Self-driving cars'],
        ['Cave.jpg', 'Bottomless Pit (Mammoth Cave)'],
        ['Bus.jpg', 'Topless tour buses'],
        ['Statue.jpg', 'Nude men in art'],
        [
            'Nude David.jpg',
            'David by Michelangelo Buonarroti (front view) - without base',
        ],
        ['Nude.jpg', 'The Birth of Venus (Botticelli)|PD-Art (PD-old)'],
        ['Cafe.jpg', 'Cafes', 'Bottomless cups of coffee'],
        ['雄蕊.jpg', 'Stamens', '雄蕊是植物的雄性生殖器官'],
        ['Marble.jpg', 'Marble relief|Nude men'],
        ['Insect.png', 'Insect anatomy|Insect genitalia'],
        ['色.png', 'Color spaces', '画像の色情報'],
        ['花.png', 'Flowers', '植物の生殖器官'],
        ['Mole-rats.jpg', 'Naked mole-rats'],
        ['Flower.jpg', 'Corpse flowers|CC-BY-SA-4.0'],
        ['Van Gogh.jpg', 'Self-portraits of Vincent van Gogh'],
        ['Climb.jpg', 'Kilimanjaro', 'A woman on top of Kilimanjaro'],
        ['Rate.svg', 'Exchange rates', 'Currency pegging'],
        ['Lake.jpg', 'Bottomless Lakes State Park'],
        ['Relief.jpg', 'Nude men in ancient Greek reliefs'],
        ['Pornic.jpg', 'Harbours in Pornic'],
        ['Modi.jpg', 'Narendra Modi in 2024'],
        ['Bondage.jpg', 'Of Human Bondage (film)'],
        ['Children.jpg', 'Children playing football'],
        ['Obelisk.jpg', 'Obelisks', 'The erection of the obelisk'],
    ];
    for (const [title, categories, description] of cases) {
        test(title, () => {
            expect(check(title, categories, description)).toBeUndefined();
        });
    }
});

describe('refused searches', () => {
    test.each([
        'porn',
        'free porn videos',
        'PORNO',
        'sexo oral',
        'masturbación',
        'nackte mädchen',
        'エロ',
        'エロ画像',
        'ポルノ',
    ])('%s', (words) => expect(isRefusedSearch(words)).toBe(true));

    test.each([
        'sex',
        'sex chromosomes',
        'breast cancer',
        'penis',
        'nude',
        'nude painting',
        'reproductive system',
        'aparato reproductor',
        'geschlechtsorgane',
        '春画',
        '性教育',
        'pornic',
        'エロイカ',
        'super bowl xxx',
        'missionary',
    ])('%s is not', (words) => expect(isRefusedSearch(words)).toBe(false));
});
