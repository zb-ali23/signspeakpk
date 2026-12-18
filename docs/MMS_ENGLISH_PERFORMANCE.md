# English MMS latency

The HiFi-GAN vocoder is the main bottleneck. In a four-thread PyTorch trace, the decoder accounted for 83–95% of synthesis wall time across five test phrases. oneDNN convolutions accounted for 64% of self CPU time in the trace of “I will go to school tomorrow.” Work outside the text encoder, duration predictor, flow and decoder accounted for about 4–14 ms per request in the instrumented worker.

## CPU sweep

Measured with the local stack running on the Windows i7-1185G7, with four physical cores and eight logical processors. Figures are medians of two warm renders per phrase without the audio cache. Each configuration had its own process. CPU load varied across runs, so the sweep identifies candidates rather than establishing a guaranteed latency.

| PyTorch configuration | Hello | Negation | Question | Tomorrow | Two-clause greeting |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 thread | 0.92 s | 4.92 s | 3.37 s | 5.68 s | 4.23 s |
| 2 threads | 0.58 s | 2.58 s | 2.46 s | 7.02 s | 3.04 s |
| 4 threads | 0.54 s | 2.12 s | 1.58 s | 2.49 s | 2.57 s |
| 8 threads | 0.51 s | 2.02 s | 1.41 s | 2.96 s | 1.63 s |
| 4 threads, oneDNN disabled | 1.00 s | 1.90 s | 1.45 s | 2.40 s | 2.27 s |
| 4 threads, folded weight normalization | 0.57 s | 2.08 s | 1.79 s | 2.82 s | 2.12 s |
| 4 threads, channels-last decoder | 0.46 s | 2.44 s | 3.75 s | 6.68 s | 4.36 s |

The production-path FP32 OpenVINO comparison alternated backends twice per sentence. PyTorch and OpenVINO produced identical sample counts with at most one PCM16 count of difference and 91.9–95.3 dB signal-to-error ratio. In this shared-machine run, the short negation improved 4.13 to 1.47 s, the question 2.91 to 1.25 s, and tomorrow sentence 4.36 to 2.00 s. Hello improved 0.80 to 0.55 s. The greeting improved 3.58 to 2.11 s. The farewell improved 2.30 to 1.98 s. Peak worker memory measured separately was about 1.01 GiB for PyTorch and 1.15 GiB for OpenVINO. OpenVINO reduced decoder time but increased memory by roughly 139 MiB. Five Urdu phrase WAVs were byte-identical across the intervening English model call.

The paired measurements include competing local CPU load and are not a guarantee that every short request finishes under two seconds. Set the optional graph path after exporting it. Azure, PyTorch English decoding, and the browser voice remain available if acceleration is absent or fails.

Eight threads improved some phrases and slowed others. Folding weight normalization produced byte-identical WAVs in this sweep with little speed benefit. Disabling oneDNN and changing the tensor layout gave inconsistent gains. An FP32 ONNX Runtime decoder improved the negation from 4.47 to 1.98 s in an alternating trial, but the two-clause farewell increased from 4.86 to 6.51 s. OpenVINO CPU was the more consistent candidate.

## Optional device voice

Once the browser voice list populated, Chrome and Edge exposed the locally installed Microsoft David English voice. On a desktop browser test of four phrases, all eight utterances reported completion.

| Browser | First start event | Subsequent start events |
| --- | ---: | ---: |
| Chrome 159 | 1.17 s | 0.07–0.23 s |
| Edge 159 | 1.55 s | 0.52–0.92 s |

These are time-to-start events and are distinct from server time to finish rendering a WAV. The **Speak with device voice** action appears for English when the browser exposes a local English voice and speech output is enabled. It uses the selected displayed text directly, without requesting server audio. Voice availability, accent and prosody depend on the device. The standard **Speak** action uses the configured server provider. [MDN local speech voice property](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService)
