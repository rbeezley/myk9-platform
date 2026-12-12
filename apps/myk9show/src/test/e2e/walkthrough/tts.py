"""Speaks one line with the local Kokoro model (kokoro-onnx). Usage: tts.py "<text>" <out.wav>.
KOKORO_DIR holds kokoro-v1.0.onnx and voices-v1.0.bin (downloaded from the kokoro-onnx GitHub releases)."""
import os
import sys

import soundfile as sf
from kokoro_onnx import Kokoro

model_dir = os.environ["KOKORO_DIR"]
k = Kokoro(os.path.join(model_dir, "kokoro-v1.0.onnx"), os.path.join(model_dir, "voices-v1.0.bin"))
text, out = sys.argv[1], sys.argv[2]
samples, sr = k.create(text, voice="af_heart", speed=1.0, lang="en-us")
sf.write(out, samples, sr)
