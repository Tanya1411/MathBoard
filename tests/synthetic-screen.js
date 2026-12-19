// Run in isolated Playwright contexts before loading the LiveKit SDK.
// No access to a native display, system audio, user files, or real cameras.
(() => {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  const sample = document.createElement('canvas');
  sample.width = 8;
  sample.height = 4;
  const probe = sample.getContext('2d', {willReadFrequently: true});
  let timer, screen, captureCount = 0, phase = 0;
  function paint() {
    const colors = ['#ed2424', '#2355ee'];
    ctx.fillStyle = colors[phase];
    ctx.fillRect(0, 0, 320, 360);
    ctx.fillStyle = colors[1-phase];
    ctx.fillRect(320, 0, 320, 360);
    phase = 1-phase;
  }
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
    value: async opts => {
      if (opts?.audio || captureCount !== 0) throw Error('Unexpected screen capture request');
      captureCount++;
      screen = canvas.captureStream(8);
      paint();
      timer = setInterval(paint, 360);
      return screen;
    }
  });
  window.mbScreenCheck = {
    calls: () => captureCount,
    stopped: () => screen?.getVideoTracks()[0]?.readyState === 'ended',
    clear: () => {
      clearInterval(timer);
      screen?.getTracks().forEach(track => track.stop());
    },
    // Accept only the two deliberately generated, opposite colour patterns.
    // Sampling the displayed screen distinguishes it from either camera.
    frame: () => {
      const video = document.querySelector('#mb-livekit-panel [data-screen] video');
      if (!video || video.readyState < 2 || !video.videoWidth || video.paused) return 0;
      probe.drawImage(video, 0, 0, 8, 4);
      const left = probe.getImageData(1, 2, 1, 1).data;
      const right = probe.getImageData(6, 2, 1, 1).data;
      const a = left[0] - left[2], b = right[0] - right[2];
      return a > 90 && b < -90 ? 1 : a < -90 && b > 90 ? -1 : 0;
    }
  };
})();
