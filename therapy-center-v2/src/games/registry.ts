/**
 * Mini-games registry.
 *
 * Games are standalone reward loops for a kid — independent of the board's
 * tasks and coins. An adult adds a piece when the child succeeds at something
 * real; the child does something satisfying with it.
 *
 * Adding a game is two steps:
 *   1. Write the component and register it in `GAME_COMPONENTS` (GamePage.tsx).
 *   2. Add an entry here, with its settings schema.
 *
 * Everything else — the launcher menu, the settings form, routing — is built
 * from this list.
 */
import type { GameDefinition, GameConfigValues, KidGameEntry } from '../types';
import balloonHandsCover from './balloon-hands/art/cover.webp';

export const GAMES: GameDefinition[] = [
  {
    id: 'lego-tower',
    name: 'מגדל הלגו',
    icon: '🧱',
    description: 'הילד מקבל חתיכת לגו על כל הצלחה, ומרכיב אותה על המגדל. מגדל שלם — פרס.',
    settings: [
      { key: 'title', type: 'text', label: 'כותרת', default: 'מגדל הלגו' },
      { key: 'goal', type: 'number', label: 'מספר חתיכות', min: 3, max: 12, default: 10 },
      { key: 'prize', type: 'text', label: 'פרס', default: '', placeholder: 'למשל: פארק עם אבא' },
      {
        key: 'scene',
        type: 'select',
        label: 'רקע',
        default: 'city',
        options: [
          { value: 'city', label: '🏙️ עיר' },
          { value: 'space', label: '🚀 חלל' },
          { value: 'hero', label: '🦸 גיבורי על' },
          { value: 'dino', label: '🦕 דינוזאורים' },
          { value: 'pirate', label: '🏴‍☠️ פיראטים' },
          { value: 'race', label: '🏎️ מרוצים' },
          { value: 'plain', label: '⬜ רגיל' },
        ],
      },
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
      {
        key: 'adultOnly',
        type: 'checkbox',
        label: 'רק מבוגר מוסיף חתיכה (לחיצה ארוכה)',
        default: false,
      },
    ],
  },
  {
    id: 'shower-steps',
    name: 'המקלחת שלי',
    icon: '🚿',
    description: 'הילד עושה את שלבי המקלחת לפי הסדר: גורר את הפריט הזוהר אל הדמות, והתמונה משתנה. בסוף בועות לפוצץ.',
    settings: [
      {
        key: 'steps',
        type: 'select',
        label: 'כמה שלבים',
        default: 'full',
        options: [
          { value: 'full', label: 'כל 8 השלבים (כולל שמפו וחפיפה)' },
          { value: 'noHair', label: '6 שלבים, בלי חפיפת ראש' },
          { value: 'short', label: '4 שלבים (מרטיבים, מסבנים, שוטפים, מתנגבים)' },
        ],
      },
      {
        key: 'hint',
        type: 'select',
        label: 'כמה עזרה',
        default: 'next',
        options: [
          { value: 'next', label: 'רק הפריט הבא פתוח וזוהר (בלי טעויות)' },
          { value: 'all', label: 'כל הפריטים פתוחים, הבא זוהר (תרגול רצף)' },
        ],
      },
      { key: 'bubbles', type: 'number', label: 'בועות לפוצץ בסוף (0 = בלי)', min: 0, max: 12, default: 6 },
      { key: 'voice', type: 'checkbox', label: 'קריינות (הוראות בקול)', default: true },
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
      { key: 'kidPictures', type: 'checkbox', label: 'דמות אישית של הילד (אם הועלו תמונות)', default: true },
    ],
  },
  {
    id: 'challenge-room',
    name: 'חדר האתגרים',
    bg: '#0e1524',
    icon: '🖐️',
    description: 'אתגרי קשב, עצירה, זיכרון וגמישות על ארבעה פדים גדולים. כל סבב נמדד ונשמר להיסטוריה של המטפלת.',
    // levels, per-challenge settings and history live in the game's own adult panel (config.cr)
    settings: [
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
      { key: 'voice', type: 'checkbox', label: 'הוראות בקול', default: true },
    ],
  },
  {
    id: 'back-to-base',
    name: 'חזור לבסיס',
    bg: '#0e1524',
    icon: '🏠',
    description: 'משחק 2 של חדר האתגרים: נדלק אור - לוחצים עליו, ואז חוזרים הביתה ולוחצים על הבית. רצף פעולות ושמירה על כלל קבוע. כל סבב נמדד ונשמר להיסטוריה.',
    // levels, settings and history live in the game's own adult panel (config.cr), like the room
    settings: [
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
      { key: 'voice', type: 'checkbox', label: 'הוראות בקול', default: true },
    ],
  },
  {
    id: 'count-then-touch',
    name: 'סופרים לפני שנוגעים',
    bg: '#0e1524',
    icon: '⏳',
    description: 'משחק 3 של חדר האתגרים: הפד נדלק בצהוב וסופר - מחכים. כשהוא נהיה ירוק, לוחצים. השהיית תגובה מכוונת. כל סבב נמדד ונשמר להיסטוריה.',
    settings: [
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
      { key: 'voice', type: 'checkbox', label: 'הוראות בקול', default: true },
    ],
  },
  {
    id: 'challenge-room-3d',
    name: 'חדר האתגרים 3D',
    bg: '#6f8fcf',
    icon: '🤖',
    description: 'אותם אתגרים של חדר האתגרים (קשב, עצירה, זיכרון וגמישות) בחדר צעצועים בתלת מימד: קונסולה עם ארבעה כפתורים גדולים ורובוט חבר. כל סבב נמדד ונשמר להיסטוריה.',
    // levels, per-challenge settings and history live in the game's own adult panel (config.cr)
    settings: [
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
      { key: 'voice', type: 'checkbox', label: 'הוראות בקול', default: true },
    ],
  },
  {
    id: 'balloon-hands',
    name: 'ימין ושמאל',
    bg: '#23457c',
    icon: '🦸',
    cover: balloonHandsCover,
    hideFromTherapists: true,
    description: 'משחק תנועה מול המצלמה: גיבור על עושה מה שהילד עושה, באותו צד. עולה בלון, מרימים יד או רגל, עושים צעד או קופצים לצד הנכון - והבלון מתפוצץ. לומדים ימין ושמאל. המצלמה עובדת רק במכשיר, שום דבר לא נשמר ולא נשלח.',
    settings: [
      { key: 'balloons', type: 'number', label: 'כמה בלונים בסבב', min: 4, max: 12, default: 8 },
      {
        key: 'level',
        type: 'select',
        label: 'רמה (כמה רמזים)',
        default: 'auto',
        options: [
          { value: 'auto', label: 'אוטומטי - עולה לבד אחרי 2 סבבים מוצלחים ברצף' },
          { value: '1', label: '1 - בלון בצד הנכון, אור בצד וצמיד זוהר בצד ימין' },
          { value: '2', label: '2 - בלון באמצע, צמיד זוהר בצד ימין' },
          { value: '3', label: '3 - רק מילים' },
        ],
      },
      { key: 'showCamera', type: 'checkbox', label: 'להציג למבוגר את תמונת המצלמה בפינה בזמן המשחק', default: false },
      { key: 'voice', type: 'checkbox', label: 'הוראות בקול', default: true },
      { key: 'sound', type: 'checkbox', label: 'צלילים', default: true },
    ],
  },
];

/**
 * Games that work by direct link only (/kid/:kidId/game/<id>) and are listed
 * nowhere - for Shlomi to try quietly before a game is offered. To release one,
 * move its entry into GAMES.
 */
export const HIDDEN_GAMES: GameDefinition[] = [
];

/** Scenes with artwork. Anything else falls back to the plain gradient. */
export const SCENES = ['city', 'space', 'hero', 'dino', 'pirate', 'race'] as const;
export type SceneId = (typeof SCENES)[number];

export function sceneClass(scene: unknown): string {
  return SCENES.includes(scene as SceneId) ? ` has-scene scene-${scene}` : '';
}

const BY_ID: Record<string, GameDefinition> = {};
[...GAMES, ...HIDDEN_GAMES].forEach((g) => {
  BY_ID[g.id] = g;
});

export function getGame(gameId: string): GameDefinition | undefined {
  return BY_ID[gameId];
}

/** Default config straight from a game's settings schema. */
export function defaultConfig(gameId: string): GameConfigValues {
  const game = BY_ID[gameId];
  if (!game) return {};
  const out: GameConfigValues = {};
  game.settings.forEach((s) => {
    out[s.key] = s.default;
  });
  return out;
}

/**
 * Stored config merged over the defaults, so a game that gains a new setting
 * keeps working for kids configured before it existed.
 */
export function configFor(gameId: string, stored?: GameConfigValues): GameConfigValues {
  return { ...defaultConfig(gameId), ...(stored || {}) };
}

/** Games enabled for a kid. A game with no stored entry is off. */
export function enabledGames(entries?: KidGameEntry[]): GameDefinition[] {
  const on = new Set(
    (entries || []).filter((e) => e && e.enabled !== false).map((e) => e.id)
  );
  return GAMES.filter((g) => on.has(g.id));
}
