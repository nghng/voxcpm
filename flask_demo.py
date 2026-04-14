import os
import uuid
import whisper
import torch
import numpy as np
import soundfile as sf
import atexit
from flask import Flask, request, jsonify, render_template, send_from_directory
from flask_cors import CORS
from nanovllm_voxcpm import VoxCPM

app = Flask(__name__)
CORS(app)

# Configuration
UPLOAD_FOLDER = 'uploads'
OUTPUT_FOLDER = 'outputs'
MODEL_PATH = './pretrained_models/VoxCPM2'
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(OUTPUT_FOLDER, exist_ok=True)

# Global model variables
whisper_model = "large-v3-turbo"
voxcpm_server = None
SAMPLE_RATE = None

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/transcribe', methods=['POST'])
def transcribe():
    if whisper_model is None:
        return jsonify({"error": "Whisper model not loaded"}), 503
    
    if 'audio' not in request.files:
        return jsonify({"error": "No audio file provided"}), 400
    
    audio_file = request.files['audio']
    upload_type = request.form.get('type', 'ref')
    prefix = 'tgt' if upload_type == 'target' else 'ref'
    filename = f"{prefix}_{uuid.uuid4().hex}.wav"
    filepath = os.path.join(UPLOAD_FOLDER, filename)
    audio_file.save(filepath)
    
    try:
        # Transcribe with Whisper
        result = whisper_model.transcribe(filepath, language="ko")
        transcript = result['text'].strip()
        
        return jsonify({
            "transcript": transcript,
            "audio_path": filepath
        })
    except Exception as e:
        return jsonify({"error": f"Transcription failed: {str(e)}"}), 500

@app.route('/synthesize', methods=['POST'])
def synthesize():
    if voxcpm_server is None:
        return jsonify({"error": "VoxCPM server not loaded"}), 503

    data = request.get_json()
    if not data:
        return jsonify({"error": "No data provided"}), 400
    
    target_text = data.get('text')
    reference_wav_path = data.get('reference_wav_path')
    prompt_text = data.get('prompt_text')

    if not target_text or not reference_wav_path or not prompt_text:
        return jsonify({"error": "Missing parameters (text, reference_wav_path, or prompt_text)"}), 400

    output_filename = f"gen_{uuid.uuid4().hex}.wav"
    output_path = os.path.join(OUTPUT_FOLDER, output_filename)

    try:
        # Read reference audio as bytes for nanovllm-voxcpm
        with open(reference_wav_path, "rb") as f:
            wav_bytes = f.read()
            
        # Register prompt for cloning
        prompt_id = voxcpm_server.add_prompt(wav_bytes, "wav",prompt_text)
        
        # Generate with VoxCPM (generator-based)
        chunks = []
        print(f"Starting generation for text: {target_text[:50]}...")
        for chunk in voxcpm_server.generate(
            target_text=target_text,
            prompt_id=prompt_id,
        ):
            chunks.append(chunk)
            
        if not chunks:
            raise ValueError("No audio chunks generated.")
            
        wav = np.concatenate(chunks)
        sf.write(output_path, wav, SAMPLE_RATE)
        
        # Cleanup: Remove the prompt from the server's memory pool
        voxcpm_server.remove_prompt(prompt_id)
        
        return jsonify({
            "audio_url": f"/outputs/{output_filename}"
        })
    except Exception as e:
        print(f"Synthesis error: {e}")
        return jsonify({"error": f"Synthesis failed: {str(e)}"}), 500

@app.route('/outputs/<path:filename>')
def get_output(filename):
    return send_from_directory(OUTPUT_FOLDER, filename)

if __name__ == '__main__':
    # Initialize models only in the main entry point
    print("Loading Whisper model")
    whisper_model = whisper.load_model(whisper_model)

    print(f"Loading VoxCPM model from {MODEL_PATH}...")
    voxcpm_server = VoxCPM.from_pretrained(model=MODEL_PATH, devices=[0])
    SAMPLE_RATE = voxcpm_server.get_model_info()["output_sample_rate"]
    atexit.register(voxcpm_server.stop)
    print(f"Models loaded successfully. Output Sample Rate: {SAMPLE_RATE}")

    # Start Flask server
    app.run(host='0.0.0.0', port=5000, debug=False)
