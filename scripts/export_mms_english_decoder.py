"""Export the local English MMS vocoder as a dynamic FP32 ONNX graph."""

import argparse
from pathlib import Path

from backend.mms_worker import Engine


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    path = parser.parse_args().output
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".onnx.part")
    engine = Engine(use_english_acceleration=False)
    torch = engine.torch
    model, _, _ = engine.load("en")
    try:
        with torch.inference_mode():
            torch.onnx.export(
                model.decoder, (torch.zeros(1, model.config.flow_size, 96),), temporary,
                input_names=["spectrogram"], output_names=["waveform"],
                dynamic_axes={"spectrogram": {2: "frames"}, "waveform": {2: "samples"}},
                opset_version=17, dynamo=False, external_data=False,
            )
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
