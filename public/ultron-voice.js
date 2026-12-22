/* global AudioWorkletProcessor, registerProcessor */
class UltronSpeech extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(16000 * 12);
    this.length = this.silence = this.speech = 0;
    this.port.onmessage = ({data}) => {
      if (data !== "finish") return;
      if (this.speech >= 2400) this.port.postMessage(this.buffer.slice(0,this.length));
      this.port.postMessage("finished");
      this.finished = true;
    };
  }
  process(inputs) {
    if (this.finished) return false;
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    let power = 0;
    for (const sample of samples) {
      this.buffer[this.length++] = Math.max(-32768, Math.min(32767, sample * 32768));
      power += sample * sample;
    }
    if (power / samples.length > 0.00016) {
      this.speech += samples.length;
      this.silence = 0;
    } else this.silence += samples.length;
    if (this.silence >= 11200 || this.length >= this.buffer.length) {
      if (this.speech >= 2400) {
        const clip = this.buffer.slice(0,this.length);
        this.port.postMessage(clip,[clip.buffer]);
      }
      this.buffer.copyWithin(0,this.length-3200,this.length);
      this.length = 3200;
      this.silence = this.speech = 0;
    }
    return true;
  }
}
registerProcessor("ultron-speech",UltronSpeech);
