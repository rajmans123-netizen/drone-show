// Drone Show: the page. Pick a photo (+ a name) -> the face reader (portrait.js) -> the show (show.js), full screen.
// While the show plays the controls hide (tap or move the mouse to bring them back). Save video records the show from the start
// (MediaRecorder on the canvas: MP4 where the browser can, else WebM). Keys: space = replay, F = full screen, H = hide the controls.
import { Show, T } from './show.js';
import { portrait, namePoints, heartPoints, loadModels } from './portrait.js';
const $ = id => document.getElementById(id);
const show = new Show($('sky'));
const S = { photo: null, last: null };
window.DS = { show, S, T };   // for testing

// before a show: the drones wait on the ground, lit (a heart's worth)
const idle = heartPoints(700); show.load({ portrait: idle.points, name: [], spacing: idle.spacing }); show.t = 1.2; show.draw(1.2);

async function canvasFrom(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close(); return c;
}
const say = (msg, bad) => { $('status').textContent = msg || ''; $('status').classList.toggle('bad', !!bad); };

$('file').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  try { S.photo = await canvasFrom(f); $('thumb').src = S.photo.toDataURL('image/jpeg', 0.7); $('photoRow').hidden = false; say(''); loadModels().catch(() => {}); }
  catch { say("Couldn't open that photo. Try a JPG or PNG.", true); }
  e.target.value = '';
});
$('clear').onclick = () => { S.photo = null; $('photoRow').hidden = true; };

async function build(useHeart) {
  const name = $('name').value;
  if (useHeart || !S.photo) { const h = heartPoints(1500); return { portrait: h.points, name: namePoints(name, h.spacing), spacing: h.spacing }; }
  say('Getting the drones ready…'); await loadModels();
  say('Reading the face…'); await new Promise(r => setTimeout(r, 30));
  const p = await portrait(S.photo, 2600); S.debug = p.debug;
  return { portrait: p.points, name: namePoints(name, p.spacing), spacing: p.spacing };
}
async function start(useHeart) {
  if (!useHeart && !S.photo) { say('Pick a photo first, or tap "A heart instead".', true); return; }
  $('go').disabled = true;
  try { S.last = await build(useHeart); }
  catch (err) {
    $('go').disabled = false;
    if (err && err.message === 'noface') say("Couldn't find a face in that photo. Try a clear, front-facing one.", true);
    else { console.error(err); say("Couldn't load the face reader. Check your internet and try again (it's only needed once).", true); }
    return;
  }
  $('go').disabled = false; say('');
  run();
}
function run() {
  show.load(S.last); $('start').hidden = true; $('controls').hidden = false; document.body.classList.add('showing');
  show.play(0); peek(1500);
}
$('go').onclick = () => start(false);
$('heart').onclick = () => start(true);
$('replay').onclick = () => { show.play(0); peek(1200); };
$('again').onclick = () => { show.pause(); $('controls').hidden = true; $('start').hidden = false; document.body.classList.remove('showing'); show.load({ portrait: idle.points, name: [], spacing: idle.spacing }); show.t = 1.2; };
$('fs').onclick = toggleFull;
function toggleFull() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); }

// the controls hide while the show plays; a tap or a mouse move brings them back
let hideT = 0;
function peek(ms = 2500) {
  $('controls').classList.remove('hide'); document.body.classList.add('pointer'); clearTimeout(hideT);
  hideT = setTimeout(() => { if (!rec) { $('controls').classList.add('hide'); document.body.classList.remove('pointer'); } }, ms);
}
for (const ev of ['pointermove', 'pointerdown']) addEventListener(ev, () => { if (!$('start').hidden) return; peek(); });
show.onend = () => peek(4000);
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') start(false); return; }
  if (e.key === ' ' && $('start').hidden) { e.preventDefault(); show.play(0); }
  else if (e.key === 'f' || e.key === 'F') toggleFull();
  else if (e.key === 'h' || e.key === 'H') { clearTimeout(hideT); $('controls').classList.add('hide'); document.body.classList.remove('pointer'); }
});

// save the show as a video (records from the start to the end of the show)
let rec = null;
$('save').onclick = () => {
  if (rec || !window.MediaRecorder || !show.c.captureStream) { if (!window.MediaRecorder) alert("This browser can't save videos. Try Chrome, or screen-record the show."); return; }
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  const stream = show.c.captureStream(30), chunks = [];
  rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 8e6 } : undefined);
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' }), ext = /mp4/.test(blob.type) ? 'mp4' : 'webm', a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `drone-show.${ext}`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    rec = null; $('rec').hidden = true; peek(3000);
  };
  $('controls').classList.add('hide'); $('rec').hidden = false; show.play(0); rec.start(250);
  const stopAt = () => { if (show.t >= T.end + 0.8) rec && rec.state === 'recording' && rec.stop(); else requestAnimationFrame(stopAt); }; requestAnimationFrame(stopAt);
};

// ?heart=1&name=X starts straight away (testing); ?fast=1 plays the build-up faster (filming)
const q = new URLSearchParams(location.search);
if (q.get('fast')) show.fast = q.get('fast') === '1' ? 1.85 : Math.min(3, Math.max(1, +q.get('fast') || 1));   // ?fast=1: the reel's pace (face in ~5.6 s)
if (q.get('name')) $('name').value = q.get('name');
if (q.get('heart')) start(true);
