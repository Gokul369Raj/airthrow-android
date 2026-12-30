import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
export class GrabState {
  constructor() {
    this.reset();
  }
  reset() {
    this.grabbed = false;
    this.frames = 0;
    this.release = 0;
    this.point = null;
    this.missing = 0;
  }
  step(landmarks, sensitivity = 50) {
    if (!landmarks) {
      if (++this.missing <= 3 && this.grabbed)
        return { state: "Tracking hand…", point: this.point, grabbed: true };
      this.reset();
      return { state: "Find your hand" };
    }
    this.missing = 0;
    const a = landmarks[4],
      b = landmarks[8],
      w = landmarks[0],
      m = landmarks[9];
    const dist = (x, y) => Math.hypot(x.x - y.x, x.y - y.y);
    const ratio = dist(a, b) / Math.max(0.03, dist(w, m)),
      threshold = 0.3 + sensitivity * 0.003;
    const point = { x: 1 - (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.point = this.point
      ? {
          x: this.point.x * 0.55 + point.x * 0.45,
          y: this.point.y * 0.55 + point.y * 0.45,
        }
      : point;
    if (!this.grabbed) {
      this.frames = ratio < threshold ? this.frames + 1 : 0;
      if (this.frames >= 4) this.grabbed = true;
    } else {
      this.release = ratio > threshold * 1.65 ? this.release + 1 : 0;
      if (this.release >= 3) {
        const result = { state: "Released", point: this.point, throw: true };
        this.reset();
        return result;
      }
    }
    return {
      state: this.grabbed ? "Grabbed — move to a device" : "Pinch to grab",
      point: this.point,
      grabbed: this.grabbed,
    };
  }
}
// Detect a deliberate whole-hand open → fist (grab) or fist → open (catch).
export class PalmState {
  constructor(mode = "grab") {
    this.mode = mode;
    this.reset();
  }
  reset() {
    this.primed = false;
    this.count = 0;
    this.lastPose = "";
    this.fired = false;
  }
  step(landmarks) {
    if (!landmarks) {
      this.count = 0;
      this.lastPose = "";
      return {
        state: this.primed
          ? "Hand away — show your hand again"
          : "Find your hand",
      };
    }
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z || 0);
    const wrist = landmarks[0],
      palm = Math.max(0.03, distance(wrist, landmarks[9]));
    const extended = [8, 12, 16, 20].filter(
      (tip) =>
        distance(wrist, landmarks[tip]) >
        distance(wrist, landmarks[tip - 2]) + palm * 0.23,
    ).length;
    const pose = extended >= 4 ? "open" : extended <= 1 ? "fist" : "other";
    if (pose !== this.lastPose) {
      this.count = 0;
      this.lastPose = pose;
    }
    this.count++;
    const initial = this.mode === "grab" ? "open" : "fist",
      final = this.mode === "grab" ? "fist" : "open";
    if (pose === initial && this.count >= 3) {
      this.primed = true;
      this.fired = false;
    }
    if (this.primed && pose === final && this.count >= 3 && !this.fired) {
      this.fired = true;
      this.primed = false;
      return {
        state: this.mode === "grab" ? "Photo grabbed" : "Caught",
        handoff: true,
      };
    }
    return {
      state: this.primed
        ? this.mode === "grab"
          ? "Close your fist to grab"
          : "Open your palm to catch"
        : this.mode === "grab"
          ? "Show an open palm"
          : "Show a closed fist",
    };
  }
}
export async function startTracking(
  video,
  callback,
  sensitivity,
  mode = "pinch",
) {
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error(
      "Camera needs the AirThrow app or a secure HTTPS/localhost page.",
    );
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 480, height: 360, facingMode: "user" },
    audio: false,
  });
  let detector,
    frame,
    stopped = false;
  try {
    if (!video) throw Error("Camera preview is not ready.");
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream;
    await video.play();
    const fileset = await FilesetResolver.forVisionTasks("/wasm");
    const options = (delegate) => ({
      baseOptions: {
        modelAssetPath: "/models/hand_landmarker.task",
        delegate,
      },
      runningMode: "VIDEO",
      numHands: 1,
    });
    // Android WebView can fail to create MediaPipe's WebGL/GPU graph. The CPU
    // wasm backend is fast enough for hand landmarks and works everywhere.
    const preferCPU = /Android/i.test(navigator.userAgent);
    try {
      detector = await HandLandmarker.createFromOptions(
        fileset,
        options(preferCPU ? "CPU" : "GPU"),
      );
    } catch (err) {
      if (preferCPU) throw err;
      detector = await HandLandmarker.createFromOptions(
        fileset,
        options("CPU"),
      );
    }
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    if (video) video.srcObject = null;
    console.error("Could not start hand tracking:", err);
    throw err;
  }
  const state = mode === "pinch" ? new GrabState() : new PalmState(mode);
  let last = 0;
  function schedule() {
    frame =
      mode === "catch"
        ? setTimeout(() => tick(performance.now()), 85)
        : requestAnimationFrame(tick);
  }
  function tick(now) {
    if (stopped) return;
    schedule();
    if (now - last > 65 && video.readyState >= 2) {
      last = now;
      let result;
      try {
        result = detector.detectForVideo(video, now);
      } catch (err) {
        console.error("Hand tracking frame failed:", err);
        return;
      }
      try {
        callback(state.step(result.landmarks?.[0], sensitivity));
      } catch (err) {
        console.error("Gesture handler failed:", err);
      }
    }
  }
  schedule();
  return () => {
    stopped = true;
    if (mode === "catch") clearTimeout(frame);
    else cancelAnimationFrame(frame);
    stream.getTracks().forEach((t) => t.stop());
    try {
      detector.close();
    } catch {}
    video.srcObject = null;
  };
}
