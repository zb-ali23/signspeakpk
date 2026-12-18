# M6 PSL demo animation authoring

The private [candidate registry](../avatar-authoring/registry.json) lists the seven phrases in demo order and records user authorization for private derivation and review. The user rated every animation Good and approved all seven for prototype visual use. Fluent signer review and separate publication permission remain pending.

## Test the prototype within SignSpeakPK

Start the development backend and Vite. Sign in, open **Text to Sign**, then choose **Private M6 prototype**. Select the seven animation JSONs from `avatar-authoring/drafts/` in **Local draft clips**. The page starts with the complete demo text. Choose **Map prototype text**, **Load 3D avatar**, then **Play**. The matcher recognizes the recorded English and Urdu prototype aliases. To test unsupported handling, use `Hello. Unavailableword. Goodbye.` and confirm playback stops at the unsupported word.

Prototype matching requires a signed-in development account. It returns phrase IDs and unsupported words, and the browser links those IDs to the local files. File bytes stay in the browser. The production build excludes the prototype page, and the production API excludes prototype matches.

## Review the private M6 conversation

With Vite running, open the [local review page](http://localhost:5173/scripts/avatar-review.html). Select the seven MP4s in the **Reference videos** picker. In **Draft clips and review manifest**, select `demo-review.json` and the seven named draft clip JSON files from `avatar-authoring/drafts/`. Use **Conversation step** for an individual clip, **Inspect clip time** for synchronized frames, or **Play complete conversation** to run the seven steps in order. Pause, replay and speed controls share the reference video clock. The existing avatar stage blends the previous pose into the next clip over up to 120 ms. A missing reference or draft stops playback at the affected step and leaves its label visible.

Each new draft includes one take of its source phrase. The 26.24 s of authored motion occupies 331,833 bytes of JSON, or about 107 kB gzip across the seven clips. References and drafts are opened through local file pickers. The production vocabulary and manifest retain their publication and linguistic review gates.

| Private draft | Reference in-point | Duration | Tracking intervals flagged |
| --- | ---: | ---: | ---: |
| Hello | 1.32 s | 2.44 s | See Hello review below |
| How are you? | 1.20 s | 3.00 s | 4 |
| I am fine thank you | 0.64 s | 3.32 s | 7 |
| I am a student | 2.60 s | 4.56 s | 4 |
| I am learning sign language | 4.44 s | 4.52 s | 7 |
| Nice to meet you | 1.80 s | 4.60 s | 8 plus 1 visual review flag |
| Goodbye | 1.60 s | 3.80 s | 4 |

Open **Tracking corrections to review** to see intervals in clip time. Detector flags cover missing landmarks, low arm visibility and abrupt hand direction changes. The learning clip gained seven left-hand and six right-hand detections through a targeted crop pass and still needs review around the two-handed motion. Nice to meet you needs facial review during the first 0.52 s and a hand-spacing check at 2.40 s, when the avatar's hands appear farther apart than the reference. Sleeve overlap and hands crossing can obscure individual fingers even when a hand is detected. Keep the draft status until a fluent signer checks the motion and transitions.

A continuous browser run rendered at 29.6–30.2 FPS across the seven steps on desktop Chrome with Intel Iris Xe at a 390 × 844 touch viewport. The test exercised pause, replay, half speed, the synchronized time slider, all six transitions, and a missing clip that stopped playback. Physical phone performance is pending.

To regenerate one of the new drafts and refresh the local playlist:

```powershell
.venv/Scripts/python.exe scripts/capture-avatar-reference.py "$env:TEMP/ssp-avatar-runtime" avatar-authoring/drafts/how-are-you.json
node scripts/avatar-clips.mjs validate how-are-you avatar-authoring/drafts/how-are-you.json
node scripts/build-avatar-review.mjs
```

Use `--recover-hands` when regenerating `i-am-learning-sign-language.json`. The runtime reads only the authorized candidate and writes keyframes and review flags. Landmark coordinates stay in memory.

## Review the Hello draft

Use the private review page above. To load Hello alone, choose `Signs/hello_1622639997_27565.mp4` as the reference and select `demo-review.json` plus `hello.json` in the draft picker. **Play** uses the registered in-point and keeps the avatar on the video clock after the entry blend. Direct HTTP requests for the reference and draft returned 403.

MediaPipe Tasks Vision 0.10.14 ran locally on CPU at the source's 25 fps, using Pose Landmarker Lite, Hand Landmarker and Face Landmarker. Pose and face tracked on all 62 frames. Right-hand landmarks were detected on 45 frames, and the left hand was outside reliable tracking. Both arms follow the body pose, while the right wrist and all 15 right finger joints have their own tracks. The existing rig also has all 15 left finger joints. The draft uses the original rig, 22 rotation tracks and 20 facial morph tracks. [Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) · [Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) · [Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)

Right-hand orientation uses a palm frame, with per-joint fingertip directions from estimated landmark depth. Short gaps between hand detections are interpolated. When reliable hand measurements are unavailable, the wrist and fingers use the rig's neutral pose. Facial scores are mapped to matching morphs relative to the lead-in. Angular smoothing is capped at about 2.6 degrees per sample, then tracks are reduced with a 1.3-degree quaternion tolerance and 0.025 facial-weight tolerance. A fluent signer must assess handshape, orientation, timing and facial cues from the preview.

| Measurement | Result |
| --- | ---: |
| Clip JSON | 20,649 bytes |
| Gzip estimate | 6,554 bytes |
| Initial rig and clip ready | 721 ms in one local run |
| Rendered frames on mobile emulation | 16.2–16.3 fps across three runs |

Measured in desktop Chromium at a 390 × 844 viewport, DPR 2 and SwiftShader. Initial readiness includes loading the existing rig and waiting for reference video metadata. Physical phone performance remains pending. All 28 frontend tests, the draft validator and the production build passed.

The extraction script reads the single approved source and streams landmarks to the retargeter in memory. It accepts a local runtime directory containing the unpacked `@mediapipe/tasks-vision@0.10.14` under `package/` and the task models named `pose_landmarker.task`, `hand_landmarker.task` and `face_landmarker.task`. The release build excludes the recording and draft.

```powershell
.venv/Scripts/python.exe scripts/capture-avatar-reference.py "$env:TEMP/ssp-avatar-runtime" avatar-authoring/drafts/hello.json
node scripts/avatar-clips.mjs validate hello avatar-authoring/drafts/hello.json
```

## Hello motion refinement

The lighting and clothing are user approved. The closer orthographic frame shows the face and hands with both arms in view at the inspected poses. The local preview's **Inspect clip time** slider seeks both panels to the same authored time. At 0.40, 0.88 and 1.40 s, the reference and avatar were compared directly. The raised avatar wrist now sits nearer the reference's cheek-level position. The faces were compared for the lead-in smile, mouth opening and lower lip motion. The adjusted morphs preserve the lead-in smile, use visible lip separation to inform jaw opening and reduce the lower-lip shrug. These are draft corrections for fluent signer review. [Avatar-only frames from the refined clip](../avatar-authoring/drafts/presentation/refined-key-frames.png)

Wrist placement uses detected image coordinates scaled to rig shoulder width, keeps the body estimate for depth, and solves the elbow and wrist with the original arm lengths. For the 45 tracked right-hand frames, mean two-dimensional fit error at the solver step fell from 0.187 to 0.028 shoulder widths against the derived wrist target. That measurement precedes smoothing and keyframe reduction. The revised 2.44 s clip contains 21 facial tracks and is 20,888 bytes.

The mobile stage now uses DPR 1, front-face culling on opaque materials, a single pass for transparent materials and no multisample antialiasing. In three runs at a 390 × 844 viewport with Chrome and Intel Iris Xe through ANGLE D3D11, the previous presentation rendered at 29.8–30.2 fps and the refined presentation at 30.2 fps in each run. SwiftShader remained slower, and physical phone performance is pending. The existing rig validator, all 28 frontend tests and the production build passed.

## Hello presentation review

The before and after captures show the raised-hand portion of the same draft. The original GLB leaves metalness unspecified and Three.js loads it as fully metallic. With no environment map, that left the face, hands and jacket dark under the stage lights. Base color maps already use sRGB. The stage now uses sRGB output, Neutral tone mapping at exposure 1, matte materials, a neutral hemisphere light and two frontal lights. The wider orthographic view brings the forearms and lowered hand into the Hello frame. [Before and after](../avatar-authoring/drafts/presentation/before-after.png) · [React Three Fiber renderer defaults](https://r3f.docs.pmnd.rs/api/canvas)

The alternate blue-gray clothing map adds 161,650 bytes as lossless WebP. Its hand texture regions match the original byte for byte, and the face keeps its original texture. The stage reuses the original mesh, normals and rig, with the original body map as a loading fallback. The original GLB hash and draft validation still match. The lighting setup uses the existing three lights, with shadow rendering disabled.

| Mobile-emulated Hello preview | Before | After |
| --- | ---: | ---: |
| Rendered FPS, three runs | 15.1–15.7 | 16.0–17.0 |
| Initial readiness, one run per version | 421 ms | 358 ms |

Desktop Chromium used SwiftShader at 390 × 844 and DPR 2. Readiness includes the rig, draft and video metadata. These are local samples. Physical phone performance and fluent signer review are pending.

## Before authoring a candidate

1. Record permission to derive motion from the exact reference in `permission.derivationRecord`. Keep permission evidence in the project's approved private storage. Record permission to distribute the derived animation separately in `permission.publicationRecord`.
2. After derivation permission is documented, inspect the reference locally. Mark the first and last deliberate poses and annotate timing, handshapes, orientation, position, two-hand coordination, head and facial movement. Use the existing Rocketbox rig and save the draft under the ignored `avatar-authoring/drafts/` directory.
3. Validate the draft against the bundled rig before opening it in a local review fixture. Use `node scripts/avatar-clips.mjs validate <candidate-id> <path-to-local-keyframes.json>`. The validator checks the rig version, duration, ordered finite keyframes, known bone and facial target names, and facial weight ranges. It reads keyframe JSON. The development server blocks both the reference directory and private authoring directory.
4. Have a fluent PSL reviewer check each clip and every adjacent transition in the intended demo order. Record the review evidence in `review.record` after approval. Only then copy the approved clip to `public/avatar/clips/` and add an available, reviewed entry to `public/avatar/manifest.json` with the matching ID, duration, rig version and approved aliases. Run `npm run avatar:check` and repeat browser tests after release assembly.

## Keyframe format

Use `rigVersion: "rocketbox-male-04-v1"` and a duration in seconds. Each `rotations` entry targets a named bone, with at least two frames in `[seconds, x, y, z]` format. Rotations are local Euler offsets in radians relative to the calibrated pose. Three.js plays the compiled quaternion tracks. Optional `face` entries target a named morph with `[seconds, weight]` frames and weights from 0 to 1. Use an explicit pose at time zero to make the intended starting pose clear. The bundled [technical clip](../public/avatar/clips/rig-demo.json) demonstrates the format.

The player inserts a transition of up to 120 ms before the first authored frame. It starts from the outgoing pose during continuous playback, moves into the incoming pose, and returns tracks absent from the next clip to neutral. Authored keyframe times are preserved relative to the end of the transition. Pausing freezes both the transition and the clip. An unavailable step resets the rig and leaves the text visible. Review the transition in context before treating it as suitable for signing.

## Local verification

- `npm run avatar:check` validates the available release clips and checks reference filenames. The production build runs the same check before bundling. The check does not open the video files.
- `npm test` checks malformed keyframes, interpolation, untouched authored timing, speed, pause, and completion with synthetic motion.
- `python backend/tests/browser_smoke.py` exercises the existing player with a synthetic sequence, including repeated clip URLs, replay, an unsupported step, reduced motion, and asset and WebGL fallbacks.

