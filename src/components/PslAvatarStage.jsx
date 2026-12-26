import { Component, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AnimationMixer, Box3, FrontSide, ImageLoader, LoopOnce, NeutralToneMapping, Quaternion, SRGBColorSpace, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { applyAvatarPose, buildAvatarClip, captureAvatarPose } from "../avatar/keyframes.js";

const MODEL = "/avatar/rocketbox-male-04.glb";
const CLOTHING = "/avatar/rocketbox-signing-clothing.webp";
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
const REQUIRED_BONES = ["Head", "Hips", ...["Left", "Right"].flatMap((side) => [
  ...["Shoulder", "Arm", "ForeArm", "Hand"].map((joint) => side + joint),
  ...FINGERS.flatMap((finger) => [1, 2, 3].map((joint) => side + "Hand" + finger + joint)),
])];

function dispose(scene) {
  const resources = new Set();
  const images = new Set();
  scene.traverse((mesh) => {
    if (mesh.geometry) resources.add(mesh.geometry);
    if (mesh.skeleton) resources.add(mesh.skeleton);
    for (const material of [mesh.material].flat().filter(Boolean)) {
      resources.add(material);
      for (const texture of Object.values(material).filter((value) => value?.isTexture)) {
        resources.add(texture);
        if (texture.image?.close) images.add(texture.image);
      }
    }
  });
  resources.forEach((item) => item.dispose());
  images.forEach((item) => item.close());
}

function aim(rig, name, childName, direction) {
  const bone = rig.get(name);
  const child = rig.get(childName);
  const current = child.getWorldPosition(new Vector3()).sub(bone.getWorldPosition(new Vector3())).normalize();
  const correction = new Quaternion().setFromUnitVectors(current, direction.normalize());
  const parent = bone.parent.getWorldQuaternion(new Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(correction).multiply(parent));
  bone.updateWorldMatrix(false, true);
}

function mapRig(model) {
  const bones = new Map();
  const face = new Map();
  model.traverse((node) => {
    if (node.isBone) bones.set(node.name, node);
    if (node.morphTargetDictionary) {
      for (const [name, index] of Object.entries(node.morphTargetDictionary)) {
        face.set(name, { node, index });
      }
    }
  });
  if (REQUIRED_BONES.some((name) => !bones.has(name))) throw new Error("Avatar rig is incomplete.");
  model.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model);
  const height = bounds.max.y - bounds.min.y;
  const center = bounds.getCenter(new Vector3());
  model.position.sub(new Vector3(center.x, bounds.min.y, center.z));
  const wrapperHeight = height || 1;
  model.scale.multiplyScalar(1 / wrapperHeight);
  model.position.divideScalar(wrapperHeight);
  model.updateMatrixWorld(true);

  for (const side of ["Left", "Right"]) {
    const sideX = bones.get(side + "Hand").getWorldPosition(new Vector3()).x > 0 ? 1 : -1;
    aim(bones, side + "Arm", side + "ForeArm", new Vector3(sideX * 0.55, -0.79, 0.25));
    aim(bones, side + "ForeArm", side + "Hand", new Vector3(sideX * -0.2, -0.15, 0.97));
  }
  return {
    bones, face,
    neutral: new Map([...bones].map(([name, joint]) => [name, joint.quaternion.clone()])),
  };
}

async function prepareMaterials(model, mobile) {
  let body;
  model.traverse((mesh) => {
    for (const material of [mesh.material].flat().filter(Boolean)) {
      if (!["m006_body", "m006_head", "m006_opacity"].includes(material.name)) continue;
      // The glTF default is fully metallic. Skin, fabric and hair are dielectric.
      material.metalness = 0;
      if (material.name === "m006_opacity") {
        // Hair cards are dielectric and can be rendered in one pass. Keep their blended edges.
        material.forceSinglePass = true;
        if (!mobile) {
          material.roughness = 0.9;
          material.specularIntensity = 0.35;
          material.specularColor?.setScalar(1);
          material.alphaTest = 0.04;
        }
      } else {
        material.side = FrontSide;
        if (!mobile) {
          material.roughness = material.name === "m006_head" ? 0.76 : 0.88;
          if (material.name === "m006_head") material.normalScale.multiplyScalar(0.88);
        }
      }
      if (material.name === "m006_body" && material.map) body = material;
    }
  });
  if (!body) return;
  try {
    const image = await new ImageLoader().loadAsync(CLOTHING);
    const original = body.map.image;
    body.map.image = image;
    body.map.needsUpdate = true;
    original?.close?.();
  } catch {
    // The bundled base-color map is still available if the clothing map fails.
  }
}

function configureRenderer(gl, model, mobile) {
  gl.outputColorSpace = SRGBColorSpace;
  gl.toneMapping = NeutralToneMapping;
  gl.toneMappingExposure = mobile ? 1 : 1.13;
  if (!mobile) {
    const anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    model.traverse((mesh) => {
      for (const material of [mesh.material].flat().filter(Boolean)) {
        // The GLB already uses mipmapped trilinear filtering. Improve angled color-map sampling.
        if (material.map) material.map.anisotropy = anisotropy;
      }
    });
  }
}

function AvatarModel({ model, rig, clipUrl, playing, speed, replay, onEnded, onClipState, onPlaybackProgress, playbackClock, frameTime, mobile, onLowerResolution }) {
  const [action, setAction] = useState(null);
  const mixer = useMemo(() => new AnimationMixer(model), [model]);
  const { invalidate, viewport, size, gl } = useThree();
  const slowFrames = useRef(0);
  const lastProgress = useRef(0);
  const outgoingPose = useRef(null);
  const playbackContinues = useRef(playing);
  playbackContinues.current = playing;
  const ratio = size.width / (size.height || 1);
  // Animated framing keeps the lower hands visible through the conversation.
  const centerY = clipUrl ? 0.683 : 0.719;
  const zoom = size.height / Math.max(clipUrl ? 0.66 : 0.61, 0.80 / ratio);

  useEffect(() => {
    const ended = () => onEnded();
    mixer.addEventListener("finished", ended);
    return () => mixer.removeEventListener("finished", ended);
  }, [mixer, onEnded]);

  useEffect(() => {
    setAction(null);
    if (!clipUrl) {
      outgoingPose.current = null;
      applyAvatarPose(rig);
      onClipState("idle");
      invalidate();
      return;
    }
    const controller = new AbortController();
    let clip;
    onClipState("loading");
    fetch(clipUrl, { signal: controller.signal, redirect: "error", credentials: "omit" }).then(async (response) => {
      if (!response.ok) throw new Error("Clip unavailable.");
      return response.json();
    }).then((data) => {
      if (controller.signal.aborted) return;
      clip = buildAvatarClip(data, rig, outgoingPose.current);
      const next = mixer.clipAction(clip).setLoop(LoopOnce, 1);
      next.clampWhenFinished = true;
      next.play();
      next.paused = true;
      setAction(next);
      onClipState("ready", clipUrl);
      lastProgress.current = 0;
      onPlaybackProgress?.(0, clip.duration);
      invalidate();
    }).catch(() => {
      if (controller.signal.aborted) return;
      outgoingPose.current = null;
      applyAvatarPose(rig);
      onClipState("error");
      invalidate();
    });
    return () => {
      controller.abort();
      if (clip) {
        outgoingPose.current = playbackContinues.current ? captureAvatarPose(rig) : null;
        mixer.stopAllAction();
        mixer.uncacheClip(clip);
        applyAvatarPose(rig, outgoingPose.current);
        invalidate();
      }
    };
  }, [clipUrl, rig, mixer, invalidate, onClipState, onPlaybackProgress, replay]);

  useEffect(() => {
    if (!action) return;
    if (playing && action.time >= action.getClip().duration) action.reset().play();
    action.paused = !playing;
    action.setEffectiveTimeScale(playbackClock ? 1 : speed);
    invalidate();
  }, [action, playing, speed, playbackClock, invalidate]);

  useEffect(() => {
    if (!action || playing || frameTime == null) return;
    action.time = Math.min(frameTime, action.getClip().duration);
    mixer.update(0);
    invalidate();
  }, [action, frameTime, playing, mixer, invalidate]);

  useFrame((_, dt) => {
    if (!playing || !action) return;
    mixer.update(playbackClock ? Math.max(0, playbackClock() - action.time) : Math.min(dt, 0.05));
    if (onPlaybackProgress) {
      const duration = action.getClip().duration;
      const time = Math.min(action.time, duration);
      if (Math.abs(time - lastProgress.current) >= 0.125 || (time === duration && time !== lastProgress.current)) {
        lastProgress.current = time;
        onPlaybackProgress(time, duration);
      }
    }
    if (!mobile) {
      if (dt > 0.04 && dt < 0.18) slowFrames.current++;
      else slowFrames.current = Math.max(0, slowFrames.current - 1);
      if (slowFrames.current >= 16 && viewport.dpr > 0.75) {
        onLowerResolution();
        slowFrames.current = 0;
      }
    }
    invalidate();
  });

  useEffect(() => {
    const camera = gl.domElement;
    const lost = (event) => { event.preventDefault(); onClipState("webgl"); };
    camera.addEventListener("webglcontextlost", lost);
    return () => camera.removeEventListener("webglcontextlost", lost);
  }, [gl, onClipState]);

  return <>
    <StageCamera zoom={zoom} centerY={centerY} />
    <hemisphereLight args={mobile ? ["#ffffff", "#f2f2f2", 1.45] : ["#f6faff", "#d3d7df", 1.85]} />
    <directionalLight position={mobile ? [1.5, 2, 4] : [1.65, 2.3, 4]} color={mobile ? "#ffffff" : "#fffaf5"} intensity={mobile ? 2.1 : 2.4} />
    <directionalLight position={mobile ? [-2, 0.5, 3] : [-2.2, 2.6, -2.4]} color={mobile ? "#ffffff" : "#e3f2ff"} intensity={mobile ? 0.9 : 0.6} />
    <primitive object={model} />
  </>;
}

function StageCamera({ zoom, centerY }) {
  const { camera, invalidate } = useThree();
  useEffect(() => {
    camera.position.set(0, centerY, 3);
    camera.lookAt(0, centerY, 0);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, zoom, centerY, invalidate]);
  return null;
}

class WebGLBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function PslAvatarStage(props) {
  const { t } = useSettings();
  const [mobile] = useState(() => window.matchMedia("(max-width: 600px), (pointer: coarse)").matches);
  const [deviceDpr] = useState(() => Math.min(window.devicePixelRatio || 1, 2));
  const [playbackDpr, setPlaybackDpr] = useState(deviceDpr);
  const lowerResolution = useCallback(() => setPlaybackDpr(value => Math.max(0.75, value - 0.125)), []);
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let object;
    fetch(MODEL, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Avatar unavailable.");
      const binary = await response.arrayBuffer();
      if (!controller.signal.aborted) return new GLTFLoader().parseAsync(binary, "/avatar/");
      return null;
    }).then(async (gltf) => {
      if (!gltf) return;
      if (!controller.signal.aborted) await prepareMaterials(gltf.scene, mobile);
      object = gltf.scene;
      if (controller.signal.aborted) { dispose(object); return; }
      setAsset({ model: object, rig: mapRig(object) });
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => {
      controller.abort();
      if (object) dispose(object);
    };
  }, [mobile]);

  const fallback = <p role="status" className="avatar-status">{t("avatarError")}</p>;
  if (error) return fallback;
  if (!asset) return <p role="status" className="avatar-status">{t("avatarLoading")}</p>;
  return (
    <WebGLBoundary fallback={fallback}>
      <Canvas orthographic dpr={mobile ? 1 : props.playing ? playbackDpr : Math.max(deviceDpr, 1.25)} frameloop="demand" fallback={fallback}
        gl={{ alpha: true, antialias: !mobile, powerPreference: "low-power" }}
        onCreated={({ gl }) => configureRenderer(gl, asset.model, mobile)}
        aria-label={t("avatar")}>
        <AvatarModel {...asset} {...props} mobile={mobile} onLowerResolution={lowerResolution} />
      </Canvas>
    </WebGLBoundary>
  );
}

