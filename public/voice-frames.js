/* global AudioWorkletProcessor, registerProcessor, sampleRate */

// Capture mono PCM in 40 ms frames. No output is connected to the speakers.
class VoiceFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(Math.round(sampleRate * 0.04));
    this.offset = 0;
    this.generation = 0;
    this.port.onmessage = ({ data }) => {
      this.generation = data;
      this.offset = 0;
    };
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const value of input) {
      this.frame[this.offset++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
      if (this.offset === this.frame.length) {
        const frame = this.frame;
        this.frame = new Int16Array(frame.length);
        this.offset = 0;
        this.port.postMessage({ frame, generation: this.generation }, [frame.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('voice-frames', VoiceFrames);
