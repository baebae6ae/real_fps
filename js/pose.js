// Human body recognition on the live camera feed (MediaPipe Pose Landmarker, runs fully on-device).
import { FilesetResolver, PoseLandmarker } from '../lib/mediapipe/vision_bundle.mjs';

const WASM = new URL('../lib/mediapipe/wasm', import.meta.url).href;
const MODEL = new URL('../lib/models/pose_landmarker_lite.task', import.meta.url).href;

let landmarker = null, loading = null, lastVideoTime = -1, lastRun = 0, gap = 50;
let state = { t: 0, poses: [], vw: 0, vh: 0 };

export function loadPose() {
  if (loading) return loading;
  loading = (async () => {
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const opts = delegate => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numPoses: 3,
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });
    try { landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch (e) { landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
    return landmarker;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

export const poseReady = () => !!landmarker;

// call every frame; runs the detector at most ~20 times per second
export function detectPose(video, now) {
  if (!landmarker || !video || video.readyState < 2 || !video.videoWidth) return state;
  if (now - lastRun < gap || video.currentTime === lastVideoTime) return state;
  lastRun = now; lastVideoTime = video.currentTime;
  try {
    const t0 = performance.now();
    const r = landmarker.detectForVideo(video, now);
    // slower phones: detect less often so the game itself stays smooth
    const cost = performance.now() - t0;
    gap = Math.min(220, Math.max(50, cost * 2.5));
    state = { t: now, poses: r.landmarks || [], vw: video.videoWidth, vh: video.videoHeight };
  } catch (e) { /* skip a frame */ }
  return state;
}
export const poseState = () => state;
