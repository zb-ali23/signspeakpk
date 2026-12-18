"""Optional FP32 CPU execution for the pinned English MMS vocoder."""

import logging
from math import prod

logger = logging.getLogger(__name__)


def accelerate_english_decoder(torch, original, path, threads):
    try:
        import openvino

        compiled = openvino.Core().compile_model(path, "CPU", {
            "INFERENCE_PRECISION_HINT": "f32",
            "INFERENCE_NUM_THREADS": threads,
        })
        output = compiled.output("waveform")
    except (ImportError, OSError, RuntimeError, ValueError):
        logger.warning("English MMS acceleration unavailable. Using the PyTorch decoder.")
        return original

    class EnglishDecoder(torch.nn.Module):
        def __init__(self, original_decoder, compiled_model, output_port):
            super().__init__()
            self.original = original_decoder
            self.compiled = compiled_model
            self.output = output_port
            self.samples_per_frame = prod(original_decoder.config.upsample_rates)

        def forward(self, spectrogram, global_conditioning=None):
            if self.compiled is not None and global_conditioning is None:
                try:
                    result = self.compiled([spectrogram.contiguous().numpy()])[self.output]
                    waveform = torch.from_numpy(result)
                    expected = (spectrogram.shape[0], 1, spectrogram.shape[-1] * self.samples_per_frame)
                    if waveform.shape != expected or not waveform.isfinite().all():
                        raise ValueError("Invalid decoder output.")
                    return waveform
                except (RuntimeError, ValueError, TypeError, KeyError):
                    logger.warning("English MMS acceleration failed. Using the PyTorch decoder.")
                    self.compiled = None
                    self.output = None
            return self.original(spectrogram, global_conditioning=global_conditioning)

    return EnglishDecoder(original, compiled, output).eval()
