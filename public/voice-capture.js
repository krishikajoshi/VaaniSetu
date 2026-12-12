/* global AudioWorkletProcessor, registerProcessor */

class VaaniCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frames = new Float32Array(2048);
    this.size = 0;
    this.active = true;
    this.port.onmessage = () => {
      this.active = false;
      this.flush();
      this.port.postMessage({ finished: true });
    };
  }

  flush() {
    if (!this.size) return;
    const frames = this.frames.slice(0, this.size);
    this.port.postMessage({ frames }, [frames.buffer]);
    this.size = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel || !this.active) return this.active;
    for (const sample of channel) {
      this.frames[this.size++] = sample;
      if (this.size === this.frames.length) this.flush();
    }
    return true;
  }
}

registerProcessor("vaani-capture", VaaniCapture);
