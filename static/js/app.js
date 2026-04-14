document.addEventListener('DOMContentLoaded', () => {
    const audioInput = document.getElementById('audioInput');
    const recordBtn = document.getElementById('recordBtn');
    const dropZone = document.getElementById('dropZone');
    const audioPreviewContainer = document.getElementById('audioPreviewContainer');
    const audioPreview = document.getElementById('audioPreview');
    const targetTextArea = document.getElementById('targetText');
    const generateBtn = document.getElementById('generateBtn');
    const resultSection = document.getElementById('resultSection');
    const resultAudio = document.getElementById('resultAudio');
    const downloadBtn = document.getElementById('downloadBtn');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const loadingText = document.getElementById('loadingText');
    const autoPlayToggle = document.getElementById('autoPlay');

    // Target Audio elements
    const targetAudioInput = document.getElementById('targetAudioInput');
    const targetDropZone = document.getElementById('targetDropZone');

    let currentAudioBlob = null;
    let referenceWavPath = null;
    let referenceTranscript = null;
    let mediaRecorder = null;
    let audioChunks = [];
    let isPTT = false; // Push-to-Talk status

    // --- Utility Functions ---

    const showLoading = (text) => {
        loadingText.textContent = text || 'Processing...';
        loadingOverlay.classList.remove('hidden');
    };

    const hideLoading = () => {
        loadingOverlay.classList.add('hidden');
    };

    const updateGenerateButton = () => {
        const hasReference = referenceWavPath && referenceTranscript;
        const hasTargetText = targetTextArea.value.trim().length > 0;
        generateBtn.disabled = !(hasReference && hasTargetText);
    };

    // --- File Handling ---

    dropZone.addEventListener('click', () => audioInput.click());

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--primary)';
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.style.borderColor = 'var(--glass-border)';
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--glass-border)';
        const files = e.dataTransfer.files;
        if (files.length > 0) handleAudioFile(files[0]);
    });

    audioInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) handleAudioFile(e.target.files[0]);
    });

    targetDropZone.addEventListener('click', () => targetAudioInput.click());

    targetDropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        targetDropZone.style.borderColor = 'var(--primary)';
    });

    targetDropZone.addEventListener('dragleave', () => {
        targetDropZone.style.borderColor = 'var(--glass-border)';
    });

    targetDropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        targetDropZone.style.borderColor = 'var(--glass-border)';
        const files = e.dataTransfer.files;
        if (files.length > 0) handleTargetAudioFile(files[0]);
    });

    targetAudioInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) handleTargetAudioFile(e.target.files[0]);
    });

    const handleAudioFile = async (file, isTarget = false) => {
        if (isTarget) {
            return handleTargetAudioFile(file);
        }
        currentAudioBlob = file;
        const url = URL.createObjectURL(file);
        audioPreview.src = url;
        audioPreviewContainer.classList.remove('hidden');
        resultSection.classList.add('hidden');
        
        // Reset state
        referenceWavPath = null;
        referenceTranscript = null;
        updateGenerateButton();

        // Automatically trigger transcription
        await autoTranscribeReference();
    };

    const handleTargetAudioFile = async (file) => {
        const formData = new FormData();
        formData.append('audio', file);
        formData.append('type', 'target');

        showLoading('Transcribing Target Audio...');

        try {
            const response = await fetch('/transcribe', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();
            if (data.error) throw new Error(data.error);

            targetTextArea.value = data.transcript;
            updateGenerateButton();

            // If auto-play is enabled and we have a reference, start synthesis immediately
            if (autoPlayToggle.checked && referenceWavPath && referenceTranscript) {
                generateClonedAudio();
            }
        } catch (err) {
            alert('Target transcription failed: ' + err.message);
        } finally {
            hideLoading();
        }
    };

    const autoTranscribeReference = async () => {
        if (!currentAudioBlob) return;

        const formData = new FormData();
        formData.append('audio', currentAudioBlob);
        formData.append('type', 'ref');

        showLoading('Analyzing Reference Voice...');

        try {
            const response = await fetch('/transcribe', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();
            if (data.error) throw new Error(data.error);

            referenceWavPath = data.audio_path;
            referenceTranscript = data.transcript;
            
            console.log('Reference processed:', referenceTranscript);
            updateGenerateButton();
        } catch (err) {
            alert('Reference analysis failed: ' + err.message);
        } finally {
            hideLoading();
        }
    };

    // --- Recording ---

    const startRecording = async (isTargetMode = false) => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioChunks = [];
            mediaRecorder = new MediaRecorder(stream);
            
            mediaRecorder.ondataavailable = (e) => audioChunks.push(e.data);
            
            mediaRecorder.onstop = () => {
                const blob = new Blob(audioChunks, { type: 'audio/wav' });
                handleAudioFile(blob, isTargetMode);
            };

            mediaRecorder.start();
            if (isTargetMode) {
                showLoading('Recording Target Audio (Push-to-Talk Mode)...');
            } else {
                recordBtn.textContent = 'Stop Recording';
                recordBtn.classList.add('pulse-effect');
            }
        } catch (err) {
            alert('Microphone access denied or error occurred.');
            console.error(err);
        }
    };

    recordBtn.addEventListener('click', () => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
            recordBtn.textContent = 'Record Voice';
            recordBtn.classList.remove('pulse-effect');
        } else {
            startRecording(false);
        }
    });

    // --- Synthesis ---

    const generateClonedAudio = async () => {
        if (!referenceWavPath || !referenceTranscript) {
            alert('Reference voice not fully processed yet.');
            return;
        }

        const payload = {
            text: targetTextArea.value.trim(),
            reference_wav_path: referenceWavPath,
            prompt_text: referenceTranscript
        };

        showLoading('Cloning Voice & Synthesizing...');

        try {
            const response = await fetch('/synthesize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await response.json();
            if (data.error) throw new Error(data.error);

            resultAudio.src = data.audio_url;
            downloadBtn.href = data.audio_url;
            resultSection.classList.remove('hidden');
            resultSection.scrollIntoView({ behavior: 'smooth' });

            // Auto Play logic
            if (autoPlayToggle.checked) {
                resultAudio.play();
            }
        } catch (err) {
            alert('Synthesis failed: ' + err.message);
        } finally {
            hideLoading();
        }
    };

    generateBtn.addEventListener('click', generateClonedAudio);

    // --- Push-to-Talk (PTT) Keyboard Listeners ---

    window.addEventListener('keydown', (e) => {
        // Avoid triggering when user is actually typing
        if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;

        if (e.key.toLowerCase() === 's' && !isPTT) {
            isPTT = true;
            startRecording(true);
        }
    });

    window.addEventListener('keyup', (e) => {
        if (e.key.toLowerCase() === 's' && isPTT) {
            isPTT = false;
            if (mediaRecorder && mediaRecorder.state === 'recording') {
                mediaRecorder.stop();
            }
        }
    });

    // Listen for input changes
    targetTextArea.addEventListener('input', updateGenerateButton);
});
