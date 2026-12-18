# Local MMS speech output

SignSpeakPK uses Meta’s English and Arabic-script Urdu MMS checkpoints through Hugging Face Transformers for opt-in playback. The Urdu listening review rated three of five isolated samples Good and two Acceptable, with zero Poor. The user approved Urdu for prototype integration on 2026-12-17. English listening approval, integrated Urdu phrasing review, and final linguistic validation remain pending. The original [Urdu proof of concept](MMS_URDU_TTS_POC.md) contains its five samples and benchmark results.

## Set up the provider

Install the runtime in a dedicated Python 3.11 environment. Keep the runtime and the model cache outside the web root. Manually provision the model weights once before starting the backend. The example uses PowerShell from the project root.

```powershell
$mmsRoot = Join-Path $env:LOCALAPPDATA 'SignSpeakPK/mms'
py -3.11 -m venv (Join-Path $mmsRoot '.venv')
$mmsPython = Join-Path $mmsRoot '.venv/Scripts/python.exe'
& $mmsPython -m pip install --only-binary=:all: 'torch==2.6.0+cpu' --index-url https://download.pytorch.org/whl/cpu
& $mmsPython -m pip install --only-binary=:all: 'transformers==4.57.3' 'numpy==2.4.6'
& $mmsPython -m huggingface_hub.commands.huggingface_cli download facebook/mms-tts-eng --revision c71de0fe7204c83f1c10820a7d696d0b450048ba --include '*.json' 'model.safetensors' --local-dir (Join-Path $mmsRoot 'en')
& $mmsPython -m huggingface_hub.commands.huggingface_cli download facebook/mms-tts-urd-script_arabic --revision 4c4f53d52e4f0b40cb8e7f36dcef66a2a73619c5 --include '*.json' 'model.safetensors' --local-dir (Join-Path $mmsRoot 'ur')
```

In the backend’s `.env.local`, set the following fields with absolute paths from the setup above. The checked-in sample defaults to Azure for existing deployments. Set `SSP_TTS_PROVIDER=azure` and configure the existing region and key to switch to Azure. Restart the backend after changing the provider. Enable **Speech output** in Settings and use **Speak** on the Recognition page. Azure requires separate consent before receiving selected text.

```dotenv
SSP_TTS_PROVIDER=mms
SSP_MMS_THREADS=4
SSP_MMS_PREWARM=en,ur
SSP_MMS_RESIDENT_MODELS=2
SSP_MMS_PYTHON=<mms root>/.venv/Scripts/python.exe
SSP_MMS_EN_MODEL_DIR=<mms root>/en
SSP_MMS_UR_MODEL_DIR=<mms root>/ur
```

In development, `SSP_DEV_SIMULATION=true` enables the existing manual sign sequence input for testing with a synthetic label such as `HELLO`. The simulator is limited to development.

## English listening samples

See the [English performance report](MMS_ENGLISH_PERFORMANCE.md) for the decoder profile, CPU sweep and optional browser voice timings.

| WAV | Intended text |
| --- | --- |
| [01-greeting.wav](../artifacts/mms-english-review/01-greeting.wav) | Hello. How are you? |
| [02-negation.wav](../artifacts/mms-english-review/02-negation.wav) | I do not want water. |
| [03-question.wav](../artifacts/mms-english-review/03-question.wav) | Where is the water? |
| [04-tomorrow.wav](../artifacts/mms-english-review/04-tomorrow.wav) | I will go to school tomorrow. |
| [05-farewell.wav](../artifacts/mms-english-review/05-farewell.wav) | Nice to meet you. Goodbye. |

All five files completed Chrome playback and passed format, non-silence and clipping checks. The intended wording exercises greetings, a question, negation and tense. English pronunciation, emphasis and clarity await a human listener.

The built application passed real English and Urdu WAV playback in Chrome’s Pixel 7 emulation. Play, replay and stop worked. Keyboard focus stayed on **Speak**, and the accessibility tree exposed the named audio player and status region. An injected busy response kept the transcript visible and announced the error. The authenticated API tests exercised consent separation, per-session replay, a failed provider retry, and a fresh cache after reauthentication.

On the i7-1185G7 Windows laptop with four inference threads and both checkpoints loaded over the session, the child process peaked at about 864 MiB. Under concurrent development work, the first English render took 45.13 s with a cold process and cached weights. Four subsequent unique English renders took 5.05–7.51 s. Cache hits took under 0.1 ms inside the service, excluding HTTP and browser playback. The Urdu model’s first render in that already-running worker took 6.52 s. These spot measurements are in [measurements.json](../artifacts/mms-english-review/measurements.json).

## Runtime and privacy

- One persistent child process per backend instance loads checkpoints on demand. Optional prewarming uses fixed public phrases in the background. One inference runs at a time with four PyTorch computation threads and one inter-op thread. Each backend process has its own model memory and cache. On a constrained host, retaining one checkpoint trades language-switch latency for lower resident model weight, and prewarming one language limits startup work. After a crash or inference timeout the next request starts a fresh child. The request gets a localized unavailable or busy message and its transcript remains visible.
- Warming and synthesis read local safetensors. The MMS process runs offline and receives only speech inputs and model settings over pipes. The browser receives mono PCM16 WAV over the existing authenticated route and plays it with native controls.
- Audio is cached only in backend process memory for up to 120 seconds, with expiration checked every five seconds. Entries are private to the authenticated sign-in and keyed by language, speech rate, and a text digest. Limits are 32 entries and 8 MiB. Concurrent duplicates share an inference. The API validates workflow ownership and revision and sends `Cache-Control: no-store`. The browser revokes the playback URL on replacement or when leaving the screen. Azure audio bypasses the MMS cache.
- Urdu gender variants are paraphrased for speech only when the text matches the controlled grounded sentence. The paraphrase carries the same person, time, destination and negation through grammatical agreement with a noun. Some phrasing is formal and still needs human review. The result shown and copied remains the original. Sentence and clause boundaries get short silences. The model vocabulary lacks question and full stop tokens, so these pauses do not guarantee question intonation. Unsupported characters and text over 240 characters receive a localized error, and the text stays available.

## License

Meta’s checkpoints are licensed under CC BY-NC 4.0. Use the checkpoints only for noncommercial purposes under this license. Attribute Meta, link the license when sharing the checkpoints, and indicate changes if applicable. Keep Azure selectable for deployments whose licensing needs differ. [English checkpoint](https://huggingface.co/facebook/mms-tts-eng) · [Urdu checkpoint](https://huggingface.co/facebook/mms-tts-urd-script_arabic) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
