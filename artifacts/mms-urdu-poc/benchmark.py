"""Offline CPU benchmark for the five Urdu review samples.

Run with the isolated Python environment described in the project handoff.
"""

import argparse
import json
import math
import statistics
import subprocess
import sys
import threading
import time
import wave
from hashlib import file_digest
from pathlib import Path
from tempfile import gettempdir
from urllib.request import Request, urlopen
from uuid import uuid4

MODEL = "facebook/mms-tts-urd-script_arabic"
REVISION = "4c4f53d52e4f0b40cb8e7f36dcef66a2a73619c5"
WEIGHTS_SHA256 = "2339cfcdbeb7199e2cd572cba666e28124434818917537939cd016e5ec65886d"
MODEL_FILES = {
    "model.safetensors": 145242872, "config.json": 1641, "special_tokens_map.json": 48,
    "tokenizer_config.json": 302, "vocab.json": 677,
}
SAMPLES = {
    "01-greeting.wav": "سلام۔ آپ کا کیا حال ہے؟",
    "02-negation.wav": "مجھے پانی نہیں چاہیے۔",
    "03-question.wav": "پانی کہاں ہے؟",
    "04-today.wav": "آج اسکول جانے کا پروگرام ہے۔",
    "05-farewell.wav": "آپ سے مل کر خوشی ہوئی۔ خدا حافظ۔",
}
HERE = Path(__file__).resolve().parent
CACHE = Path(gettempdir()) / "ssp-mms-urdu-poc" / "model"
HEALTH = "http://localhost:5173/api/health"


def download(cache):
    cache.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    received = 0
    for filename, size in MODEL_FILES.items():
        target = cache / filename
        if target.is_file() and target.stat().st_size == size:
            continue
        partial = target.with_suffix(target.suffix + ".partial")
        url = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{filename}?download=true&run={uuid4().hex}"
        with urlopen(Request(url, headers={"User-Agent": "SignSpeakPK Urdu TTS evaluation"}), timeout=60) as source:
            with partial.open("wb") as output:
                while chunk := source.read(1024 * 1024):
                    output.write(chunk)
        if partial.stat().st_size != size:
            raise RuntimeError(f"Downloaded size does not match the pinned model file: {filename}")
        partial.replace(target)
        received += size
    with (cache / "model.safetensors").open("rb") as weights:
        if file_digest(weights, "sha256").hexdigest() != WEIGHTS_SHA256:
            raise RuntimeError("Cached safetensors checksum does not match the pinned model.")
    result = {
        "model": MODEL, "revision": REVISION, "downloaded_bytes": received,
        "asset_bytes": sum(MODEL_FILES.values()), "download_seconds": time.perf_counter() - started,
    }
    (HERE / "download.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result))


def worker(cache, threads, repetitions, write_audio):
    started = time.perf_counter()
    import numpy as np
    import psutil
    import torch
    from transformers import AutoTokenizer, VitsModel, __version__ as transformers_version

    if torch.version.cuda is not None:
        raise RuntimeError("This benchmark requires the PyTorch CPU wheel.")
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    imported = time.perf_counter()
    model = VitsModel.from_pretrained(cache, local_files_only=True, use_safetensors=True).eval()
    tokenizer = AutoTokenizer.from_pretrained(cache, local_files_only=True, trust_remote_code=False)
    vocabulary = tokenizer.get_vocab()
    sample_rate = model.config.sampling_rate
    loaded = time.perf_counter()

    def synthesize(text, seed):
        start = time.perf_counter()
        inputs = tokenizer(text, return_tensors="pt")
        unknown = (inputs["input_ids"] == tokenizer.unk_token_id).sum().item()
        torch.manual_seed(seed)
        with torch.inference_mode():
            output = model(**inputs).waveform[0].numpy()
        elapsed = time.perf_counter() - start
        if not len(output) or not np.isfinite(output).all():
            raise RuntimeError("Waveform is empty or non-finite.")
        return output, elapsed, unknown

    _, first_inference, _ = synthesize(next(iter(SAMPLES.values())), seed=42)
    cold_ready = time.perf_counter() - started
    all_latencies = []
    rows = []
    for filename, text in SAMPLES.items():
        latencies = []
        for repeat in range(repetitions):
            samples, elapsed, unknown = synthesize(text, seed=42)
            latencies.append(elapsed)
        all_latencies.extend(latencies)
        peak = float(np.max(np.abs(samples)))
        rms = math.sqrt(float(np.mean(np.square(samples))))
        if peak <= 0.0001 or rms <= 0.0001:
            raise RuntimeError("Waveform is silent.")
        if write_audio:
            pcm = (samples * (0.95 / max(1, peak)) * 32767).astype("<i2")
            with wave.open(str(HERE / filename), "wb") as stream:
                stream.setparams((1, 2, sample_rate, len(pcm), "NONE", "not compressed"))
                stream.writeframes(pcm.tobytes())
        rows.append({
            "file": filename, "text": text, "duration_seconds": len(samples) / sample_rate,
            "warm_median_seconds": statistics.median(latencies), "unknown_tokens": unknown,
            "characters_outside_vocabulary": sorted(set(text) - vocabulary.keys()),
            "source_peak": peak, "source_rms": rms,
        })
    memory = psutil.Process().memory_info()
    result = {
        "threads": threads, "torch": str(torch.__version__), "transformers": transformers_version,
        "sample_rate_hz": sample_rate, "parameter_device": str(next(model.parameters()).device),
        "imports_seconds": imported - started, "load_seconds": loaded - imported,
        "first_inference_seconds": first_inference, "cold_ready_seconds": cold_ready,
        "warm_median_seconds": statistics.median(all_latencies),
        "warm_p95_seconds": statistics.quantiles(all_latencies, n=20, method="inclusive")[-1],
        "peak_working_set_bytes": memory.peak_wset,
        "repetitions_per_sample": repetitions, "samples": rows,
    }
    print(json.dumps(result, ensure_ascii=False))


def observe_health(stop, checks):
    while not stop.is_set():
        try:
            with urlopen(HEALTH, timeout=5) as response:
                checks.append(response.status)
        except OSError:
            checks.append(None)
        stop.wait(0.75)


def benchmark(cache):
    stop = threading.Event()
    checks = []
    monitor = threading.Thread(target=observe_health, args=(stop, checks), daemon=True)
    monitor.start()

    def run(threads, repetitions, save=False):
        command = [sys.executable, str(Path(__file__).resolve()), "--cache", str(cache), "worker",
                   "--threads", str(threads), "--repetitions", str(repetitions)]
        if save:
            command.append("--write-audio")
        process = subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace")
        if process.returncode:
            raise RuntimeError(f"Benchmark worker failed with {threads} threads:\n{process.stderr}")
        return json.loads(process.stdout)

    try:
        sweep = [run(threads, 3) for threads in (1, 2, 4)]
        selected = min(sweep, key=lambda result: result["warm_median_seconds"])
        samples = run(selected["threads"], 5, save=True)
    finally:
        stop.set()
        monitor.join()
    result = {
        "model": MODEL, "revision": REVISION, "sweep": sweep, "selected_run": samples,
        "stack_health_checks": checks,
    }
    (HERE / "benchmark.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("command", choices=["download", "benchmark", "worker"])
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--repetitions", type=int, default=3)
    parser.add_argument("--write-audio", action="store_true")
    args = parser.parse_args()
    if args.command == "download":
        download(args.cache)
    elif args.command == "benchmark":
        benchmark(args.cache)
    else:
        worker(args.cache, args.threads, args.repetitions, args.write_audio)


if __name__ == "__main__":
    main()

