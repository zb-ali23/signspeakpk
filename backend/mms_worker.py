"""CPU-only MMS synthesis worker. Requests and replies stay on local pipes."""

import base64
import io
import json
import os
from pathlib import Path
import re
import sys
import unicodedata
import wave
from collections import OrderedDict

MODELS = {
    "en": ("facebook/mms-tts-eng", "c71de0fe7204c83f1c10820a7d696d0b450048ba", "Hello."),
    "ur": ("facebook/mms-tts-urd-script_arabic", "4c4f53d52e4f0b40cb8e7f36dcef66a2a73619c5", "سلام۔"),
}
BOUNDARY = re.compile(r"([.!?۔؟،,;؛]+)(?=\s|$)")


class UnsupportedText(Exception):
    pass


def speech_chunks(text):
    parts = BOUNDARY.split(" ".join(unicodedata.normalize("NFC", text).split()))
    chunks = []
    for index in range(0, len(parts), 2):
        words = parts[index].strip()
        if words:
            marks = parts[index + 1] if index + 1 < len(parts) else ""
            pause = 0.30 if "?" in marks or "؟" in marks else (
                0.26 if any(mark in marks for mark in ".!۔") else 0.14)
            chunks.append((words, pause))
    if not chunks or len(chunks) > 8:
        raise UnsupportedText
    words, _ = chunks[-1]
    chunks[-1] = (words, 0.0)
    return chunks


class Engine:
    def __init__(self, *, use_english_acceleration=True):
        import torch
        from transformers import AutoTokenizer, VitsModel

        # Explicit CPU load. No GPU wheels or frontend ML runtime are required.
        self.threads = max(1, min(8, int(os.getenv("SSP_MMS_THREADS", "4"))))
        torch.set_num_threads(self.threads)
        torch.set_num_interop_threads(1)
        self.torch = torch
        self.tokenizer_class = AutoTokenizer
        self.model_class = VitsModel
        self.resident = max(1, min(2, int(os.getenv("SSP_MMS_RESIDENT_MODELS", "2"))))
        english_graph = os.getenv("SSP_MMS_EN_DECODER_ONNX") if use_english_acceleration else None
        self.english_decoder = Path(english_graph) if english_graph else None
        self.models = OrderedDict()

    def load(self, language):
        if language in self.models:
            self.models.move_to_end(language)
            return self.models[language]
        if len(self.models) >= self.resident:
            self.models.popitem(last=False)
        model_id, revision, _ = MODELS[language]
        source = os.getenv(f"SSP_MMS_{language.upper()}_MODEL_DIR") or model_id
        options = {"revision": revision, "local_files_only": True}
        tokenizer = self.tokenizer_class.from_pretrained(source, trust_remote_code=False, **options)
        model = self.model_class.from_pretrained(source, use_safetensors=True, **options).eval()
        if language == "en" and self.english_decoder:
            from .mms_english_decoder import accelerate_english_decoder

            if self.english_decoder.is_file():
                model.decoder = accelerate_english_decoder(self.torch, model.decoder, self.english_decoder, self.threads)
        self.models[language] = (model, tokenizer, tokenizer.get_vocab())
        return self.models[language]

    def synthesize(self, text, language, rate):
        torch = self.torch
        chunks = speech_chunks(text)
        model, tokenizer, vocabulary = self.load(language)
        if any(char not in vocabulary for words, _ in chunks for char in words.lower()):
            raise UnsupportedText
        model.speaking_rate = rate
        sample_rate = model.config.sampling_rate
        total_samples = 0
        output = io.BytesIO()
        with wave.open(output, "wb") as stream, torch.inference_mode():
            stream.setparams((1, 2, sample_rate, 0, "NONE", "not compressed"))
            for words, pause in chunks:
                tokens = tokenizer(words, return_tensors="pt")
                if (tokens["input_ids"] == tokenizer.unk_token_id).any():
                    raise UnsupportedText
                torch.manual_seed(42)
                samples = model(**tokens).waveform[0]
                if not samples.numel() or not samples.isfinite().all():
                    raise RuntimeError("Invalid waveform.")
                total_samples += samples.numel()
                if total_samples > sample_rate * 60:
                    raise UnsupportedText
                peak = max(1.0, samples.abs().max().item())
                pcm = (samples * (0.95 * 32767 / peak)).to(torch.int16).numpy().astype("<i2", copy=False)
                stream.writeframesraw(pcm.tobytes())
                stream.writeframesraw(bytes(2 * round(sample_rate * pause)))
        return output.getvalue()


def main():
    engine = None
    for line in sys.stdin:
        try:
            request = json.loads(line)
            if engine is None:
                engine = Engine()
            text, language, rate = request["text"], request["language"], request["rate"]
            if text is None:
                engine.synthesize(MODELS[language][2], language, 1)
                response = {"status": "ok"}
            else:
                audio = engine.synthesize(text, language, rate)
                response = {"status": "ok", "audio": base64.b64encode(audio).decode("ascii")}
        except UnsupportedText:
            response = {"status": "unsupported"}
        except Exception:
            response = {"status": "unavailable"}
        print(json.dumps(response, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
