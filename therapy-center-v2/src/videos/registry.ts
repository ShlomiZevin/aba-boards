/**
 * The one list of videos in חדר הסרטונים.
 *
 * Videos are short, calm teaching clips for the kids (Hebrew, made for autistic
 * children: slow narration, one idea per scene, big subtitles, no flashing).
 * A video file goes in `public/videos/<id>.mp4` (served at /therapy/videos/),
 * its cover in `public/videos/<id>.jpg`. Only general videos live there — a
 * video showing a real child's likeness must never be at a public URL.
 *
 * Which videos a kid sees is stored on `kids/{kidId}.videos = [{ id, enabled }]`,
 * switched on/off in the video room by admins and therapists.
 */
export interface VideoDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  /** Path under /therapy/, e.g. 'videos/my-mouth.mp4'. Empty while the video is still being made. */
  src: string;
  /** Cover picture shown before play. */
  poster?: string;
  /** The vertical (phone, 9:16) version and its cover - played on a phone held upright. */
  srcVertical?: string;
  posterVertical?: string;
  /** Length in seconds, shown on the card. */
  durationSec?: number;
}

export const VIDEOS: VideoDef[] = [
  {
    id: 'my-mouth',
    name: 'הפה שלי · קריינות נקבה',
    icon: '👄',
    description: 'סרטון רגוע וקצר על חלקי הפה: שפתיים, שיניים, לשון, לחיים וחך — ומה עושים עם כל אחד. מקריאה: דנית.',
    src: 'videos/my-mouth.mp4',
    poster: 'videos/my-mouth.jpg',
    srcVertical: 'videos/my-mouth-v.mp4',
    posterVertical: 'videos/my-mouth-v.jpg',
    durationSec: 113,
  },
  {
    // the same video with a man's voice - Michal picks which one each kid gets
    id: 'my-mouth-m',
    name: 'הפה שלי · קריינות זכר',
    icon: '👄',
    description: 'אותו סרטון על חלקי הפה, בקריינות זכר. מקריא: נמרוד.',
    src: 'videos/my-mouth-m.mp4',
    poster: 'videos/my-mouth.jpg',
    srcVertical: 'videos/my-mouth-m-v.mp4',
    posterVertical: 'videos/my-mouth-v.jpg',
    durationSec: 113,
  },
  // Social situations (made with scripts/videos, see skills/make-doing-video): most show the problem and stop there
  // on purpose, so the adult and the child talk about it.
  {
    id: 'two-games-no-agreement',
    name: 'כל אחד רוצה משחק אחר · לא מסתדרים',
    icon: '🧩',
    description: 'רון רוצה קוביות ודני רוצה מכוניות. רון מציע "קודם ואחר כך", ודני רוצה רק את המשחק שלו. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/two-games-no-agreement.mp4',
    poster: 'videos/two-games-no-agreement.jpg',
    srcVertical: 'videos/two-games-no-agreement-v.mp4',
    posterVertical: 'videos/two-games-no-agreement-v.jpg',
    durationSec: 28,
  },
  {
    id: 'two-games-happy-end',
    name: 'כל אחד רוצה משחק אחר · מסתדרים',
    icon: '🚗',
    description: 'אותו סיפור עם סוף אחר: דני מסכים, והם משחקים קודם במכוניות ואחר כך בקוביות.',
    src: 'videos/two-games-happy-end.mp4',
    poster: 'videos/two-games-happy-end.jpg',
    srcVertical: 'videos/two-games-happy-end-v.mp4',
    posterVertical: 'videos/two-games-happy-end-v.jpg',
    durationSec: 30,
  },
  {
    id: 'took-my-food',
    name: 'לקח לי את האוכל',
    icon: '🍕',
    description: 'רון גמר את הפיצה שלו, לוקח את הפיצה של דני ואוכל אותה. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/took-my-food.mp4',
    poster: 'videos/took-my-food.jpg',
    srcVertical: 'videos/took-my-food-v.mp4',
    posterVertical: 'videos/took-my-food-v.jpg',
    durationSec: 25,
  },
  {
    id: 'hid-the-trains',
    name: 'החביא לי את הרכבות',
    icon: '🚂',
    description: 'האח הקטן הולך לשחק בכדור, והאח הגדול לוקח את הרכבות שלו ומחביא אותן בארון. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/hid-the-trains.mp4',
    poster: 'videos/hid-the-trains.jpg',
    srcVertical: 'videos/hid-the-trains-v.mp4',
    posterVertical: 'videos/hid-the-trains-v.jpg',
    durationSec: 27,
  },
  {
    id: 'cut-my-drawing',
    name: 'גזר לי את הציור',
    icon: '✂️',
    description: 'בבית הספר, דני לוקח מספריים מהקלמר וגוזר את הציור של מאיה. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/cut-my-drawing.mp4',
    poster: 'videos/cut-my-drawing.jpg',
    srcVertical: 'videos/cut-my-drawing-v.mp4',
    posterVertical: 'videos/cut-my-drawing-v.jpg',
    durationSec: 24,
  },
  {
    id: 'sofa-stairs',
    name: 'זרק ספה מהמדרגות',
    icon: '🛋️',
    description: 'בהפסקה, רון לוקח ספה וזורק אותה מהמדרגות. אף אחד לא נפגע. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/sofa-stairs.mp4',
    poster: 'videos/sofa-stairs.jpg',
    srcVertical: 'videos/sofa-stairs-v.mp4',
    posterVertical: 'videos/sofa-stairs-v.jpg',
    durationSec: 22,
  },
  {
    id: 'skipped-in-line',
    name: 'עקפו אותי בתור',
    icon: '🍦',
    description: 'דני עומד בתור לגלידה. התור מתקדם, דני נשאר במקום, וילדים עוקפים אותו. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/skipped-in-line.mp4',
    poster: 'videos/skipped-in-line.jpg',
    srcVertical: 'videos/skipped-in-line-v.mp4',
    posterVertical: 'videos/skipped-in-line-v.jpg',
    durationSec: 29,
  },
  {
    id: 'tower-fell',
    name: 'נפל לי המגדל',
    icon: '🧱',
    description: 'רון בונה מגדל מלגו. דני הולך וקורא ספר, נתקל במגדל, והמגדל נופל. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/tower-fell.mp4',
    poster: 'videos/tower-fell.jpg',
    srcVertical: 'videos/tower-fell-v.mp4',
    posterVertical: 'videos/tower-fell-v.jpg',
    durationSec: 22,
  },
  {
    id: 'wants-to-join',
    name: 'רוצה להצטרף למשחק',
    icon: '🔴',
    description: 'רון ומאיה משחקים בכדור בהפסקה. דני עומד לידם, רוצה לשחק איתם ולא אומר כלום. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/wants-to-join.mp4',
    poster: 'videos/wants-to-join.jpg',
    srcVertical: 'videos/wants-to-join-v.mp4',
    posterVertical: 'videos/wants-to-join-v.jpg',
    durationSec: 26,
  },
  {
    id: 'one-truck',
    name: 'יש רק משאית אחת',
    icon: '🚒',
    description: 'רון ומאיה רוצים לשחק באותה משאית, ויש רק אחת. כל אחד אומר שהוא ראשון. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/one-truck.mp4',
    poster: 'videos/one-truck.jpg',
    srcVertical: 'videos/one-truck-v.mp4',
    posterVertical: 'videos/one-truck-v.jpg',
    durationSec: 23,
  },
  {
    id: 'lost-the-game',
    name: 'הפסיד במשחק',
    icon: '🎲',
    description: 'מאיה מנצחת במשחק קופסה. רון מפסיד ומפזר את חלקי המשחק. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/lost-the-game.mp4',
    poster: 'videos/lost-the-game.jpg',
    srcVertical: 'videos/lost-the-game-v.mp4',
    posterVertical: 'videos/lost-the-game-v.jpg',
    durationSec: 22,
  },
  {
    id: 'took-robot-apart',
    name: 'פירק לי את הרובוט',
    icon: '🤖',
    description: 'רון הולך לשתות מים. דני לוקח את הרובוט של רון ומפרק אותו כדי לבדוק איך הוא עובד. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/took-robot-apart.mp4',
    poster: 'videos/took-robot-apart.jpg',
    srcVertical: 'videos/took-robot-apart-v.mp4',
    posterVertical: 'videos/took-robot-apart-v.jpg',
    durationSec: 29,
  },
  {
    id: 'talks-over',
    name: 'מדברת באמצע שיחה',
    icon: '💬',
    description: 'רון ודני מדברים. מאיה רוצה לספר משהו לרון וממשיכה לדבר גם כשהוא באמצע שיחה. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/talks-over.mp4',
    poster: 'videos/talks-over.jpg',
    srcVertical: 'videos/talks-over-v.mp4',
    posterVertical: 'videos/talks-over-v.jpg',
    durationSec: 28,
  },
  {
    id: 'slide-gap',
    name: 'התור למגלשה התקדם',
    icon: '🛝',
    description: 'רון עומד בתור למגלשה ומסתכל על ציפור. התור מתקדם, רון נשאר במקום, ודני עוקף אותו. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/slide-gap.mp4',
    poster: 'videos/slide-gap.jpg',
    srcVertical: 'videos/slide-gap-v.mp4',
    posterVertical: 'videos/slide-gap-v.jpg',
    durationSec: 24,
  },
  {
    id: 'passed-by-mistake',
    name: 'עקף בלי לשים לב',
    icon: '🎈',
    description: 'דני עומד בתור לנדנדה ומסתכל על בלון. הוא הולך קדימה ועוקף את מאיה. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/passed-by-mistake.mp4',
    poster: 'videos/passed-by-mistake.jpg',
    srcVertical: 'videos/passed-by-mistake-v.mp4',
    posterVertical: 'videos/passed-by-mistake-v.jpg',
    durationSec: 23,
  },
  {
    id: 'lego-or-ball',
    name: 'לגו או כדור?',
    icon: '⚽',
    description: 'מאיה רוצה לשחק בלגו, ודני רוצה לשחק בכדור. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/lego-or-ball.mp4',
    poster: 'videos/lego-or-ball.jpg',
    srcVertical: 'videos/lego-or-ball-v.mp4',
    posterVertical: 'videos/lego-or-ball-v.jpg',
    durationSec: 26,
  },
  {
    id: 'box-wont-open',
    name: 'הקופסה לא נפתחת',
    icon: '📦',
    description: 'דני מנסה לפתוח קופסה ולא מצליח. הוא זורק אותה, והיא נופלת ליד רון ומאיה. אף אחד לא נפגע. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/box-wont-open.mp4',
    poster: 'videos/box-wont-open.jpg',
    srcVertical: 'videos/box-wont-open-v.mp4',
    posterVertical: 'videos/box-wont-open-v.jpg',
    durationSec: 24,
  },
  {
    id: 'markers-fell',
    name: 'נפלו לי הטושים',
    icon: '🖍️',
    description: 'כל הטושים של דני נופלים מהקלמר. מאיה רואה וממשיכה ללכת. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/markers-fell.mp4',
    poster: 'videos/markers-fell.jpg',
    srcVertical: 'videos/markers-fell-v.mp4',
    posterVertical: 'videos/markers-fell-v.jpg',
    durationSec: 21,
  },
  {
    id: 'broke-the-gift',
    name: 'המתנה נשברה',
    icon: '🎁',
    description: 'אמא נותנת לרון מכונית חדשה. רון מפרק אותה כדי לבדוק איך היא עובדת, והיא נשברת. אמא רואה. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/broke-the-gift.mp4',
    poster: 'videos/broke-the-gift.jpg',
    srcVertical: 'videos/broke-the-gift-v.mp4',
    posterVertical: 'videos/broke-the-gift-v.jpg',
    durationSec: 24,
  },
  {
    id: 'wet-doll',
    name: 'הבובה נרטבה',
    icon: '🦕',
    description: 'האח הקטן לוקח בלי לשאול את הדינוזאור של אחיו ושם אותו במים כדי לבדוק מה יקרה. הסרטון מציג את הבעיה, בלי פתרון.',
    src: 'videos/wet-doll.mp4',
    poster: 'videos/wet-doll.jpg',
    srcVertical: 'videos/wet-doll-v.mp4',
    posterVertical: 'videos/wet-doll-v.jpg',
    durationSec: 29,
  },
];

export const getVideo = (id: string) => VIDEOS.find((v) => v.id === id);

/** Full URL of a file under the app's base (/therapy/). */
export const videoAsset = (path: string) => `${import.meta.env.BASE_URL}${path}`;

export const formatDuration = (sec?: number) => {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
