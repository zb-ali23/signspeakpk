# Urdu MMS text-to-speech proof of concept

The isolated Windows evaluation used Meta’s `facebook/mms-tts-urd-script_arabic` model and Hugging Face Transformers while SignSpeakPK ran independently. The user rated three samples Good and two Acceptable, with zero Poor, and approved prototype integration on 2026-12-17. Final linguistic validation remains pending. See the [integration notes](MMS_TTS.md) for the current provider.

## Benchmark method

The test machine has an Intel Core i7-1185G7 with 4 physical cores and 8 logical processors. The benchmark compares 1, 2, and 4 PyTorch computation threads with one inter-op thread. It starts a separate process for each measurement run and monitors the running Vite and FastAPI health endpoint throughout.

Cold start measures fresh worker imports, model and tokenizer loading from local disk, and the first synthesis. Windows may already have cached the model files. Warm latency includes tokenization and waveform inference. The benchmark synthesizes all five phrases at each thread setting, then retests the fastest setting on 25 inferences. Peak RAM is the synthesis worker’s peak working set. Model download size includes only the safetensors file and four JSON assets at revision `4c4f53d52e4f0b40cb8e7f36dcef66a2a73619c5`.

## Results

The initial model download transferred **145,245,540 bytes** (145.25 MB) in **141.39 s**. Runtime package downloads are separate. The safetensors file matched the pinned SHA-256. All **321** checks of SignSpeakPK’s proxied health endpoint returned HTTP 200 during the benchmark.

| CPU threads | Cold start | Warm median | Warm p95 | Peak RAM |
| --- | ---: | ---: | ---: | ---: |
| 1, first worker | 50.81 s | 2.57 s | 8.49 s | 1,298.69 MiB |
| 2 | 16.16 s | 1.80 s | 4.94 s | 930.97 MiB |
| 4 | 14.18 s | 1.41 s | 3.50 s | 725.32 MiB |
| 4, 25-inference retest | 14.89 s | 1.36 s | 3.65 s | 724.79 MiB |

The first worker took 37.01 s to import dependencies, compared with 11.15 s in the final worker. Cold starts include that run-order effect. The final worker took 0.33 s to load the cached model and tokenizer and 3.41 s for the first synthesis.

[Download measurements](../artifacts/mms-urdu-poc/download.json) · [Raw benchmark](../artifacts/mms-urdu-poc/benchmark.json) · [Playback results](../artifacts/mms-urdu-poc/playback.json) · [Benchmark script](../artifacts/mms-urdu-poc/benchmark.py)

## Listening samples

Chrome played each WAV through its `ended` event without a media error. The five files are non-silent, unclipped mono 16 kHz PCM16. All letters in the sample text are represented in the tokenizer vocabulary, and tokenization emitted zero unknown tokens. These checks establish playback and text coverage. Review the audio for pronunciation and natural phrasing before approving the voice.

| WAV | Intended Urdu | Duration | Warm median |
| --- | --- | ---: | ---: |
| [01-greeting.wav](../artifacts/mms-urdu-poc/01-greeting.wav) | سلام۔ آپ کا کیا حال ہے؟ | 2.46 s | 1.30 s |
| [02-negation.wav](../artifacts/mms-urdu-poc/02-negation.wav) | مجھے پانی نہیں چاہیے۔ | 1.84 s | 1.16 s |
| [03-question.wav](../artifacts/mms-urdu-poc/03-question.wav) | پانی کہاں ہے؟ | 1.30 s | 0.81 s |
| [04-today.wav](../artifacts/mms-urdu-poc/04-today.wav) | آج اسکول جانے کا پروگرام ہے۔ | 3.09 s | 1.71 s |
| [05-farewell.wav](../artifacts/mms-urdu-poc/05-farewell.wav) | آپ سے مل کر خوشی ہوئی۔ خدا حافظ۔ | 2.85 s | 1.47 s |

## Licensing and limitations

- Meta distributes both requested checkpoints under CC BY-NC 4.0. The license requires attribution when sharing and limits use to noncommercial purposes. Review deployment licensing before commercial use. [Meta Urdu model card](https://huggingface.co/facebook/mms-tts-urd-script_arabic) · [Meta English model card](https://huggingface.co/facebook/mms-tts-eng) · [License terms](https://creativecommons.org/licenses/by-nc/4.0/)
- The pinned Urdu checkpoint takes Arabic-script Urdu directly. The samples contain complete utterances with gender-neutral wording where relevant. Tokenizer normalization drops Urdu question marks and full stops because they are absent from the vocabulary. Listen for natural pauses and question intonation, along with accent, consonants, final syllables, and intelligibility. Names, numerals, code switching, longer text and alternate voices are outside this evaluation.
- VITS synthesis is stochastic. The benchmark fixes the seed at 42 so that the samples are comparable across the CPU thread sweep. The configured checkpoint determines the voice and sampling rate. [Hugging Face VITS documentation](https://huggingface.co/docs/transformers/model_doc/vits)

## Reproduce on Windows

From the repository root, use Python 3.11 and a separate environment. The setup downloads public model and package files. Synthesis uses cached local files and runs on CPU.

```powershell
$pocRoot = Join-Path $env:TEMP 'ssp-mms-urdu-poc'
py -3.11 -m venv (Join-Path $pocRoot '.venv')
$pocPython = Join-Path $pocRoot '.venv/Scripts/python.exe'
& $pocPython -m pip install --only-binary=:all: 'torch==2.6.0+cpu' --index-url https://download.pytorch.org/whl/cpu
& $pocPython -m pip install --only-binary=:all: 'transformers==4.57.3' 'numpy==2.4.6' 'psutil==7.2.2'
$env:PYTHONUTF8 = '1'
& $pocPython artifacts/mms-urdu-poc/benchmark.py download
& $pocPython artifacts/mms-urdu-poc/benchmark.py benchmark
```

Keep the existing development stack available at `http://localhost:5173` during benchmarking. The script pins the model revision, reuses the model files in `%TEMP%\ssp-mms-urdu-poc\model`, and writes WAVs and reports alongside the standalone script. Running the benchmark again replaces those generated files.
