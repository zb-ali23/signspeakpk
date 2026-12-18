"""Compare warm English synthesis and verify that Urdu audio survives a language switch."""

import argparse
import hashlib
import io
import json
import os
import wave
from pathlib import Path
from statistics import median
from time import perf_counter

from backend.mms_worker import Engine

ENGLISH = {
    "hello": "Hello.",
    "negation": "I do not want water.",
    "question": "Where is the water?",
    "tomorrow": "I will go to school tomorrow.",
    "greeting": "Hello. How are you?",
    "farewell": "Nice to meet you. Goodbye.",
}
URDU = (
    "سلام۔ آپ کا کیا حال ہے؟",
    "مجھے پانی نہیں چاہیے۔",
    "پانی کہاں ہے؟",
    "آج اسکول جانے کا پروگرام ہے۔",
    "آپ سے مل کر خوشی ہوئی۔ خدا حافظ۔",
)


def pcm(data, numpy):
    with wave.open(io.BytesIO(data), "rb") as stream:
        assert (stream.getframerate(), stream.getnchannels(), stream.getsampwidth()) == (16000, 1, 2)
        return numpy.frombuffer(stream.readframes(stream.getnframes()), dtype="<i2").astype(numpy.float64)


def compare(old, new, numpy):
    base, candidate = pcm(old, numpy), pcm(new, numpy)
    assert base.shape == candidate.shape
    delta = base - candidate
    error = numpy.linalg.norm(delta)
    return {
        "samples": len(base),
        "max_pcm_delta": int(numpy.abs(delta).max()),
        "snr_db": float(20 * numpy.log10(numpy.linalg.norm(base) / error)) if error else None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["torch", "openvino", "paired"])
    parser.add_argument("report", type=Path)
    parser.add_argument("--repetitions", type=int, default=3)
    parser.add_argument("--wav-dir", type=Path)
    args = parser.parse_args()

    import numpy
    import psutil

    engine = Engine(use_english_acceleration=args.mode == "openvino")
    model, _, _ = engine.load("en")
    original = model.decoder
    variants = {args.mode: original}
    if args.mode == "paired":
        from backend.mms_english_decoder import accelerate_english_decoder

        optimized = accelerate_english_decoder(
            engine.torch, original, os.environ["SSP_MMS_EN_DECODER_ONNX"], engine.threads)
        assert optimized is not original, "OpenVINO failed to load for the comparison."
        variants = {"torch": original, "openvino": optimized}
    elif args.mode == "openvino":
        assert getattr(original, "compiled", None) is not None, "OpenVINO failed to load."

    for decoder in variants.values():
        model.decoder = decoder
        engine.synthesize(ENGLISH["hello"], "en", 1)
    urdu_before = [engine.synthesize(text, "ur", 1) for text in URDU]

    rows = []
    for name, text in ENGLISH.items():
        timings = {label: [] for label in variants}
        audio = {}
        for iteration in range(args.repetitions):
            order = list(variants) if iteration % 2 == 0 else list(reversed(variants))
            for label in order:
                model.decoder = variants[label]
                start = perf_counter()
                audio[label] = engine.synthesize(text, "en", 1)
                timings[label].append(perf_counter() - start)
        row = {"text": text, "seconds": {label: median(samples) for label, samples in timings.items()},
               "trials": timings}
        if args.mode == "paired":
            row["audio"] = compare(audio["torch"], audio["openvino"], numpy)
        rows.append(row)
        print(json.dumps(row), flush=True)
        if args.wav_dir and "openvino" in audio:
            args.wav_dir.mkdir(parents=True, exist_ok=True)
            (args.wav_dir / f"{name}.wav").write_bytes(audio["openvino"])

    if "openvino" in variants:
        assert variants["openvino"].compiled is not None, "Measured runs fell back to PyTorch."
    replay = [engine.synthesize(text, "ur", 1) for text in URDU]
    assert urdu_before == replay
    result = {"mode": args.mode, "threads": engine.threads, "rows": rows,
              "urdu_sha256": [hashlib.sha256(data).hexdigest() for data in replay],
              "process_peak_mib": psutil.Process().memory_info().peak_wset / 2**20}
    args.report.write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
