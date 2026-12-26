import { useEffect, useRef } from "react";
import { Mic, MicOff } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function CallMicrophone({ localVideo, active, micOn }) {
  const { t } = useSettings();
  const meter = useRef(null);

  useEffect(() => {
    const stream = localVideo.current?.srcObject;
    const track = stream?.getAudioTracks()[0];
    const level = meter.current;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!active || !track || !AudioContext) return;

    let audio, source, analyser, timer;
    try {
      audio = new AudioContext();
      source = audio.createMediaStreamSource(stream);
      analyser = audio.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      void audio.resume().catch(() => {});
      timer = window.setInterval(() => {
        if (!track.enabled || track.readyState !== "live") {
          level.value = 0;
          return;
        }
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        level.value = Math.min(1, Math.sqrt(sum / samples.length) * 4);
      }, 80);
    } catch {
      // A level reading is optional when Web Audio cannot analyse the existing stream.
    }

    return () => {
      window.clearInterval(timer);
      source?.disconnect();
      analyser?.disconnect();
      if (audio && audio.state !== "closed") void audio.close().catch(() => {});
      level.value = 0;
    };
  }, [active, localVideo]);

  return (
    <div className="call-microphone">
      <span className="call-microphone-label">
        {active && !micOn ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
        {t("microphone")}
      </span>
      <meter ref={meter} className="call-mic-level" min={0} max={1} aria-label={t("Microphone level")} />
      <span className="muted" role="status"><span className="state-enter" key={active ? micOn : "idle"}>{t(active ? (micOn ? "Microphone on" : "Microphone muted") : "Not tested")}</span></span>
    </div>
  );
}
