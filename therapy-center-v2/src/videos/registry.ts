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
