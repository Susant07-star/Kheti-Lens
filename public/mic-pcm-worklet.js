/* global AudioWorkletProcessor, registerProcessor, sampleRate */

class KhetiLensMicPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._chunkSamples = 1600; // 100 ms at 16 kHz
    this._outBuffer = new Int16Array(this._chunkSamples);
    this._outOffset = 0;
    this._resampleCursor = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }
    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    const ratio = sampleRate / this._targetRate;
    let cursor = this._resampleCursor;

    while (cursor < channel.length) {
      const idx = Math.floor(cursor);
      const frac = cursor - idx;
      const s0 = channel[idx] || 0;
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));

      this._outBuffer[this._outOffset++] =
        clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this._outOffset >= this._chunkSamples) {
        const copy = new Int16Array(this._outBuffer);
        this.port.postMessage(copy.buffer, [copy.buffer]);
        this._outOffset = 0;
      }

      cursor += ratio;
    }

    this._resampleCursor = cursor - channel.length;
    return true;
  }
}

registerProcessor("kheti-lens-mic-pcm", KhetiLensMicPcmProcessor);
