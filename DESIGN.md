# Ink Bloom — Design Intent

**Project 3, Interaction Design (Specialist Diploma in Creative Technologist)**
Author: Arulsagayam Arokiasamy · Built by vibe coding with Generative AI · Hosted on Vercel

**Live link:** https://ink-bloom-gray.vercel.app · **Code:** https://github.com/elros57/ink-bloom

---

## 1. One-line idea

Press and hold, and ink blooms across wet paper. The longer you hold, the bigger and richer it spreads.

## 2. The one action I'm making feel amazing

**Hold.** Everything else supports it:

| Action | What happens | Why |
|---|---|---|
| **Hold** (main) | Ink spreads from the point you press, slowing as it reaches its full size | Rewards patience; feels like real ink soaking into paper |
| Drag | A brush stroke that is thick when slow and thin when fast | Lets people draw shapes, not just blots |
| Pause mid-drag | Ink pools where you stopped | Ties drag back to the main hold action |
| Tilt (phone) | Wet ink drifts downhill | Adds a physical, playful layer on phones |
| Water (5th swatch) | Hold to push pigment outwards and lighten the middle; drag to smudge | Real watercolour behaviour; softens mistakes instead of erasing them |
| Colour mixing | Inks multiply where they overlap (blue + red goes purple) | Feels like layered pigment, rewards experimenting |
| Pick a colour (6th swatch) | Point the camera at anything; the screen fills with that colour and "Use this colour" makes it an ink. Switch front/back camera | Brings the real world into the painting; built from the class colour-picker exercise (centre sampling, camera switching, black/white text by brightness), improved with an averaged sample, mirrored front camera, labels and a blocked-camera message |
| Sound | A soft tone swells as the bloom grows, a "plip" on touch, a brush hiss on drag; each ink has its own note | Makes holding feel alive; sound never carries meaning on its own and can be muted |

### Paint without touching (hands-free)

The same hold action, triggered without a finger. A ring on the paper shows where the brush is.

| Mode | Steer | Bloom | Best for |
|---|---|---|---|
| **Blow** | Mouse hover or arrow keys; otherwise each breath lands somewhere new | Blow or hum into the mic; louder = faster spread | Phone or laptop; echoes traditional straw-blown ink painting |
| **Hand** (camera) | Move your hand | Pinch thumb and index finger; keep pinching and move to paint | Laptop webcam |
| **Head** (camera) | Turn your head | Open your mouth; wider = faster | People who can't use their hands |
| **Tilt brush** (phone) | Tilt the phone to roll the brush | Hold still for ~0.6 s (dwell), shown by a filling ring | One-handed or no-touch phone use |

Option: "Next ink colour for each bloom", so colours change without touching anything.
Camera and microphone are processed on the device (MediaPipe, Web Audio); nothing is recorded or uploaded. The camera preview blurs the background so only the person is sharp, which protects privacy when demoing or screen-recording.

## 3. Who it's for

- **Primary:** anyone who wants a calm minute, such as a commuter on a phone or a student on a break.
- **Secondary:** people who like art but feel "I can't draw". There's no wrong result.
- **Constraint I'm designing for:** people of all ages, including older users with less precise fingers. No speed, no aim, no reading needed.

## 4. Experience goals (how it should feel)

1. **Calm.** No timers, scores or fail states.
2. **Alive.** The ink keeps moving a little after you lift your finger, like real wet ink.
3. **Instant.** Something visible happens the moment you touch.
4. **Yours.** Every bloom is unique, and you can save it as an image.

## 5. Responsive design (LO3)

| | Phone | Laptop |
|---|---|---|
| Hold | Touch and hold | Mouse press and hold, or **Space** |
| Drag | Finger | Mouse |
| Tilt | Device motion (opt-in button; iPhone asks permission) | Not available, so the button is hidden |
| Hands-free | Blow, Hand, Head, Tilt brush | Blow, Hand, Head (Tilt brush hidden) |
| Layout | Full-screen canvas, toolbar at the bottom within thumb reach, safe-area aware | Same, toolbar centred |
| Bloom size | Scales to the screen's shorter side | Same |

## 6. Accessibility (LO2)

- **No fail state and no speed requirement.** Works one-handed.
- **Large controls:** toolbar buttons are at least 44 × 44 px.
- **Keyboard:** Space = hold, 1–4 = ink colour, 5 = water, 6 = pick a colour from the camera, Ctrl/Cmd+Z = undo, S = save, M = sound, H = hands-free panel, arrow keys = aim the hands-free brush, Esc = close panel / stop hands-free.
- **Hands-free modes** let people with limited hand movement paint by breath, head movement or tilt.
- **Sound is optional:** it adds feeling but never information, it remembers if you muted it, and the mute button is always visible.
- **Screen readers:** buttons have labels, and changes ("Ink: Indigo", "Undone") are announced in a live region.
- **Reduced motion:** follows the system "reduce motion" setting, and there's a **Calm** toggle that turns off tilt drift and shortens spreading.
- **Colour:** the inks are named, not just shown as colours. The tool works the same whichever colour you choose.
- **Undo for everything, including Clear,** so mistakes cost nothing.
- **Home button** returns to the start page, and asks first if there's a painting that would be lost.

## 7. How I'm using Generative AI (LO1, LO4)

- This file is the AI's context. I attach it at the start of every fresh chat.
- **One feature per chat.** Each chat starts fresh, with this file attached and a clear prompt (goal, constraints, what "done" looks like).
- **I judge the output against Section 4.** If it doesn't feel calm, alive, instant and yours, I ask for changes or fix it myself.
- I keep a short log of prompts that worked or failed (Section 10).

## 8. Folder structure

```
Project 3/
├── index.html    landing page (first screen on the Vercel link)
├── landing.css   landing page styles
├── landing.js    background blooms + hold-to-begin button
├── app.html      the ink canvas + toolbar
├── style.css     canvas page layout, toolbar, safe areas
├── sketch.js     p5.js sketch (Bloom class, input, mixing, water, tilt, undo)
├── sound.js      InkSound class: swelling tone, droplet, brush hiss (Web Audio)
├── handsfree.js  HandsFree class: blow, hand, head and tilt-brush modes
├── picker.js     ColourPicker class: pick an ink colour from the camera
└── DESIGN.md     this file: design intent, testing, iteration log
```

**Landing page as onboarding:** the "Hold to begin" button fills with ink while you hold it, so people learn the main action before they reach the paper. Letting go early makes the ink recede and shows a gentle "keep holding" nudge. For accessibility there's a plain "Or go straight to the paper" link, keyboard hold (Space/Enter) works, and screen-reader clicks go straight in.

## 9. Usability testing plan (LO5)

Three rounds, at least 3 people each, on both phone and laptop.

| Round | When | Focus | Questions / tasks |
|---|---|---|---|
| 1 | Week 2 | First impressions | Give no instructions. Do they discover hold? Drag? How long until the first bloom? |
| 2 | Week 3 | Feel and controls | "Make something you'd keep." Can they undo, change ink and save? What feels slow or fake? |
| 3 | Week 4 | Accessibility | Keyboard only; reduced motion; an older user; one-handed on a phone; each hands-free mode (can they make a bloom without touching, within 30 s, without help?) |

What I record: what they did, where they hesitated, quotes, and a 1–5 rating for "calm" and "fun".

## 10. Iteration log

| Date | Feedback / finding | Change made | AI prompt used (short) |
|---|---|---|---|
| 4 Dec 2026 | No way to get back to the start page from the paper | Added a Home button that asks before discarding a painting | "add a Home button to the toolbar" |
| 6 Dec 2026 | Hands-free "not working" when I tried it | Found 4 causes: on iPhone/Safari audio and motion must start right after the tap (fixed); the brush ring started behind the panel (panel now closes itself, brush starts higher); messages only showed inside the panel (added a message bar at the top); gentle humming was below the trigger level (lowered) | "ink-bloom handsfree not working, debug the app" |
| 6 Dec 2026 | Wanted to bring real-world colours in | Added a camera colour picker as a 6th ink, based on the class colour-picker exercise | "use the code as reference" |

## 11. Build and deploy

1. Open `index.html` with a local server (for example the VS Code Live Server extension) to test.
2. To test tilt on a phone, the page must be on **https**. Use the Vercel link.
3. Deploy: push the folder to GitHub, then import it in Vercel (Framework preset: **Other**, no build command). Or run `vercel` in this folder.

## 12. Ideas for later (if time)

- Paper choices (rice paper, kraft, dark paper)
- A time-lapse replay of how a painting was made

Done: sound while holding, ink mixing, water brush, hands-free modes (Dec 2026).
