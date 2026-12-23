// QR codes for tags: drawing them (qrcode-generator, MIT) and reading them with the camera (jsQR, Apache-2.0).
const loading = {};
function lib(file, name) {
  if (window[name]) return Promise.resolve(window[name]);
  return (loading[name] ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = `/js/vendor/${file}`; s.onload = () => ok(window[name]); s.onerror = () => { delete loading[name]; no(new Error('Could not load the scanner. Check the internet and try again.')); };
    document.head.appendChild(s);
  }));
}

/** Fill every [data-qr] element inside root with its code. */
export async function drawCodes(root) {
  const els = [...root.querySelectorAll('[data-qr]')];
  if (!els.length) return;
  const make = await lib('qrcode.js', 'qrcode');
  for (const el of els) {
    const q = make(0, 'M'); q.addData(el.dataset.qr); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    el.innerHTML = `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="Tag code ${el.dataset.qr}" shape-rendering="crispEdges"><path fill="#fff" d="M-2 -2h${n + 4}v${n + 4}h-${n + 4}z"/><path fill="#111" d="${d}"/></svg>`;
  }
}

/** Read codes from the camera until stopped. onCode is called once for each new code. */
export async function startCamera(video, onCode) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera. Type the tag number instead.');
  const read = await lib('jsqr.js', 'jsQR');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); } catch (e) {
    throw new Error(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the browser, or type the tag number.' : 'No camera found. Type the tag number instead.');
  }
  let on = true, last = '', lastAt = 0;
  const stop = () => { on = false; stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
  video.srcObject = stream;
  await video.play();
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  const tick = () => {
    if (!on) return;
    if (!video.isConnected) { stop(); return; } // the person left this page
    if (video.videoWidth) {
      const k = Math.min(1, 640 / video.videoWidth);
      cv.width = video.videoWidth * k; cv.height = video.videoHeight * k;
      cx.drawImage(video, 0, 0, cv.width, cv.height);
      const hit = read(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
      const now = Date.now();
      if (hit?.data && (hit.data !== last || now - lastAt > 3000)) { last = hit.data; onCode(hit.data); }
      if (hit?.data) lastAt = now;
    }
    setTimeout(tick, 160);
  };
  tick();
  return stop;
}
