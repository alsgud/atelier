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
    quant = os.environ.get("ATELIER_STT_QUANT") or None
    try:
        import numpy as np
        import onnx_asr
        import onnxruntime as rt

        opts = rt.SessionOptions()
        opts.intra_op_num_threads = max(1, min(8, (os.cpu_count() or 4) - 1))
        model = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", quantization=quant,
                                    sess_options=opts, providers=["CPUExecutionProvider"])
    except Exception as e:  # noqa: BLE001 - report any load failure to the dashboard
        out({"error": f"Parakeet could not load: {e}"})
        return
    out({"ready": True, "model": "parakeet-tdt-0.6b-v3" + (f"-{quant}" if quant else "")})
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        rid = req.get("id")
        try:
            pcm = np.frombuffer(base64.b64decode(req.get("pcm") or ""), dtype="<i2").astype(np.float32) / 32768.0
            text = model.recognize(pcm, sample_rate=16000) if pcm.size >= 1600 else ""
            out({"id": rid, "text": (text or "").strip()})
        except Exception as e:  # noqa: BLE001
            out({"id": rid, "error": str(e)})


if __name__ == "__main__":
    main()
