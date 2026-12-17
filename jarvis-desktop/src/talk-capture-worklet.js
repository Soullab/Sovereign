// JARVIS Talk — microphone capture worklet.
//
// Runs on the audio thread and hands each block of mono samples to the page.
// It replaces ScriptProcessorNode, which crashed the whole renderer (SIGSEGV,
// black window) the moment it was wired to the microphone in Electron 28 on
// macOS — witnessed by the founder on 2026-12-01 and reproduced in isolation.
// It keeps nothing, writes nothing and sends nothing anywhere but its own page.
class JarvisTalkCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel && channel.length) this.port.postMessage(channel.slice(0));
    return true;
  }
}

registerProcessor('jarvis-talk-capture', JarvisTalkCapture);
