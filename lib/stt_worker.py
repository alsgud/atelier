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
    # int8 loads in a few seconds instead of one to two minutes on a busy PC and runs about twice as fast; on
    # 73 LibriSpeech clips it got 4.7% of words wrong against 3.8% (23 Dec 2026).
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
        out({"error": f"Parakeet could not load: {e}"})
        return
    out({"ready": True, "model": "parakeet-tdt-0.6b-v3" + (f"-{quant}" if quant else "")})
    LEAD = np.zeros(16000, dtype=np.float32)
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        rid = req.get("id")
        try:
            pcm = np.frombuffer(base64.b64decode(req.get("pcm") or ""), dtype="<i2").astype(np.float32) / 32768.0
            # A second of quiet in front of each piece. Without it int8 heard nothing at all in 2 of 73 short
            # sentences and in 57 of 180 first guesses, so words went missing and the box sat empty; with it,
            # none and 3 (23 Dec 2026). It costs well under a tenth of a second.
            text = model.recognize(np.concatenate([LEAD, pcm]), sample_rate=16000) if pcm.size >= 1600 else ""
            out({"id": rid, "text": (text or "").strip()})
        except Exception as e:  # noqa: BLE001
            out({"id": rid, "error": str(e)})


if __name__ == "__main__":
    main()
