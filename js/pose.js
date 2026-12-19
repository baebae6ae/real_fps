// Human body recognition on the live camera feed (MediaPipe Pose Landmarker, runs fully on-device).
import { FilesetResolver, PoseLandmarker } from '../lib/mediapipe/vision_bundle.mjs';

const WASM = new URL('../lib/mediapipe/wasm', import.meta.url).href;
const MODEL = new URL('../lib/models/pose_landmarker_lite.task', import.meta.url).href;

let landmarker = null, loading = null, lastVideoTime = -1, lastRun = 0, gap = 40;
let state = { t: 0, poses: [], vw: 0, vh: 0 };

export function loadPose() {
  if (loading) return loading;
  loading = (async () => {
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const opts = delegate => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numPoses: 2,
      // lower thresholds keep a person tracked through bad frames (motion blur, partly out of view);
      // the game's own tracker filters the rare false positive
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
    });
    try { landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch (e) { landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
    return landmarker;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

export const poseReady = () => !!landmarker;

// call every frame; runs the detector at most ~25 times per second
export function detectPose(video, now) {
  if (!landmarker || !video || video.readyState < 2 || !video.videoWidth) return state;
  if (now - lastRun < gap || video.currentTime === lastVideoTime) return state;
  lastRun = now; lastVideoTime = video.currentTime;
  try {
    const t0 = performance.now();
    const r = landmarker.detectForVideo(video, now);
    // slower phones: detect less often so the game itself stays smooth
    const cost = performance.now() - t0;
    gap = Math.min(180, Math.max(40, cost * 2));
    state = { t: now, poses: r.landmarks || [], vw: video.videoWidth, vh: video.videoHeight };
  } catch (e) { /* skip a frame */ }
  return state;
}
export const poseState = () => state;
