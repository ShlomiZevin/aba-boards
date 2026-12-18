---
name: make-doing-video
description: Make (or change) a short, calm Hebrew teaching video for autistic children in Start Doing (startdoing.co.il, the ABA therapy-center app) - a social situation told in about 25 seconds with painted children, real Hebrew voices and captions, in a wide and a phone version, put in the kid's video room (חדר הסרטונים). Use whenever Shlomi gives a situation for a video ("שני ילדים...", "סיטואציה", "סרטון לילדים", "עוד סרטון באותו סגנון", "תעשה סרטון לדואינג"), or asks to change one of these videos. Not for his TikTok sketches (edit-video) and not for games (make-doing-game).
argument-hint: "[the situation, in his words]"
---

# make-doing-video - social-situation videos for Start Doing

A few painted poses of the same picture + voices -> an animated film. About 25 s long, $0.35-0.50, all the drawing,
moving and export done by `scripts/videos/` (in this repo). Sources and finished files:
`c:\workspace\aba\game-assets\videos\<id>\` (outside git). Copy the nearest existing video and change it:

| Copy this | When |
|---|---|
| `took-my-food` | Ron and Dani behind a table, the shared cast faces (shortest scene.py) |
| `cut-my-drawing` | other children behind a table |
| `hid-the-trains` | standing / sitting children with their whole body, a child who changes place |
| `sofa-stairs` | an object that has to move by itself (`setup` + `special`) |
| `skipped-in-line` | children who walk: cut out of sheets once (`cut.py`), then stand / step / stand along a list of `WALKS` (`special`); the background without them is `art/empty.png` |
| `two-games` | a "first / then" card, camera moves |

## His rules
- **Show the problem and stop.** No solution, no lesson, no making up at the end (the ABA expert, 2026-12-13). A version with a good ending only when he asks for one.
- **Never name a feeling** (his rule, 2026-12-13): no "דני עצוב", "מאיה עצובה", "הם נבהלו", "נהנים" - not in the narration, the captions or the card's
  description. The child has to work it out alone. The face shows it: after the last child line keep that picture on screen in silence for about 3 s, then end.
- **Up to $1.50 a video**, pictures + voices. `gen.mjs` keeps the count in `ledger.jsonl` and stops there.
- A little slow: one short sentence at a time, 1-2 s of quiet between lines, 20-30 s in all.
- Neutral narrator: says what happens, never judges ("רון לוקח את הפיצה של דני", not "רון לא יפה").
- Nobody gets hurt, no crying or shouting faces; sad = eyebrows up, mouth down.
- Never a real child's likeness (the files are public URLs). Never the name of a child from the centre (see memory). Cast so far: **Ron** (curly, yellow shirt), **Dani** (ginger, green), **Maya** (ponytails, purple), and two
  nameless brothers (blue / orange); Ron's mother (curly hair, orange sweater). Rotate who does the wrong thing, so no child is always "the bad one".
- Don't ask him about the story when it is clear: decide, tell him in a line how you read it, make it.

## Steps
1. **Story**: 5-7 lines, 4-6 poses. Order: who and where / what they do / a happy child line / what the other one does / the
   child's reaction ("היי! זאת הפיצה שלי!") / about 3 s of silence on their face.
2. **Pictures** (`node scripts/videos/gen.mjs <id> image <prompt> art/<pose>.png medium 1536x864 <ref>`; prompts in
   `<id>/prompts/*.txt`; style and "change ONLY" texts to copy: `_cast/prompts.py`, `_cast/poses.py`). ~$0.04 each, ask for several at once.
   - `master` first (ref: `_cast/master.png`): everything the story needs is already there, plain wall, nobody's head cut, the
     lowest 12% empty (the caption). Look at it before going on.
   - Every pose = an edit of `master`: "change ONLY...", and the objects said in full (what is where, what is gone).
   - `talk` = master with the speakers' mouths open and everybody's eyes closed (blinks are cut from it).
   - A child who speaks while upset needs `<pose>-open` (that pose, ref = the pose itself, only the mouth open).
   - Look at all of them side by side: same objects everywhere? a thing cut one way and then another? a case that closes by itself?
3. **Voices** (`gen.mjs <id> voices takes.json`; copy a `takes.json`):
   - Narrator Nimrod, "[calm, gentle, slow, speaking to a young child]", lines parted by "[pause] ... [pause]".
   - Children: Danit, "[cheerful little boy / girl, high childish voice]", exclamation marks. **All of one child's lines in ONE
     take, one `filter` per child** - he hears at once when a voice changes between lines.
   - `python scripts/videos/check.py <files>` (then Read the `.check.txt`): words and times, pitch, and "sounds like". A child under ~190 Hz
     after the filter sounds adult -> record again, more excited. **Gender**: "רוצה", "אוכל" come out wrong for a boy or a girl;
     put niqqud on that word only (רוֹצֶה) and look at "sounds like" (rotze / rotza). The narrator sometimes says a name twice -> start
     the cut after the first one.
4. **scene.py**: lines with their cut and time, poses with their start, then the places of the faces.
   `python scripts/videos/measure.py <id> master talk` prints eyes and mouths; the same with `<pose> <pose>-open`.
   Ron and Dani in their usual places need nothing. Others: `PEOPLE` (head, mouth, eyes, colour, filter, sway), `FACES` for a child
   who moved, `SWAY` per pose (only the strip of the child breathes, never furniture), `BLINKERS` = who may blink in each pose (only a
   head that is where the master has it; `()` for nobody). `MOUTHS[pose] = (closed, small, wide)`: None = as painted, .65 = the wide mouth
   opened less (not when the mouth is near the chin, it leaves a smudge under it - so for any whole-body child: give the open picture twice).
   `MORE_FLOOR` when something is painted where the caption goes. `VCAM` = the phone's camera: closer (z 1.2-1.5) on the children, z 1 when something
   happens at the edge. `TOKS` = soft knocks.
5. **Look before exporting**: `engine.py <scene.py> stills <times...> [--v]` -> `tmp/sheet.jpg`, and one or two full-size `tmp/f-*.png`.
   A frame in every pose, one while each child talks, one blink, every move; both layouts. Look for: a mouth off the face, a line under the chin, a
   cut head, a caption over something that matters, leftovers behind a moving object.
6. **Export**: `engine.py <scene.py> render` -> wide + phone + covers, 20-40 s. Then `check.py` on the finished phone file: every word there, in order.
7. **Into Doing** (he wants them there without being asked; they are off for every child until Michal switches them on):
   copy the 4 files (`<id>.mp4`, `-v.mp4`, `.jpg`, `-v.jpg`) to `therapy-center-v2/public/videos/`, add an entry to
   `therapy-center-v2/src/videos/registry.ts` (short Hebrew name, what happens, "הסרטון מציג את הבעיה, בלי פתרון."). In `therapy-center-v2`: `npx tsc --noEmit -p .`,
   `npx vite --port 5199 --strictPort --host 127.0.0.1`, then `node scripts/videos/check-room.cjs http://127.0.0.1:5199/therapy mock k-noga <ids>` and look at
   `_cast/ui-*.png`. Stop vite. `git status` (the deploy ships everything that is there), `node deploy.js`, check the live file urls. No commit unless he asks.
8. **Tell him** short: what is up, cost, and that you can't hear - which words he should listen to.

## Several videos at once (13 made this way, 2026-12-14: ~$0.41 each)
`game-assets/videos/_batch13/` - copy the folder and change the tables:
- `masters.py` (first pictures) and `poses.py` (all "change ONLY" prompts + takes) write prompt files and job lists; run them with
  `xargs -P 6 -L 1 node scripts/videos/gen.mjs < j1.sh`. `sheet.py` = all pictures of a video on one sheet.
- `table.py` = per video: faces, strips that breathe, lines with their pose. `build.py` splits the takes at their pauses, sets the times and writes
  every `scene.py`. `stills.py` = one frame per line, wide + phone. `lines.py` = transcription line by line (slow: ~25 min for 80 lines, run it in the
  background). `final.py` = wanted words against heard words in the finished files. `register.py` = the cards.

## Traps
- In a prompt, name a child by place AND look ("the boy on the LEFT, curly hair, yellow T-shirt"), not only "RON": names alone got the wrong child removed
  or the wrong mouth opened. Objects that stay on the floor through two poses: draw the second pose from the first, not from the master.
- "בכדור" with niqqud: בַּכַּדּוּר (bakadur); בְּכַדּוּר comes out "bechadur".
- A foot in the lowest rows of the master shows again below the picture: `FLOOR = '<a pose with a clean floor>'`.
- Hebrew in the console comes out broken: write to a file and Read it. Captions: pure Hebrew only (no digits, no Latin) - they are drawn reversed.
- Two exports at once are fine; exporting the same video twice at once is not.
- `engine.py` draws Ron/Dani videos and videos with their own `PEOPLE` through slightly different paths: after changing it, redraw a frame of
  `took-my-food` and of `two-games` and compare with the finished files.
