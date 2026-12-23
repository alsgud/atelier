"""Parakeet for the dashboard's mic buttons: local speech to text, nothing leaves the PC.

lib/stt.mjs starts this once and keeps it while the owner dictates. One request per line on stdin:
  {"id": 1, "pcm": "<base64 of 16 kHz mono little-endian int16>"}
One answer per line on stdout:
  {"id": 1, "text": "..."}            or  {"id": 1, "error": "..."}
The first line out is {"ready": true, "model": "..."} once the model has loaded (or {"error": ...}).

It runs with a Python that has onnx_asr (the voice-assistant venv by default) and the weights already
in the Hugging Face cache; it never downloads them.
"""

import base64
import json
import os
import sys

os.environ.setdefault("HF_HUB_OFFLINE", "1")


def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def main():
    # "" (the default): the int8 model if it is in the cache, else full size. "none": full size.
    # int8 loads in a few seconds instead of one to two minutes on a busy PC. It is somewhat quicker on short
    # clips and no faster on long pieces. On 73 LibriSpeech clips (with the quiet added below) it took 348 ms a
    # clip against 484 ms and got 3.9% of words wrong against 3.8% (23 Dec 2026).
    want = os.environ.get("ATELIER_STT_QUANT") or ""
    choices = ["int8", None] if not want else [None if want in ("none", "fp32") else want]
    try:
        import numpy as np
        import onnx_asr
        import onnxruntime as rt

        opts = rt.SessionOptions()
        opts.intra_op_num_threads = max(1, min(8, (os.cpu_count() or 4) - 1))
        for i, quant in enumerate(choices):
            try:
                model = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", quantization=quant,
                                            sess_options=opts, providers=["CPUExecutionProvider"])
                break
            except Exception:
                if i == len(choices) - 1:
                    raise
        # The first run is slow (memory is paged in): spend it now, not on the owner's first words.
        model.recognize(np.zeros(16000, dtype=np.float32), sample_rate=16000)
    except Exception as e:  # noqa: BLE001 - report any load failure to the dashboard
        # The box shows "error" to the owner, so it is plain words; "detail" goes to the dashboard's console.
        out({"error": "Speech couldn’t load on your PC. To see why, run “atelier stt setup” there.", "detail": str(e)})
        return
    out({"ready": True, "model": "parakeet-tdt-0.6b-v3" + (f"-{quant}" if quant else "")})

    # Quiet put around a piece, in samples (before, after). int8 sometimes hears nothing at all in clear speech,
    # so words went missing and the live text stalled for 3-4 s. A second in front fixes most of it; the rest
    # come back with half a second on both sides. Over 367 pieces: 57+2 empty as is, 15 with the first alone,
    # 1 with both, and no more words wrong (23 Dec 2026). The second try only runs when the first is empty.
    quiet = [(16000, 0), (8000, 8000)]

    def hear(pcm):
        for before, after in quiet:
            padded = np.concatenate([np.zeros(before, dtype=np.float32), pcm, np.zeros(after, dtype=np.float32)])
            text = (model.recognize(padded, sample_rate=16000) or "").strip()
            if text:
                return text
        return ""

    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        rid = req.get("id")
        try:
            pcm = np.frombuffer(base64.b64decode(req.get("pcm") or ""), dtype="<i2").astype(np.float32) / 32768.0
            out({"id": rid, "text": hear(pcm) if pcm.size >= 1600 else ""})
        except Exception as e:  # noqa: BLE001
            out({"id": rid, "error": "Speech couldn’t read that. Press the mic and say it again.", "detail": str(e)})


if __name__ == "__main__":
    main()
