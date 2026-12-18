"""Extract one local reference and stream it into the avatar retargeter."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import subprocess
from threading import Thread

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("runtime", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--start", type=float)
parser.add_argument("--end", type=float)
parser.add_argument("--recover-hands", action="store_true")
args = parser.parse_args()
registry = json.loads(Path("avatar-authoring/registry.json").read_text(encoding="utf-8"))
candidate = next((x for x in registry["candidates"] if x["plannedClip"] == args.output.name), None)
if not candidate or not (candidate.get("permission") or {}).get("derivationRecord"):
    raise SystemExit("Private derivation permission is required.")
source = Path("Signs") / candidate["referenceFile"]
start = candidate["excerpt"]["start"] if args.start is None else args.start
end = candidate["excerpt"]["end"] if args.end is None else args.end
if not 0 <= start < end or end - start > 15:
    raise SystemExit("The selected excerpt must be between zero and 15 seconds long.")
drafts = Path("avatar-authoring/drafts").resolve()
if not args.output.resolve().is_relative_to(drafts):
    raise SystemExit("Use an output path inside avatar-authoring/drafts.")

files = {"/reference.mp4": source}
for path in (args.runtime / "package").rglob("*"):
    if path.is_file() and path.suffix in {".wasm", ".js", ".mjs"}:
        files["/" + path.relative_to(args.runtime).as_posix()] = path
for name in ("pose", "hand", "face"):
    files[f"/{name}.task"] = args.runtime / f"{name}_landmarker.task"


class PreviewServer(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            body, kind = b"<!doctype html><title>Local extraction</title>", "text/html"
        elif self.path in files:
            path = files[self.path]
            body = path.read_bytes()
            kind = ({".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm"}
                    .get(path.suffix) or mimetypes.guess_type(path)[0] or "application/octet-stream")
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", len(body))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def review_ranges(frames):
    """Return intervals for review without persisting the landmark coordinates."""
    flags = {}

    def mark(reason, frame):
        spans = flags.setdefault(reason, [])
        time = round(frame["time"], 2)
        if spans and time - spans[-1][1] < .061:
            spans[-1][1] = time
        else:
            spans.append([time, time])

    previous = {}
    for frame in frames:
        pose = frame["screenPose"]
        if not pose:
            mark("Body missing", frame)
        if not frame["facial"] or not frame["expression"]:
            mark("Face missing", frame)
        if not pose:
            continue
        shoulder_y = (pose[11][1] + pose[12][1]) / 2
        hip_y = (pose[23][1] + pose[24][1]) / 2
        for side, wrist_index in (("left", 15), ("right", 16)):
            wrist = pose[wrist_index]
            active = wrist[1] < shoulder_y + .82 * (hip_y - shoulder_y)
            hand = frame[side]
            if active and not hand:
                mark(f"{side.title()} hand missing in signing area", frame)
            if active and min(wrist[3], pose[wrist_index - 2][3]) < .5:
                mark(f"{side.title()} arm low visibility", frame)
            if hand and side in previous:
                earlier = previous[side]
                if frame["time"] - earlier["time"] < .061:
                    old = earlier[side]
                    v = [hand[9][i] - hand[0][i] for i in range(3)]
                    w = [old[9][i] - old[0][i] for i in range(3)]
                    dot = sum(a * b for a, b in zip(v, w))
                    if dot < 0:
                        mark(f"{side.title()} hand direction jump", frame)
            if hand:
                previous[side] = frame
    return flags


with ThreadingHTTPServer(("127.0.0.1", 0), PreviewServer) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome")
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            frames = page.evaluate("""async ({start, end, crop, recoverHands}) => {
              const {FilesetResolver, PoseLandmarker, HandLandmarker, FaceLandmarker}
                = await import('/package/vision_bundle.mjs');
              const files = await FilesetResolver.forVisionTasks('/package/wasm');
              const options = name => ({baseOptions:{modelAssetPath:'/'+name+'.task',delegate:'CPU'},
                runningMode:'VIDEO'});
              const pose = await PoseLandmarker.createFromOptions(files, options('pose'));
              const hands = await HandLandmarker.createFromOptions(files, {...options('hand'),numHands:2});
              const recovery = recoverHands ? await HandLandmarker.createFromOptions(files,
                {...options('hand'),runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.6}) : null;
              const face = await FaceLandmarker.createFromOptions(files, {...options('face'),outputFaceBlendshapes:true});
              const video = document.createElement('video');
              video.muted = true;
              const loaded = new Promise((yes,no) => {
                video.onloadeddata = yes;
                video.onerror = no;
              });
              const url = URL.createObjectURL(await (await fetch('/reference.mp4')).blob());
              video.src = url;
              await loaded;
              const canvas = document.createElement('canvas');
              canvas.width = Math.round(video.videoWidth * crop);
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d');
              const inset = document.createElement('canvas');
              inset.width = inset.height = 256;
              const insetContext = inset.getContext('2d');
              const points = entries => entries?.map(p => [p.x,p.y,p.z,p.visibility ?? 1]) ?? null;
              const result = [];
              const first = Math.round(start * 25);
              if (Math.round(end * 25) / 25 >= video.duration) throw new Error("Excerpt exceeds reference length.");
              for(let frame=Math.max(1,first-8); frame<=Math.round(end*25); frame++){
                const time = frame / 25;
                await new Promise(yes => {
                  video.onseeked = yes;
                  video.currentTime = time;
                });
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
                const timestamp = frame * 40;
                const p = pose.detectForVideo(canvas,timestamp);
                const h = hands.detectForVideo(canvas,timestamp);
                const f = face.detectForVideo(canvas,timestamp);
                if(frame < first) continue;
                const row = {time:(frame-first)/25,aspect:canvas.width/canvas.height,
                  pose:points(p.worldLandmarks[0]),screenPose:points(p.landmarks[0]),
                  left:null,right:null,facial:points(f.faceLandmarks[0]),
                  expression:Object.fromEntries((f.faceBlendshapes[0]?.categories ?? [])
                    .map(({categoryName,score}) => [categoryName,score]))};
                const wrist = side => p.landmarks[0]?.[side === "left" ? 15 : 16];
                if (wrist("left") && wrist("right") && h.landmarks.length) {
                  const distance = (hand, side) => Math.hypot(hand[0].x-wrist(side).x,hand[0].y-wrist(side).y);
                  const [a,b] = h.landmarks;
                  const leftFirst = b
                    ? distance(a,"left")+distance(b,"right") <= distance(a,"right")+distance(b,"left")
                    : distance(a,"left") <= distance(a,"right");
                  for (const [side, hand] of [["left",leftFirst ? a : b], ["right",leftFirst ? b : a]]) {
                    if (hand && distance(hand,side) < .13) row[side] = points(hand);
                  }
                }
                if (recovery && p.landmarks[0]) {
                  const landmarks = p.landmarks[0];
                  const shoulders = (landmarks[11].y+landmarks[12].y)/2;
                  const hips = (landmarks[23].y+landmarks[24].y)/2;
                  const width = Math.abs(landmarks[11].x-landmarks[12].x)*canvas.width;
                  const square = Math.max(80, Math.min(canvas.height*.52, width*1.65));
                  for (const side of ["left","right"]) {
                    const w = wrist(side);
                    if (row[side] || w.y > shoulders+.82*(hips-shoulders)) continue;
                    const other = wrist(side === "left" ? "right" : "left");
                    const x = Math.max(0, Math.min(canvas.width-square, w.x*canvas.width-square/2));
                    const y = Math.max(0, Math.min(canvas.height-square, w.y*canvas.height-square/2));
                    insetContext.drawImage(canvas,x,y,square,square,0,0,256,256);
                    const map = point => ({x:(x+point.x*square)/canvas.width,
                      y:(y+point.y*square)/canvas.height,z:point.z*square/canvas.width});
                    const distance = (hand, to) => Math.hypot(hand[0].x-to.x, hand[0].y-to.y);
                    const match = recovery.detect(inset).landmarks.map(hand => hand.map(map))
                      .filter(hand => distance(hand,w) < .07 && distance(hand,w) < distance(hand,other))
                      .sort((a,b) => distance(a,w)-distance(b,w))[0];
                    if (match) row[side] = points(match);
                  }
                }
                result.push(row);
              }
              URL.revokeObjectURL(url);
              return result;
            }""", {"start": start, "end": end,
                    "crop": 0.56 if candidate["id"] == "i-am-fine-thank-you" else 1,
                    "recoverHands": args.recover_hands})
            browser.close()
        subprocess.run(["node", "scripts/retarget-avatar.mjs", str(args.output)],
                       input="".join(json.dumps(row) + "\n" for row in frames), text=True, check=True)
        clip = json.loads(args.output.read_text(encoding="utf-8"))
        result = {
            "id": candidate["id"], "label": candidate["label"], "reference": source.name,
            "clip": args.output.name, "start": round(round(start * 25) / 25, 2),
            "duration": clip["duration"], "bytes": args.output.stat().st_size,
            "frames": len(frames),
            "detected": {name: sum(bool(frame[name]) for frame in frames)
                         for name in ("pose", "left", "right", "facial")},
            "flags": review_ranges(frames),
        }
        args.output.with_suffix(".review.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    finally:
        server.shutdown()
