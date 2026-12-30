import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowDownLeft,
  FolderUp,
  Hand,
  Monitor,
  Smartphone,
  Plus,
  Wifi,
  Settings,
  History,
  Send,
  Paperclip,
  File,
  Camera,
  CameraOff,
  X,
  Sun,
  Moon,
  ShieldCheck,
  Link,
  Copy,
  Check,
  Menu,
  Trash2,
  Download,
  ScanLine,
  Images,
  ArrowLeft,
  MoreVertical,
  RefreshCw,
  FolderOpen,
} from "lucide-react";
import QRCode from "qrcode";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import {
  generateIdentity,
  sign,
  verify,
} from "../../../packages/protocol/identity.mjs";
import { Transfers } from "./transfer";
import { Handoff } from "./handoff";
import { startTracking } from "./gesture";
import {
  formatPhotoCount,
  groupGalleryPhotos,
} from "./gallery";
import "./style.css";
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, val) => localStorage.setItem(key, JSON.stringify(val));
const platform = /Android/i.test(navigator.userAgent)
  ? "Android"
  : /Mac/i.test(navigator.userAgent)
    ? "macOS"
    : /Win/i.test(navigator.userAgent)
      ? "Windows"
      : "Desktop";
let nativeIdentity = null;
try {
  if (window.airthrow) nativeIdentity = await window.airthrow.identity();
  else if (window.AirThrowAndroid)
    nativeIdentity = JSON.parse(
      window.AirThrowAndroid.loadIdentity() || "null",
    );
} catch {}
const identityKey =
  nativeIdentity || read("air-key-v1", null) || generateIdentity();
if (window.AirThrowAndroid) {
  if (window.AirThrowAndroid.saveIdentity(JSON.stringify(identityKey)))
    localStorage.removeItem("air-key-v1");
  else save("air-key-v1", identityKey);
} else if (!window.airthrow || !nativeIdentity) save("air-key-v1", identityKey);
const identity = identityKey.id;
const format = (n) =>
  n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KB"
      : (n / 1048576).toFixed(1) + " MB";
const active = (s) =>
  ["Connecting", "Awaiting approval", "Sending", "Receiving"].includes(s);
function FilePreview({ file }) {
  const [url, setUrl] = useState(file.preview || "");
  useEffect(() => {
    if (!(file instanceof Blob) || !file.type.startsWith("image/")) return;
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => {
      URL.revokeObjectURL(preview);
    };
  }, [file]);
  return file.preview || url ? (
    <img className="file-preview" src={file.preview || url} alt="" />
  ) : (
    <File size={20} />
  );
}
function GestureFx({ phase = "idle", preview = "", label = "", compact = false }) {
  const pose = phase === "fist" ? "✊" : "🖐";
  const flying = phase === "throw" || phase === "caught";
  return (
    <div
      className={
        "gesture-fx phase-" + phase + (compact ? " compact" : "")
      }
      aria-hidden="true"
    >
      <span className="fx-spark s1">✦</span>
      <span className="fx-spark s2">✦</span>
      <div className="fx-cam">
        <span className="fx-ring" />
        <span className="fx-hand">{pose}</span>
      </div>
      {flying && (
        <div className="fx-flight">
          {preview ? (
            <img className="fx-photo" src={preview} alt="" />
          ) : (
            <span className="fx-photo placeholder">🖼</span>
          )}
        </div>
      )}
      {label && <span className="fx-label">{label}</span>}
    </div>
  );
}
function App() {
  const [name, setName] = useState(
    read(
      "air-name",
      platform === "macOS"
        ? "My Mac"
        : platform === "Android"
          ? "My Android"
          : "My " + platform,
    ),
  );
  const [trusted, setTrusted] = useState(read("air-trusted", [])),
    [online, setOnline] = useState([]),
    [connected, setConnected] = useState(false),
    [files, setFiles] = useState([]),
    [selected, setSelected] = useState(""),
    [page, setPage] = useState("Send files"),
    [modal, setModal] = useState(""),
    [invite, setInvite] = useState(null),
    [qr, setQr] = useState(""),
    [code, setCode] = useState(""),
    [verification, setVerification] = useState(null),
    [incoming, setIncoming] = useState(null),
    [jobs, setJobs] = useState(() =>
      read("air-activity-v2", []).map((job) =>
        active(job.status) ? { ...job, status: "Interrupted" } : job,
      ),
    ),
    [notice, setNotice] = useState(""),
    [dark, setDark] = useState(read("air-dark", false)),
    [gesture, setGesture] = useState(false),
    [tracking, setTracking] = useState({ state: "Starting camera…" }),
    [sensitivity, setSensitivity] = useState(read("air-sensitivity", 50)),
    [network, setNetwork] = useState([]),
    [drag, setDrag] = useState(false),
    [tray, setTray] = useState(false),
    [login, setLogin] = useState(false),
    [savePath, setSavePath] = useState(""),
    [setupDone, setSetupDone] = useState(read("air-desktop-setup", false)),
    [setupLogin, setSetupLogin] = useState(true);
  const invitationCode = useRef(""),
    joinCode = useRef("");
  const seenSignals = useRef(new Set());
  const ws = useRef(),
    trustedRef = useRef(trusted),
    video = useRef(),
    fileInput = useRef(),
    filesRef = useRef(files),
    onlineRef = useRef(online),
    engine = useRef(),
    catchModeRef = useRef(false),
    catchFxTimer = useRef(null),
    nameRef = useRef(name);
  trustedRef.current = trusted;
  filesRef.current = files;
  onlineRef.current = online;
  nameRef.current = name;
  const notifyTransfer = (title, body) => {
    window.airthrow?.notify(title, body);
    window.AirThrowAndroid?.notifyTransfer(title, body);
  };
  const sendMessage = (m) => {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m));
    else setNotice("Local signaling is offline. Try again after reconnecting.");
  };
  const [autoAccept, setAutoAccept] = useState(read("air-auto-accept", false)),
    [notifications, setNotifications] = useState(
      read("air-notifications", true),
    );
  const autoRef = useRef(autoAccept),
    notificationRef = useRef(notifications);
  autoRef.current = autoAccept;
  notificationRef.current = notifications;
  const [desktopHost, setDesktopHost] = useState(read("air-remote-host", "")),
    [hostAddress, setHostAddress] = useState(read("air-remote-host", "")),
    [discoveredHosts, setDiscoveredHosts] = useState([]),
    [remoteId, setRemoteId] = useState(read("air-remote-id", ""));
  const [quickThrow, setQuickThrow] = useState(false);
  const [showGrabbed, setShowGrabbed] = useState(false);
  const [grabPreview, setGrabPreview] = useState("");
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState([]);
  const [galleryState, setGalleryState] = useState("idle");
  const [galleryError, setGalleryError] = useState("");
  const [galleryPicked, setGalleryPicked] = useState("");
  const [galleryMenuOpen, setGalleryMenuOpen] = useState(false);
  const [galleryScrolled, setGalleryScrolled] = useState(false);
  const [gestureType, setGestureType] = useState("pinch"),
    [catchMode, setCatchMode] = useState(false);
  const [handoffView, setHandoffView] = useState({
    outgoing: null,
    offers: [],
    enabled: false,
  });
  const [arrival, setArrival] = useState(null);
  const [catchEffect, setCatchEffect] = useState("idle");
  const handoffRef = useRef(null),
    catchVideo = useRef(),
    holdTimer = useRef(null),
    quickThrowRef = useRef(false),
    galleryOpenRef = useRef(false),
    galleryMenuOpenRef = useRef(false),
    showGrabbedRef = useRef(false),
    galleryRequestRef = useRef(0);
  quickThrowRef.current = quickThrow;
  catchModeRef.current = catchMode;
  galleryOpenRef.current = galleryOpen;
  galleryMenuOpenRef.current = galleryMenuOpen;
  showGrabbedRef.current = showGrabbed;
  const signedSignal = (target, data) => {
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    sendMessage({
      type: "signal",
      target,
      data,
      nonce,
      signature: sign(identityKey.privateKey, { target, data, nonce }),
    });
  };

  const flashCatchThrow = () => {
    setCatchEffect("throw");
    if (catchFxTimer.current) clearTimeout(catchFxTimer.current);
    catchFxTimer.current = setTimeout(() => {
      catchFxTimer.current = null;
      setCatchEffect((value) => (value === "throw" ? "waiting" : value));
    }, 1800);
  };
  const catchOffer = (peer, token) => {
    if (!handoffRef.current.catch(peer, token)) return false;
    flashCatchThrow();
    window.AirThrowAndroid?.showCatchProgress?.();
    return true;
  };
  const showJobArrival = (job) => {
    setArrival(job);
    setCatchEffect("caught");
    window.AirThrowAndroid?.clearCatchOverlay?.();
    window.airthrow?.showCaught();
    Promise.all(
      (job.receipts || []).map(async (receipt) => {
        if (!receipt.preview) return receipt;
        try {
          const preview = window.airthrow
            ? await window.airthrow.previewReceived(receipt.location)
            : window.AirThrowAndroid?.previewReceived?.(receipt.id);
          return preview ? { ...receipt, preview } : receipt;
        } catch {
          return receipt;
        }
      }),
    ).then((receipts) =>
      setArrival((current) =>
        current?.id === job.id ? { ...current, receipts } : current,
      ),
    );
  };
  const presentNativeArrival = (id) => {
    if (!id || !window.AirThrowAndroid) return;
    const name = window.AirThrowAndroid.receivedName?.(id) || "Photo";
    const preview = window.AirThrowAndroid.previewReceived?.(id) || "";
    setArrival({
      id: "native-" + id,
      name,
      handoffId: "native",
      receipts: [{ id, name, preview }],
    });
    setCatchEffect("caught");
  };
  const closeArrival = () => {
    setArrival(null);
    setCatchEffect("idle");
    window.AirThrowAndroid?.clearPendingArrival?.();
  };
  const [androidHost, setAndroidHost] = useState(""),
    [androidShareHost, setAndroidShareHost] = useState(""),
    [now, setNow] = useState(Date.now()),
    [rename, setRename] = useState(null);
  const shareHostRef = useRef("");
  shareHostRef.current = androidShareHost;
  if (!engine.current)
    engine.current = new Transfers(
      signedSignal,
      (job) => {
        setJobs((old) => {
          const previous = old.find((j) => j.id === job.id);
          const updated = [job, ...old.filter((j) => j.id !== job.id)].slice(
            0,
            100,
          );
          if (previous?.status !== job.status || !active(job.status))
            try {
              save("air-activity-v2", updated);
            } catch {
              try {
                save(
                  "air-activity-v2",
                  updated.map((j) => ({
                    ...j,
                    receipts: j.receipts?.map(({ preview, ...rest }) => rest),
                  })),
                );
              } catch {}
            }
          return updated;
        });
        if (
          job.handoffId &&
          job.direction === "Received" &&
          !active(job.status) &&
          job.status !== "Completed"
        ) {
          window.AirThrowAndroid?.clearCatchOverlay?.();
          setCatchEffect("idle");
        }
        if (
          job.direction === "Received" &&
          active(job.status) &&
          job.handoffId
        )
          setCatchEffect("throw");
        if (!active(job.status))
          setIncoming((old) => (old?.job.id === job.id ? null : old));
        const photoArrived =
          job.status === "Completed" &&
          job.direction === "Received" &&
          job.receipts?.some((receipt) => receipt.preview);
        const caught =
          job.status === "Completed" &&
          job.direction === "Received" &&
          (job.handoffId || (catchModeRef.current && photoArrived));
        if (caught) {
          showJobArrival(job);
          if (window.AirThrowAndroid && job.receipts?.[0]?.id)
            window.AirThrowAndroid.showCaughtPhoto(job.receipts[0].id);
        }
        if (
          job.status === "Completed" &&
          notificationRef.current &&
          !(caught && window.AirThrowAndroid)
        )
          notifyTransfer("Transfer completed", job.name);
      },
      (job, answer) => {
        if (job.handoffId && handoffRef.current?.approved(job)) {
          answer(true);
          return;
        }
        if (
          autoRef.current &&
          trustedRef.current.some((d) => d.id === job.peer)
        ) {
          answer(true);
          return;
        }
        setIncoming({ job, answer });
        if (notificationRef.current)
          notifyTransfer(
            "Incoming file",
            job.name + " is waiting for approval.",
          );
      },
    );
  if (!handoffRef.current)
    handoffRef.current = new Handoff({
      signal: signedSignal,
      transfer: (peer, files, token) => engine.current.send(peer, files, token),
      update: (view) => {
        setHandoffView(view);
        window.AirThrowAndroid?.setCatchArmed?.(
          view.enabled && view.offers.length === 1,
        );
      },
      error: setNotice,
    });
  useEffect(() => {
    window.airthrowNativeCatch = () => {
      catchOffer(undefined, undefined);
    };
    window.airthrowNativeCatchStatus = (state) => setTracking({ state });
    window.airthrowNativeCatchError = (message) => setNotice(message);
    window.airthrowNativeCatchStopped = () => {
      setCatchMode(false);
      setCatchEffect("idle");
      handoffRef.current.enable(false);
    };
    window.airthrowNativeCatchStarted = () => {
      setCatchMode(true);
      handoffRef.current.enable(true);
      setTracking({ state: "Show a fist, then open your palm" });
    };
    window.airthrowOpenArrival = (id) => presentNativeArrival(id);
    if (window.AirThrowAndroid?.isCatchActive?.()) {
      window.airthrowNativeCatchStarted();
    }
    window.airthrowOpenPair = () => {
      setGalleryOpen(false);
      setQuickThrow(false);
      setGesture(false);
      setShowGrabbed(false);
      openPair();
    };
    const timer = setInterval(() => {
      if (handoffRef.current.offers.size || handoffRef.current.outgoing)
        handoffRef.current.changed();
    }, 1000);
    return () => {
      clearInterval(timer);
      delete window.airthrowNativeCatch;
      delete window.airthrowNativeCatchStatus;
      delete window.airthrowNativeCatchStopped;
      delete window.airthrowNativeCatchStarted;
      delete window.airthrowNativeCatchError;
      delete window.airthrowOpenPair;
      delete window.airthrowOpenArrival;
    };
  }, []);
  const startCatch = () => {
    setGesture(false);
    setQuickThrow(false);
    setCatchMode(true);
    setCatchEffect("idle");
    handoffRef.current.enable(true);
    setTracking({ state: "Show a fist, then open your palm" });
    if (window.AirThrowAndroid) window.AirThrowAndroid.startCatch();
    else window.airthrow?.setCatchActive(true);
  };
  const stopCatch = () => {
    setCatchMode(false);
    setCatchEffect("idle");
    if (catchFxTimer.current) {
      clearTimeout(catchFxTimer.current);
      catchFxTimer.current = null;
    }
    handoffRef.current.enable(false);
    window.AirThrowAndroid?.stopCatch?.();
    window.airthrow?.setCatchActive(false);
  };
  useEffect(() => {
    if (!catchMode || window.AirThrowAndroid) return;
    let stop,
      disposed = false;
    startTracking(
      catchVideo.current,
      (result) => {
        setTracking(result);
        if (result.handoff && handoffRef.current.snapshot().offers.length)
          catchOffer(undefined, undefined);
      },
      sensitivity,
      "catch",
    )
      .then((fn) => {
        if (disposed) fn();
        else stop = fn;
      })
      .catch((e) => {
        if (disposed) return;
        setNotice(e.message);
        setTracking({ state: "Camera unavailable: " + e.message });
        stopCatch();
      });
    const hide = () => {
      if (document.hidden && !window.airthrow) stopCatch();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      disposed = true;
      stop?.();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [catchMode, sensitivity]);
  const cancelGrabHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };
  useEffect(() => {
    if (!quickThrow) cancelGrabHold();
    return cancelGrabHold;
  }, [quickThrow]);
  const grabPhoto = () => {
    cancelGrabHold();
    if (
      handoffRef.current.grab(
        filesRef.current,
        onlineRef.current.map((d) => d.id),
      )
    ) {
      setGesture(false);
      setQuickThrow(false);
      setShowGrabbed(true);
      if (!window.AirThrowAndroid)
        setNotice(
          "Photo grabbed. Open your fist in front of the receiving device.",
        );
    }
  };
  const loadGallery = () => {
    const request = ++galleryRequestRef.current;
    const bridge = window.AirThrowAndroid;
    if (!bridge?.listPhotos) {
      setGalleryPhotos([]);
      setGalleryError("Photo gallery is only available in the Android app.");
      setGalleryState("unavailable");
      return;
    }
    try {
      if (!bridge.hasGalleryPermission()) {
        setGalleryPhotos([]);
        setGalleryState("permission");
        return;
      }
    } catch (error) {
      setGalleryPhotos([]);
      setGalleryError(error?.message || "Could not check photo permission");
      setGalleryState("error");
      return;
    }
    setGalleryState("loading");
    setGalleryError("");
    // Let the loading state paint before the native bridge returns thumbnails.
    setTimeout(() => {
      if (request !== galleryRequestRef.current) return;
      try {
        const result = JSON.parse(bridge.listPhotos(120) || "{}");
        if (request !== galleryRequestRef.current) return;
        if (result.granted === false) {
          setGalleryPhotos([]);
          setGalleryState("permission");
          return;
        }
        setGalleryPhotos(Array.isArray(result.photos) ? result.photos : []);
        setGalleryError(typeof result.error === "string" ? result.error : "");
        setGalleryState("ready");
      } catch (error) {
        if (request !== galleryRequestRef.current) return;
        setGalleryPhotos([]);
        setGalleryError(error?.message || "Could not load photos");
        setGalleryState("error");
      }
    }, 40);
  };
  const openGallery = () => {
    setGalleryPicked("");
    setGalleryMenuOpen(false);
    setGalleryScrolled(false);
    setGalleryOpen(true);
    loadGallery();
  };
  const closeGallery = () => {
    setGalleryOpen(false);
    setGalleryPicked("");
    setGalleryMenuOpen(false);
    setGalleryScrolled(false);
  };
  const onGalleryScroll = (event) => {
    const next = event.currentTarget.scrollTop > 2;
    setGalleryScrolled((current) => (current === next ? current : next));
  };
  const requestGalleryPermission = () => {
    const bridge = window.AirThrowAndroid;
    if (!bridge?.requestGalleryPermission) {
      setGalleryState("unavailable");
      setGalleryError("Photo gallery is only available in the Android app.");
      return;
    }
    setGalleryState("requesting");
    setGalleryError("");
    try {
      bridge.requestGalleryPermission();
    } catch (error) {
      setGalleryState("error");
      setGalleryError(error?.message || "Could not request photo access");
    }
  };
  const pickGalleryPhoto = (photo) => {
    const bridge = window.AirThrowAndroid;
    if (!bridge?.choosePhoto || !photo?.uri || galleryPicked) return;
    setGalleryPicked(photo.uri);
    setGalleryError("");
    try {
      bridge.choosePhoto(photo.uri);
      setTimeout(() => {
        setGalleryPicked((current) => (current === photo.uri ? "" : current));
      }, 8000);
    } catch (error) {
      setGalleryPicked("");
      setGalleryError(error?.message || "Could not open photo");
    }
  };
  useEffect(() => {
    window.airthrowConnect = (host, pair, hostId, shareHost) => {
      hostIdRef.current = hostId || "";
      setAndroidHost(host);
      setAndroidShareHost(shareHost || "");
      if (pair) {
        setCode(pair);
        setModal("pair");
      }
    };
    window.airthrowPauseCamera = () => {
      setGesture(false);
      setQuickThrow(false);
    };
    window.airthrowDisconnect = () => {
      setAndroidHost("");
      setAndroidShareHost("");
      setOnline([]);
      setConnected(false);
      setInvite(null);
      setQr("");
      setModal((current) =>
        current === "pair" || current === "verify" ? "" : current,
      );
    };
    return () => {
      delete window.airthrowConnect;
      delete window.airthrowPauseCamera;
      delete window.airthrowDisconnect;
    };
  }, []);
  useEffect(() => {
    if (window.AirThrowAndroid && !androidHost) return;
    let stop = false,
      timer,
      unsubscribe;
    function connect() {
      if (stop) return;
      let socket;
      if (window.AirThrowAndroid || (window.airthrow && desktopHost)) {
        const bridge = window.AirThrowAndroid || window.airthrow;
        socket = {
          readyState: 0,
          send: (message) => bridge.sendSignal(message),
          close: () => {
            bridge.closeSignal();
            socket.readyState = 3;
            socket.onclose?.();
          },
        };
        const dispatch = (type, value) => {
          if (type === "open") {
            socket.readyState = 1;
            socket.onopen?.();
          } else if (type === "message") {
            socket.onmessage?.({ data: value });
          } else if (type === "close") {
            socket.readyState = 3;
            socket.onclose?.();
          }
        };
        if (window.AirThrowAndroid) window.airthrowSignalEvent = dispatch;
        else {
          unsubscribe?.();
          unsubscribe = window.airthrow.onSignal(dispatch);
        }
      } else
        socket = new WebSocket(
          (location.protocol === "https:" ? "wss:" : "ws:") +
            "//" +
            location.host +
            "/signal",
        );
      ws.current = socket;
      socket.onopen = () => {};
      socket.onclose = () => {
        setConnected(false);
        setOnline([]);
        if (!stop) timer = setTimeout(connect, 1500);
      };
      socket.onmessage = async (e) => {
        const m = JSON.parse(e.data);
        try {
          if (m.type === "challenge") {
            const message = {
              challenge: m.challenge,
              name: nameRef.current,
              platform,
              trusted: trustedRef.current.map((d) => d.id),
            };
            socket.send(
              JSON.stringify({
                type: "hello",
                id: identity,
                ...message,
                signature: sign(identityKey.privateKey, message),
              }),
            );
            setConnected(true);
          }
          if (m.type === "devices") {
            setOnline(m.devices);
            engine.current.disconnectMissing(m.devices.map((d) => d.id));
          }
          if (m.type === "invite") {
            invitationCode.current = m.code;
            setInvite(m);
            const shareHost = shareHostRef.current;
            const url = new URL(
              shareHost || androidHost || desktopHost || location.href,
            );
            if (!shareHost && !androidHost && !desktopHost)
              url.hostname = networkRef.current[0] || location.hostname;
            url.searchParams.set("pair", m.code);
            const serverId = desktopHost ? remoteId : hostIdRef.current;
            if (serverId) url.searchParams.set("hostId", serverId);
            setQr(await QRCode.toDataURL(url.href, { width: 220, margin: 2 }));
          }
          if (m.type === "verify") {
            const code =
              m.role === "initiator"
                ? invitationCode.current
                : joinCode.current;
            const digest = sha256(
              utf8ToBytes(
                JSON.stringify([[identity, m.device.id].sort(), code]),
              ),
            );
            const verificationCode = String(
              new DataView(digest.buffer).getUint32(0) % 1000000,
            ).padStart(6, "0");
            setVerification({ ...m, verify: verificationCode });
            setModal("verify");
          }
          if (m.type === "paired") {
            setTrusted((old) => {
              const next = [
                ...old.filter((d) => d.id !== m.device.id),
                m.device,
              ];
              save("air-trusted", next);
              return next;
            });
            setModal("");
            setNotice("Device paired successfully.");
          }
          if (
            m.type === "signal" &&
            trustedRef.current.some((d) => d.id === m.from) &&
            !seenSignals.current.has(m.nonce) &&
            verify(
              m.from,
              { target: identity, data: m.data, nonce: m.nonce },
              m.signature,
            )
          ) {
            if (seenSignals.current.size > 4096) seenSignals.current.clear();
            seenSignals.current.add(m.nonce);
            if (m.data?.handoff) {
              handoffRef.current.receive(m.from, m.data);
              if (
                m.data.handoff === "offer" &&
                !handoffRef.current.enabled &&
                notificationRef.current
              )
                notifyTransfer(
                  "Photo waiting to be caught",
                  "Open AirThrow and tap Catch, or enable Catch mode for hand gestures.",
                );
            } else await engine.current.receiveSignal(m.from, m.data);
          }
          if (m.type === "error") setNotice(m.message);
        } catch (err) {
          setNotice(err.message);
        }
      };
      if (window.AirThrowAndroid) window.AirThrowAndroid.openSignal();
      else if (window.airthrow && desktopHost)
        window.airthrow.openSignal(desktopHost).catch((e) => {
          setNotice(e.message);
          socket.onclose();
        });
    }
    connect();
    return () => {
      stop = true;
      clearTimeout(timer);
      ws.current?.close();
      delete window.airthrowSignalEvent;
      unsubscribe?.();
    };
  }, [androidHost, desktopHost, remoteId]);
  const hostIdRef = useRef("");
  const networkRef = useRef(network);
  networkRef.current = network;
  useEffect(() => {
    if (!window.AirThrowAndroid) {
      fetch("/api/network")
        .then((r) => r.json())
        .then(setNetwork)
        .catch(() => {});
      fetch("/api/server")
        .then((r) => r.json())
        .then((m) => {
          hostIdRef.current = m.hostId || "";
        })
        .catch(() => {});
    }
    const p = new URLSearchParams(location.search).get("pair");
    if (p) {
      setCode(p);
      setModal("pair");
    }
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    save("air-dark", dark);
  }, [dark]);
  useEffect(() => {
    const grabbed =
      !!window.AirThrowAndroid &&
      showGrabbed &&
      !!handoffView.outgoing &&
      !quickThrow;
    const fullscreen = galleryOpen || quickThrow || grabbed || !!arrival;
    const darkSurface = dark || quickThrow || grabbed || !!arrival;
    window.AirThrowAndroid?.setFullscreen?.(fullscreen, darkSurface);
  }, [galleryOpen, quickThrow, showGrabbed, handoffView.outgoing, dark, arrival]);
  useEffect(() => {
    if (!galleryOpen) return;
    const keydown = (event) => {
      if (event.key !== "Escape") return;
      if (galleryMenuOpen) {
        setGalleryMenuOpen(false);
        return;
      }
      closeGallery();
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [galleryOpen, galleryMenuOpen]);
  useEffect(() => {
    save("air-sensitivity", sensitivity);
  }, [sensitivity]);
  useEffect(() => {
    if (!modal && !incoming && !rename) return;
    const previous = document.activeElement;
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return;
    const focusables = () => [
      ...dialog.querySelectorAll(
        'button:not(:disabled),input:not(:disabled),[tabindex="0"]',
      ),
    ];
    focusables()[0]?.focus();
    const keydown = (e) => {
      if (e.key === "Escape" && !incoming) {
        setModal("");
        setRename(null);
      }
      if (e.key === "Tab") {
        const items = focusables();
        if (!items.length) return;
        if (e.shiftKey && document.activeElement === items[0]) {
          e.preventDefault();
          items.at(-1).focus();
        } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
          e.preventDefault();
          items[0].focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previous?.focus?.();
    };
  }, [modal, !!incoming, !!rename]);
  useEffect(() => {
    if (
      !invite &&
      !handoffView.outgoing &&
      !handoffView.offers.length &&
      !showGrabbed
    )
      return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [invite, handoffView, showGrabbed]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 7000);
    return () => clearTimeout(timer);
  }, [notice]);
  const addFiles = (list) => {
    const added = Array.from(list);
    setFiles((old) => [...old, ...added]);
  };
  const addNativeFiles = (list) => {
    addFiles(
      list.map((file) => ({
        ...file,
        slice: (start, end) => ({
          arrayBuffer: async () => {
            const buffer = await window.airthrow.readFileChunk(
              file.id,
              start,
              Math.max(0, Math.min(file.size, end) - start),
            );
            return Uint8Array.from(buffer).buffer;
          },
        }),
      })),
    );
    setPage("Send files");
  };
  const completeSetup = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
      stream.getTracks().forEach((track) => track.stop());
      await window.airthrow.setSetting("tray", true);
      setTray(true);
      await window.airthrow.setSetting("login", setupLogin);
      setLogin(setupLogin);
      setSetupDone(true);
      save("air-desktop-setup", true);
      setNotice("Gesture and background setup complete.");
    } catch (error) {
      setNotice("Camera setup: " + error.message);
    }
  };
  const chooseFiles = () => {
    if (window.airthrow)
      window.airthrow
        .chooseFiles()
        .then(addNativeFiles)
        .catch((e) => setNotice(e.message));
    else fileInput.current.click();
  };
  useEffect(() => {
    window.airthrowShare = (name, type, encoded) => {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      addFiles([new File([bytes], name, { type })]);
      setPage("Send files");
      setGalleryOpen(false);
      setGalleryPicked("");
      setGalleryMenuOpen(false);
      setGalleryScrolled(false);
      setShowGrabbed(false);
      setQuickThrow(true);
      setGestureType("grab");
      setGesture(true);
    };
    window.airthrowShareBatch = (items) => {
      if (handoffRef.current.enabled) {
        handoffRef.current.enable(false);
        setCatchMode(false);
        window.AirThrowAndroid?.stopCatch?.();
      }
      const incoming = items.map((file) => ({
        ...file,
        slice: (start, end) => ({
          arrayBuffer: async () => {
            const encoded = window.AirThrowAndroid.readShared(
              file.id,
              start,
              Math.max(0, Math.min(file.size, end) - start),
            );
            if (encoded === null) throw Error("Shared file could not be read");
            return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
              .buffer;
          },
        }),
      }));
      if (!incoming.length) return;
      setFiles(incoming);
      setPage("Send files");
      setModal("");
      setGalleryOpen(false);
      setGalleryPicked("");
      setGalleryMenuOpen(false);
      setGalleryScrolled(false);
      setShowGrabbed(false);
      setQuickThrow(true);
      setGestureType("grab");
      setGesture(true);
      setTracking({ state: "Starting camera…" });
    };
    window.airthrowOpenGallery = () => {
      if (!quickThrowRef.current) openGallery();
    };
    window.airthrowGalleryPermission = (granted) => {
      if (granted) loadGallery();
      else {
        setGalleryPhotos([]);
        setGalleryState("denied");
        setGalleryError("");
      }
    };
    window.airthrowHandleBack = () => {
      if (galleryOpenRef.current) {
        if (galleryMenuOpenRef.current) {
          setGalleryMenuOpen(false);
        } else {
          setGalleryMenuOpen(false);
          setGalleryOpen(false);
          setGalleryPicked("");
          setGalleryScrolled(false);
        }
        return true;
      }
      if (quickThrowRef.current) {
        cancelGrabHold();
        setQuickThrow(false);
        setGesture(false);
        return true;
      }
      if (showGrabbedRef.current) {
        setShowGrabbed(false);
        return true;
      }
      return false;
    };
    window.AirThrowAndroid?.ready();
    return () => {
      delete window.airthrowShare;
      delete window.airthrowShareBatch;
      delete window.airthrowOpenGallery;
      delete window.airthrowGalleryPermission;
      delete window.airthrowHandleBack;
    };
  }, []);
  useEffect(() => {
    const file = files[0];
    if (gestureType !== "grab" || !file) {
      setGrabPreview("");
      return;
    }
    if (file.preview) {
      setGrabPreview(file.preview);
      return;
    }
    if (file instanceof Blob && file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      setGrabPreview(url);
      return () => URL.revokeObjectURL(url);
    }
    setGrabPreview("");
  }, [files, gestureType]);
  const sendTo = async (id) => {
    if (!filesRef.current.length) {
      setNotice("Choose a file first.");
      return;
    }
    try {
      await engine.current.send(id, filesRef.current);
      setGesture(false);
      setQuickThrow(false);
      if (quickThrow) setPage("Activity");
      else
        requestAnimationFrame(() =>
          document
            .querySelector(".activity")
            ?.scrollIntoView({ block: "nearest" }),
        );
      setNotice("Transfer request sent.");
    } catch (e) {
      setNotice(e.message);
    }
  };
  useEffect(() => {
    if (!gesture) return;
    let cleanup,
      disposed = false;
    if (!quickThrow)
      document
        .querySelector(".devices-title")
        ?.scrollIntoView({ block: "center" });
    const pause = () => {
      if (document.hidden) {
        setGesture(false);
        setQuickThrow(false);
      }
    };
    document.addEventListener("visibilitychange", pause);
    startTracking(
      video.current,
      (result) => {
        setTracking(result);
        if (result.handoff && gestureType === "grab") {
          grabPhoto();
          return;
        }
        if (result.throw && result.point) {
          const x = result.point.x * innerWidth,
            y = result.point.y * innerHeight;
          const target =
            document.elementFromPoint(x, y)?.closest("[data-device]") ||
            [...document.querySelectorAll("[data-device]")].find((card) => {
              const box = card.getBoundingClientRect();
              return (
                x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
              );
            });
          if (
            target &&
            onlineRef.current.some((d) => d.id === target.dataset.device)
          ) {
            sendTo(target.dataset.device);
            setGesture(false);
          } else setNotice("Release over an online device target.");
        }
      },
      sensitivity,
      gestureType,
    )
      .then((fn) => {
        if (disposed) fn();
        else cleanup = fn;
      })
      .catch((e) => {
        if (!disposed) {
          setNotice("Camera unavailable: " + e.message);
          setTracking({ state: "Camera unavailable: " + e.message });
          setGesture(false);
        }
      });
    return () => {
      disposed = true;
      cleanup?.();
      document.removeEventListener("visibilitychange", pause);
    };
  }, [gesture, sensitivity, quickThrow, gestureType]);
  useEffect(() => {
    window.airthrow?.settings().then((s) => {
      setTray(s.tray);
      setLogin(s.login);
      setSavePath(s.savePath);
    });
    window.airthrow?.onPause((all) => {
      setGesture(false);
      if (all) stopCatch();
    });
    window.airthrow?.onFiles((list) => {
      addNativeFiles(list);
      setShowGrabbed(false);
      setQuickThrow(true);
      setGestureType("grab");
      setGesture(true);
      setTracking({ state: "Starting camera…" });
    });
  }, []);
  const devices = trusted.map((d) => ({
      ...d,
      ...online.find((x) => x.id === d.id),
      name: d.alias || online.find((x) => x.id === d.id)?.name || d.name,
      online: online.some((x) => x.id === d.id),
    })),
    total = files.reduce((a, f) => a + f.size, 0);
  const changeHost = (address, knownId = "") => {
    try {
      const url = new URL(
        address.includes("://") ? address : "http://" + address,
      );
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        throw Error("Enter the local server address");
      const pair = url.searchParams.get("pair");
      if (pair) setCode(pair);
      const id = url.searchParams.get("hostId") || knownId;
      setRemoteId(id);
      save("air-remote-id", id);
      setDesktopHost(url.origin);
      setHostAddress(url.origin);
      save("air-remote-host", url.origin);
      setInvite(null);
      setQr("");
      if (url.origin !== desktopHost || id !== remoteId) setConnected(false);
    } catch (e) {
      setNotice(e.message);
    }
  };
  useEffect(() => {
    if (!window.airthrow) return;
    const discover = () =>
      window.airthrow
        .discoverHosts()
        .then((hosts) => {
          setDiscoveredHosts(hosts);
          const matched = hosts.find((h) => h.id === remoteId);
          if (matched && matched.address !== desktopHost)
            changeHost(matched.address, matched.id);
        })
        .catch(() => {});
    discover();
    const timer = setInterval(discover, 5000);
    return () => clearInterval(timer);
  }, [desktopHost, remoteId]);
  const openPair = () => {
    setModal("pair");
    setInvite(null);
    setQr("");
  };
  useEffect(() => {
    if (modal === "pair" && connected && !invite)
      sendMessage({ type: "invite" });
  }, [modal, connected, invite]);
  const remove = (id) => {
    setTrusted((old) => {
      const next = old.filter((d) => d.id !== id);
      save("air-trusted", next);
      return next;
    });
    sendMessage({ type: "remove", target: id });
    if (selected === id) setSelected("");
  };
  const renameDevice = () => {
    if (!rename?.name.trim()) return;
    setTrusted((old) => {
      const next = old.map((d) =>
        d.id === rename.id ? { ...d, alias: rename.name.trim() } : d,
      );
      save("air-trusted", next);
      return next;
    });
    setRename(null);
  };
  const nav = [
    ["Send files", Send],
    ["My devices", Monitor],
    ["Activity", History],
    ["Settings", Settings],
  ];
  const androidGrab =
    !!window.AirThrowAndroid && quickThrow && gestureType === "grab";
  const galleryLoading =
    galleryState === "loading" || galleryState === "requesting";
  const trackingState = tracking?.state || "";
  const grabCameraError = trackingState.startsWith("Camera unavailable");
  const grabPrimed = /Close your fist/i.test(trackingState);
  const catchFxPhase =
    catchEffect === "throw" || catchEffect === "caught"
      ? catchEffect
      : /Fist detected|Open your palm to catch/i.test(trackingState)
        ? "fist"
        : "idle";
  const catchFxLabel =
    catchEffect === "throw"
      ? "Throw!"
      : catchEffect === "caught"
        ? "Caught!"
        : catchFxPhase === "fist"
          ? "Open your palm!"
          : handoffView.offers.length
            ? "Fist → open palm"
            : "Camera ready";
  const grabInstruction = grabCameraError
    ? "Camera unavailable"
    : grabPrimed
      ? "Close your fist"
      : "Open your palm";
  const grabErrorText = grabCameraError
    ? trackingState.replace(/^Camera unavailable:\s*/, "")
    : "";
  return (
    <div className="app">
      <aside>
        <div className="brand">
          <div className="brand-icon">
            <ArrowUpRight size={29} strokeWidth={3} />
          </div>
          <span>
            airthrow<span className="brand-dot">.</span>
          </span>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(([label, Icon]) => (
            <button
              key={label}
              aria-current={page === label ? "page" : undefined}
              className={page === label ? "nav active" : "nav"}
              onClick={() => {
                setPage(label);
                setGesture(false);
              }}
            >
              <Icon size={20} />
              {label}
              {page === label && <ArrowRight size={16} />}
            </button>
          ))}
        </nav>
        <div className="aside-bottom">
          <div className="local-card">
            <div className="status">
              <span className={"dot " + (connected ? "green" : "")} />
              {connected
                ? androidShareHost
                  ? "Hosting on this phone"
                  : "Network online"
                : "Reconnecting"}
            </div>
            <span>
              {androidShareHost ? androidShareHost : "Local network · Private"}
            </span>
          </div>
          <button className="nav theme" onClick={() => setDark(!dark)}>
            {dark ? <Sun size={20} /> : <Moon size={20} />}{" "}
            {dark ? "Light mode" : "Dark mode"}
          </button>
          <div className="profile">
            <span className="avatar">
              <Monitor size={21} />
            </span>
            <div>
              <strong>{name}</strong>
              <small>This device</small>
            </div>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <div className="breadcrumbs">
            Workspace <span>/</span> <b>{page}</b>
          </div>
          <button className="btn compact" onClick={openPair}>
            <Plus size={19} /> Connect a device
          </button>
        </header>
        <div className="content">
          {window.airthrow && !setupDone && page === "Send files" && (
            <section className="setup-card">
              <div>
                <strong>Set up AirThrow once</strong>
                <p>
                  Allow the camera now, and keep receiving when the window is
                  closed.
                </p>
                <label className="setup-check">
                  <input
                    type="checkbox"
                    checked={setupLogin}
                    onChange={(event) => setSetupLogin(event.target.checked)}
                  />{" "}
                  Start at login
                </label>
              </div>
              <button className="btn yellow" onClick={completeSetup}>
                Enable access
              </button>
              <button
                className="text-btn"
                onClick={() => {
                  setSetupDone(true);
                  save("air-desktop-setup", true);
                }}
              >
                Later
              </button>
            </section>
          )}
          {handoffView.outgoing && (
            <section className="handoff-banner" role="status">
              <div className="hand-icon">
                <Hand />
              </div>
              <div>
                <strong>Photo in your hand</strong>
                <p>
                  {handoffView.outgoing.name} · Open your fist near the
                  receiving device.
                </p>
                <small>
                  Expires in{" "}
                  {Math.max(
                    0,
                    Math.ceil((handoffView.outgoing.expires - now) / 1000),
                  )}
                  s
                </small>
              </div>
              <button
                className="btn compact"
                onClick={() => handoffRef.current.cancel()}
              >
                Release / cancel
              </button>
            </section>
          )}
          {!catchMode && handoffView.offers.length > 0 && (
            <section className="handoff-banner incoming" role="status">
              <div className="hand-icon">
                <Hand />
              </div>
              <div>
                <strong>Photo waiting to be caught</strong>
                {handoffView.offers.map((offer) => (
                  <p key={offer.token}>
                    {offer.name} · {format(offer.size)}
                  </p>
                ))}
                <small>
                  Expires in{" "}
                  {Math.max(
                    0,
                    Math.ceil(
                      (Math.min(
                        ...handoffView.offers.map((offer) => offer.expires),
                      ) -
                        now) /
                        1000,
                    ),
                  )}
                  s
                </small>
              </div>
              <div className="handoff-actions">
                {handoffView.offers.map((offer) => (
                  <button
                    key={offer.token}
                    className="btn yellow compact"
                    onClick={() => catchOffer(offer.peer, offer.token)}
                  >
                    <Hand size={16} /> Catch
                    {handoffView.offers.length > 1 ? " " + offer.name : ""}
                  </button>
                ))}
                <button className="btn compact" onClick={startCatch}>
                  Catch with gesture
                </button>
              </div>
            </section>
          )}
          {page === "Send files" && (
            <>
              <section className="intro">
                <div>
                  <div className="eyebrow">
                    <span className={"dot " + (connected ? "green" : "")} />{" "}
                    {connected ? "LOCAL SHARING" : "SIGNALING OFFLINE"}
                  </div>
                  <h1>
                    Ready, set,
                    <br />
                    <em>throw.</em>
                    <span className="heading-arrow">↗</span>
                  </h1>
                  <p>Share files with your devices in a whole new way.</p>
                </div>
                <div className="gesture-promo">
                  <div className="hand-icon">
                    <Hand size={43} strokeWidth={1.8} />
                    <span>✦</span>
                  </div>
                  <div>
                    <strong>Hands-free magic.</strong>
                    <small>Grab it. Throw it. It's there.</small>
                  </div>
                  <button
                    className="btn black"
                    onClick={() => {
                      if (!navigator.mediaDevices?.getUserMedia) {
                        setNotice(
                          "Camera mode requires a secure origin or the desktop app.",
                        );
                        return;
                      }
                      if (!files.length) {
                        setNotice(
                          "Choose a file before starting gesture mode.",
                        );
                        return;
                      }
                      setGestureType("pinch");
                      setGesture(!gesture);
                      setTracking({ state: "Starting camera…" });
                    }}
                  >
                    {gesture ? <CameraOff size={17} /> : <Camera size={17} />}{" "}
                    {gesture ? "Stop gesture" : "Gesture mode"}{" "}
                    <ArrowUpRight size={17} />
                  </button>
                  <button
                    className="btn yellow"
                    disabled={!files.length}
                    onClick={() => {
                      stopCatch();
                      setGestureType("grab");
                      setShowGrabbed(false);
                      setQuickThrow(true);
                      setGesture(true);
                      setTracking({ state: "Show an open palm" });
                    }}
                  >
                    <Hand size={17} /> Grab & carry
                  </button>
                  <button
                    className="btn"
                    onClick={catchMode ? stopCatch : startCatch}
                  >
                    {catchMode ? "Stop catch mode" : "Catch a photo"}
                  </button>
                </div>
              </section>
              <div className="section-title">
                <h2>
                  <span>01</span> Choose your files
                </h2>
                <span className="minor">Everything stays local</span>
              </div>
              <section
                className={"dropzone " + (drag ? "drag" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  addFiles(e.dataTransfer.files);
                }}
              >
                <div className="folder-icon">
                  <FolderUp size={39} strokeWidth={1.8} />
                </div>
                <div className="droptext">
                  <h3>Drop files here</h3>
                  <p>Photos, videos, documents — any file type.</p>
                </div>
                <button className="btn yellow" onClick={chooseFiles}>
                  <Plus size={20} /> Choose files
                </button>
                {window.AirThrowAndroid && (
                  <button className="btn" onClick={openGallery}>
                    <Images size={19} /> My photos
                  </button>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []);
                    addFiles(picked);
                    e.target.value = "";
                    // On Android, picking photos from the AirThrow file chooser
                    // goes straight to the minimal grab screen so selecting a
                    // photo is the only action needed.
                    if (
                      window.AirThrowAndroid &&
                      picked.length &&
                      picked.every((file) => file.type.startsWith("image/"))
                    ) {
                      stopCatch();
                      setPage("Send files");
                      setGalleryOpen(false);
                      setGalleryPicked("");
                      setShowGrabbed(false);
                      setQuickThrow(true);
                      setGestureType("grab");
                      setGesture(true);
                      setTracking({ state: "Starting camera…" });
                    }
                  }}
                />
              </section>
              {files.length > 0 && !handoffView.outgoing && (
                <div className="file-list">
                  {files.map((f, i) => (
                    <div className="file-row" key={i}>
                      <FilePreview file={f} />
                      <span>{f.name}</span>
                      <small>{format(f.size)}</small>
                      <button
                        className="icon-btn"
                        aria-label={"Remove " + f.name}
                        onClick={() =>
                          setFiles((old) => old.filter((_, n) => n !== i))
                        }
                      >
                        <X size={18} />
                      </button>
                    </div>
                  ))}
                  <div className="file-summary">
                    {files.length} files selected · {format(total)}
                  </div>
                </div>
              )}
              <div className="section-title devices-title">
                <h2>
                  <span>02</span> Choose a device
                </h2>
                <button
                  className="text-btn"
                  onClick={() => setPage("My devices")}
                >
                  Manage devices <ArrowRight size={16} />
                </button>
              </div>
              <section className="device-grid">
                {devices.map((d) => (
                  <button
                    key={d.id}
                    data-device={d.id}
                    aria-pressed={selected === d.id}
                    disabled={!d.online}
                    className={"device " + (selected === d.id ? "chosen" : "")}
                    onClick={() => setSelected(d.id)}
                  >
                    <span className="device-icon">
                      {d.platform === "Android" ? (
                        <Smartphone size={29} />
                      ) : (
                        <Monitor size={29} />
                      )}
                    </span>
                    <strong>{d.name}</strong>
                    <small>{d.platform}</small>
                    <span className="device-state">
                      <span className={"dot " + (d.online ? "green" : "")} />
                      {d.online ? "Online" : "Offline"}
                    </span>
                  </button>
                ))}
                <button className="device add-device" onClick={openPair}>
                  <span className="device-icon">
                    <Plus size={29} />
                  </span>
                  <strong>Connect a device</strong>
                  <small>Pair securely with a code</small>
                </button>
                {!devices.length && (
                  <div className="empty-device">
                    <Link size={25} />
                    <strong>Your devices will show up here.</strong>
                    <p>
                      Connect another device on the same Wi-Fi to start sharing.
                    </p>
                  </div>
                )}
              </section>
              <div className="sendbar">
                <div>
                  <ShieldCheck size={20} />
                  <span>Direct, encrypted file transfers</span>
                </div>
                <button
                  className="btn yellow send-btn"
                  disabled={
                    !files.length ||
                    !devices.some((d) => d.id === selected && d.online)
                  }
                  onClick={() => sendTo(selected)}
                >
                  Send files <ArrowRight size={20} />
                </button>
              </div>
              {gesture && !quickThrow && (
                <div
                  className={
                    "camera-panel" +
                    (window.AirThrowAndroid ? " hide-camera-preview" : "")
                  }
                >
                  <div className="section-title">
                    <h2>
                      <Camera size={20} /> Gesture mode
                    </h2>
                    <button
                      className="icon-btn"
                      aria-label="Stop camera"
                      onClick={() => setGesture(false)}
                    >
                      <X />
                    </button>
                  </div>
                  <video ref={video} muted playsInline />
                  <p>{tracking.state}</p>
                  <small>
                    Pinch, move toward a device card, then release. Camera stays
                    on this device.
                  </small>
                </div>
              )}
              {gesture && tracking.grabbed && (
                <div
                  className="floating-file"
                  style={{
                    left: tracking.point.x * 100 + "%",
                    top: tracking.point.y * 100 + "%",
                  }}
                >
                  <File size={18} />
                  {files[0]?.name}
                </div>
              )}
            </>
          )}
          {page === "My devices" && (
            <>
              <h1 className="page-title">My devices.</h1>
              <p>Manage devices you have paired with AirThrow.</p>
              {devices.map((d) => (
                <div className="manage-row" key={d.id}>
                  <div className="device-icon">
                    <Monitor />
                  </div>
                  <div>
                    <strong>{d.name}</strong>
                    <p>
                      {d.platform} · {d.online ? "Online" : "Offline"}
                    </p>
                  </div>
                  <button
                    className="btn compact"
                    onClick={() => setRename({ id: d.id, name: d.name })}
                  >
                    Rename
                  </button>
                  <button
                    className="btn compact"
                    onClick={() => {
                      setSelected(d.id);
                      setPage("Send files");
                    }}
                    disabled={!d.online}
                  >
                    Send
                  </button>
                  <button className="btn compact" onClick={() => remove(d.id)}>
                    <Trash2 size={18} /> Remove
                  </button>
                </div>
              ))}
              {!devices.length && (
                <div className="empty">
                  <Monitor size={36} />
                  <h3>No paired devices yet</h3>
                  <button className="btn yellow" onClick={openPair}>
                    Connect a device <Plus />
                  </button>
                </div>
              )}
            </>
          )}
          {page === "Settings" && (
            <>
              <h1 className="page-title">Settings.</h1>
              <div className="settings-card">
                <h2>Device & appearance</h2>
                <label>
                  Device name
                  <input
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      save("air-name", e.target.value);
                    }}
                    onBlur={() => ws.current?.close()}
                  />
                </label>
                <label className="toggle">
                  Dark theme
                  <input
                    type="checkbox"
                    checked={dark}
                    onChange={(e) => setDark(e.target.checked)}
                  />
                </label>
                <h2>Gesture recognition</h2>
                <label>
                  Pinch sensitivity <b>{sensitivity}%</b>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={sensitivity}
                    onChange={(e) => setSensitivity(+e.target.value)}
                  />
                </label>
                <p>
                  Camera is activated only in gesture mode. Lighting and camera
                  quality affect tracking.
                </p>
                {window.airthrow && (
                  <>
                    <h2>Desktop behavior</h2>
                    <p>
                      Use Ctrl/Command + Shift + T from any app to choose files.
                      Close the window to keep listening in the tray.
                    </p>
                    <label className="toggle">
                      Close to system tray
                      <input
                        type="checkbox"
                        checked={tray}
                        onChange={(e) => {
                          setTray(e.target.checked);
                          window.airthrow.setSetting("tray", e.target.checked);
                        }}
                      />
                    </label>
                    <label className="toggle">
                      Start at login
                      <input
                        type="checkbox"
                        checked={login}
                        onChange={(e) => {
                          setLogin(e.target.checked);
                          window.airthrow.setSetting("login", e.target.checked);
                        }}
                      />
                    </label>
                  </>
                )}
                {window.airthrow && (
                  <>
                    <h2>Save location</h2>
                    <p>{savePath}</p>
                    <button
                      className="btn compact"
                      onClick={() =>
                        window.airthrow.chooseSaveLocation().then(setSavePath)
                      }
                    >
                      Choose folder
                    </button>
                  </>
                )}
                <h2>Incoming files</h2>
                <label className="toggle">
                  Automatically accept from paired devices
                  <input
                    type="checkbox"
                    checked={autoAccept}
                    onChange={(e) => {
                      setAutoAccept(e.target.checked);
                      save("air-auto-accept", e.target.checked);
                    }}
                  />
                </label>
                <p>
                  Enable once to receive from trusted devices while AirThrow
                  runs in the background. New devices must still be paired and
                  confirmed.
                </p>
                <label className="toggle">
                  Transfer notifications
                  <input
                    type="checkbox"
                    checked={notifications}
                    onChange={(e) => {
                      setNotifications(e.target.checked);
                      save("air-notifications", e.target.checked);
                    }}
                  />
                </label>
                <h2>Privacy</h2>
                <p>
                  Transfers use encrypted WebRTC data channels. Camera frames
                  are processed locally.
                </p>
              </div>
            </>
          )}
          {(page === "Activity" || page === "Send files") && (
            <section className="activity">
              <div className="section-title">
                <h2>
                  {page === "Activity"
                    ? "Transfer activity"
                    : "Recent activity"}
                </h2>
                {page !== "Activity" && (
                  <button
                    className="text-btn"
                    onClick={() => setPage("Activity")}
                  >
                    View all <ArrowRight size={16} />
                  </button>
                )}
              </div>
              {jobs.length === 0 ? (
                <div className="activity-empty">
                  <span>
                    <History size={22} />
                  </span>
                  <div>
                    <strong>No transfers yet</strong>
                    <small>
                      Your sent and received files will appear here.
                    </small>
                  </div>
                </div>
              ) : (
                jobs.slice(0, page === "Activity" ? 100 : 3).map((j) => (
                  <div className="job" key={j.id}>
                    <div className="job-icon">
                      {j.direction === "Sent" ? (
                        <ArrowUpRight />
                      ) : (
                        <ArrowDownLeft />
                      )}
                    </div>
                    <div className="job-main">
                      <strong>{j.name}</strong>
                      <small>
                        {j.direction} · {format(j.size)} · {j.status}
                        {active(j.status) && j.started && j.done > 0
                          ? " · " +
                            format(
                              j.done /
                                Math.max(1, (Date.now() - j.started) / 1000),
                            ) +
                            "/s"
                          : ""}
                      </small>
                      {j.files?.length > 1 && (
                        <ul className="job-file-list">
                          {j.files.map((f, index) => (
                            <li key={index}>
                              {f.name} · {format(f.size)}
                            </li>
                          ))}
                        </ul>
                      )}
                      {j.receipts
                        ?.filter((receipt) => receipt.location || receipt.id)
                        .map((receipt, index) => (
                          <button
                            key={index}
                            className="text-btn"
                            onClick={() => {
                              if (window.airthrow)
                                window.airthrow.revealReceived(
                                  receipt.location,
                                );
                              else
                                window.AirThrowAndroid?.openReceived(
                                  receipt.id,
                                );
                            }}
                          >
                            {receipt.preview && (
                              <img
                                className="receipt-preview"
                                src={receipt.preview}
                                alt=""
                              />
                            )}
                            Open {receipt.name}
                          </button>
                        ))}
                      {j.createdAt && (
                        <small>{new Date(j.createdAt).toLocaleString()}</small>
                      )}
                      {active(j.status) && (
                        <progress max={j.size || 1} value={j.done} />
                      )}
                    </div>
                    {active(j.status) && (
                      <button
                        className="btn compact"
                        onClick={() => engine.current.cancel(j.id)}
                      >
                        Cancel
                      </button>
                    )}
                    {j.status === "Completed" && <Check size={20} />}{" "}
                    {!active(j.status) &&
                      j.status !== "Completed" &&
                      j.direction === "Sent" && (
                        <button
                          className="btn compact"
                          disabled={!engine.current.canRetry(j.id)}
                          onClick={() =>
                            engine.current
                              .retry(j.id)
                              .catch((e) => setNotice(e.message))
                          }
                        >
                          Retry
                        </button>
                      )}
                  </div>
                ))
              )}
            </section>
          )}
          <footer>
            <span>
              <ShieldCheck size={16} /> Your files. Your network.
            </span>
            <span>AirThrow v0.1.4</span>
          </footer>
        </div>
      </main>
      {galleryOpen && window.AirThrowAndroid && (
        <div className="overlay gallery-overlay">
          <section
            className="gallery-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Choose a photo"
          >
            <header
              className={
                "gallery-appbar" + (galleryScrolled ? " scrolled" : "")
              }
            >
              <button
                type="button"
                className="gallery-icon-btn"
                aria-label="Close photo gallery"
                onClick={closeGallery}
              >
                <ArrowLeft size={24} aria-hidden="true" />
              </button>
              <div className="gallery-titles">
                <h2>Gallery</h2>
                <p>
                  {galleryLoading && !galleryPhotos.length
                    ? galleryState === "requesting"
                      ? "Waiting for photo access…"
                      : "Loading your photos…"
                    : galleryPhotos.length
                      ? `${formatPhotoCount(galleryPhotos.length)} · Tap a photo to grab`
                      : galleryState === "permission" ||
                          galleryState === "denied"
                        ? "Photo access needed"
                        : "Your recent photos"}
                </p>
              </div>
              <button
                type="button"
                className="gallery-icon-btn"
                aria-label="Gallery options"
                aria-haspopup="menu"
                aria-expanded={galleryMenuOpen}
                onClick={() => setGalleryMenuOpen((open) => !open)}
              >
                <MoreVertical size={24} aria-hidden="true" />
              </button>
            </header>
            {galleryMenuOpen && (
              <>
                <div
                  className="gallery-menu-scrim"
                  aria-hidden="true"
                  onClick={() => setGalleryMenuOpen(false)}
                />
                <div
                  className="gallery-menu"
                  role="menu"
                  aria-label="Gallery options"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="gallery-menu-item"
                    onClick={() => {
                      setGalleryMenuOpen(false);
                      loadGallery();
                    }}
                  >
                    <RefreshCw size={20} aria-hidden="true" /> Refresh
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="gallery-menu-item"
                    onClick={() => {
                      closeGallery();
                      fileInput.current?.click();
                    }}
                  >
                    <FolderOpen size={20} aria-hidden="true" /> Use system
                    picker
                  </button>
                </div>
              </>
            )}
            {galleryLoading && !galleryPhotos.length ? (
              <div
                className="gallery-scroll gallery-scroll-loading"
                aria-busy="true"
              >
                <span className="gallery-sr" role="status">
                  Loading your photos…
                </span>
                <div className="gallery-skeleton" aria-hidden="true">
                  <span className="gallery-skel-head" />
                  <div className="gallery-skel-grid">
                    {Array.from({ length: 32 }, (_, index) => (
                      <span className="gallery-skel-tile" key={index} />
                    ))}
                  </div>
                </div>
              </div>
            ) : galleryState === "permission" ||
              galleryState === "denied" ? (
              <div className="gallery-scroll gallery-scroll-state">
                <div className="gallery-state">
                  <span className="gallery-state-icon" aria-hidden="true">
                    <Images size={32} />
                  </span>
                  <h3>
                    {galleryState === "denied"
                      ? "Photo access is off"
                      : "Allow access to your photos"}
                  </h3>
                  <p>
                    {galleryState === "denied"
                      ? "Turn on photo access in phone settings so your gallery appears here."
                      : "AirThrow shows your recent photos here. Tap a photo to open the grab screen — no sharing steps."}
                  </p>
                  <div className="gallery-actions">
                    <button
                      type="button"
                      className="gallery-btn gallery-btn-primary"
                      onClick={
                        galleryState === "denied"
                          ? () => window.AirThrowAndroid?.openAppSettings?.()
                          : requestGalleryPermission
                      }
                    >
                      {galleryState === "denied"
                        ? "Open phone settings"
                        : "Allow access"}
                    </button>
                    <button
                      type="button"
                      className="gallery-btn gallery-btn-text"
                      onClick={() => {
                        closeGallery();
                        fileInput.current?.click();
                      }}
                    >
                      Use system picker
                    </button>
                  </div>
                </div>
              </div>
            ) : galleryState === "error" ||
              galleryState === "unavailable" ? (
              <div className="gallery-scroll gallery-scroll-state">
                <div className="gallery-state">
                  <span className="gallery-state-icon" aria-hidden="true">
                    <Images size={32} />
                  </span>
                  <h3>Couldn't load photos</h3>
                  <p>
                    {galleryError ||
                      "Something went wrong while opening your gallery."}
                  </p>
                  <div className="gallery-actions">
                    <button
                      type="button"
                      className="gallery-btn gallery-btn-primary"
                      onClick={loadGallery}
                    >
                      Try again
                    </button>
                    <button
                      type="button"
                      className="gallery-btn gallery-btn-text"
                      onClick={() => {
                        closeGallery();
                        fileInput.current?.click();
                      }}
                    >
                      Use system picker
                    </button>
                  </div>
                </div>
              </div>
            ) : galleryPhotos.length === 0 ? (
              <div className="gallery-scroll gallery-scroll-state">
                <div className="gallery-state">
                  <span className="gallery-state-icon" aria-hidden="true">
                    <Images size={32} />
                  </span>
                  <h3>No photos yet</h3>
                  <p>
                    {galleryError ||
                      "Photos you take or save will appear here. You can also pick one from your device."}
                  </p>
                  <div className="gallery-actions">
                    <button
                      type="button"
                      className="gallery-btn gallery-btn-primary"
                      onClick={() => {
                        closeGallery();
                        fileInput.current?.click();
                      }}
                    >
                      Use system picker
                    </button>
                    <button
                      type="button"
                      className="gallery-btn gallery-btn-text"
                      onClick={loadGallery}
                    >
                      Refresh
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="gallery-scroll" onScroll={onGalleryScroll}>
                {groupGalleryPhotos(galleryPhotos).map((group) => (
                  <section className="gallery-day" key={group.key}>
                    <h3 className="gallery-day-head">{group.label}</h3>
                    <div className="gallery-grid">
                      {group.photos.map((photo, index) => {
                        const picked = galleryPicked === photo.uri;
                        const source = photo.thumbUrl || photo.preview || "";
                        return (
                          <button
                            type="button"
                            key={photo.uri || `${group.key}-${index}`}
                            className={
                              "gallery-thumb" + (picked ? " picked" : "")
                            }
                            onClick={() => pickGalleryPhoto(photo)}
                            aria-label={"Select " + (photo.name || "photo")}
                            aria-busy={picked || undefined}
                          >
                            <File
                              className="gallery-thumb-fallback"
                              size={22}
                              aria-hidden="true"
                            />
                            {source && (
                              <img
                                src={source}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                draggable={false}
                                onError={(event) => {
                                  event.currentTarget.style.display = "none";
                                }}
                              />
                            )}
                            {picked && (
                              <span
                                className="gallery-picked"
                                aria-hidden="true"
                              >
                                <span className="gallery-spinner" />
                                Opening…
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
                {galleryError && (
                  <p className="gallery-inline-error" role="status">
                    {galleryError}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {quickThrow && androidGrab && (
        <div className="overlay grab-overlay">
          <section
            className="grab-stage"
            role="dialog"
            aria-label="Quick throw"
          >
            <button
              className="close icon-btn grab-close"
              aria-label="Close quick throw"
              onClick={() => {
                cancelGrabHold();
                setQuickThrow(false);
                setGesture(false);
              }}
            >
              <X />
            </button>
            <div
              className="grab-photo-wrap"
              onContextMenu={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                if (event.isPrimary === false) return;
                cancelGrabHold();
                holdTimer.current = setTimeout(() => {
                  holdTimer.current = null;
                  grabPhoto();
                }, 650);
              }}
              onPointerUp={cancelGrabHold}
              onPointerLeave={cancelGrabHold}
              onPointerCancel={cancelGrabHold}
            >
              {grabPreview ? (
                <img
                  className="grab-stage-photo"
                  src={grabPreview}
                  alt={files[0]?.name || "Selected photo"}
                  draggable={false}
                />
              ) : (
                <div className="grab-stage-file">
                  <File size={72} />
                  <strong>{files[0]?.name}</strong>
                </div>
              )}
            </div>
            {gesture && (
              <video
                className="quick-video grab-preview-hidden"
                ref={video}
                muted
                playsInline
              />
            )}
            {!grabCameraError && (
              <GestureFx
                phase={handoffView.outgoing ? "throw" : grabPrimed ? "fist" : "idle"}
                preview={grabPreview}
                label={
                  handoffView.outgoing
                    ? "Throw!"
                    : grabPrimed
                      ? "Fist locked!"
                      : "Open palm to camera"
                }
                compact
              />
            )}
            <div
              className={"grab-instructions" + (grabPrimed ? " primed" : "")}
              role="status"
              aria-live="polite"
            >
              <strong>{grabInstruction}</strong>
              {grabCameraError && (
                <>
                  <small>
                    {grabErrorText}. Hold the photo to grab without gesture.
                  </small>
                  <button
                    className="btn compact"
                    onClick={() => {
                      setGesture(true);
                      setTracking({ state: "Starting camera…" });
                    }}
                  >
                    Try camera again
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
      {quickThrow && !androidGrab && (
        <div className="overlay quick-throw-overlay">
          <section
            className="modal quick-throw"
            role="dialog"
            aria-label="Quick throw"
          >
            <button
              className="close icon-btn"
              aria-label="Close quick throw"
              onClick={() => {
                setQuickThrow(false);
                setGesture(false);
              }}
            >
              <X />
            </button>
            <h2>Quick throw.</h2>
            <p>
              {files.length} selected · {format(total)}.{" "}
              {gestureType === "grab"
                ? "Show an open palm, close your fist, then go to the receiving device."
                : "Pinch and release over a paired device."}
            </p>
            {grabPreview && (
              <img
                className="grab-photo"
                src={grabPreview}
                alt={files[0]?.name || "Selected photo"}
              />
            )}
            {files.map((file, index) => (
              <div className="file-row" key={index}>
                <FilePreview file={file} />
                <span>{file.name}</span>
                <small>{format(file.size)}</small>
              </div>
            ))}
            {gesture && (
              <video className="quick-video" ref={video} muted playsInline />
            )}
            <p role="status">
              {gesture
                ? tracking.state
                : "Camera paused. You can send with a button."}
            </p>
            {gestureType === "grab" && (
              <button className="btn yellow full" onClick={grabPhoto}>
                <Hand size={18} /> Grab file now
              </button>
            )}
            <div className="quick-targets">
              {devices
                .filter((d) => d.online)
                .map((d) => (
                  <button
                    className="device"
                    data-device={d.id}
                    key={d.id}
                    onClick={() => sendTo(d.id)}
                  >
                    <Monitor />
                    <strong>{d.name}</strong>
                    <small>Tap or throw to send</small>
                  </button>
                ))}
            </div>
            {!devices.some((d) => d.online) && (
              <p>
                No paired device online. Keep both devices connected to the same
                AirThrow host.
              </p>
            )}
            <button
              className="btn compact"
              onClick={() => {
                setGesture(!gesture);
                setTracking({ state: "Starting camera…" });
              }}
            >
              {gesture ? "Pause camera" : "Start camera"}
            </button>
          </section>
        </div>
      )}
      {window.AirThrowAndroid &&
        showGrabbed &&
        handoffView.outgoing &&
        !quickThrow && (
          <div className="overlay grab-overlay">
            <section
              className="grab-stage grabbed-stage"
              role="dialog"
              aria-label="Photo grabbed"
            >
              <button
                className="close icon-btn grab-close"
                aria-label="Hide grabbed photo"
                onClick={() => setShowGrabbed(false)}
              >
                <X />
              </button>
              <div className="grab-photo-wrap">
                {grabPreview ? (
                  <img
                    className="grab-stage-photo"
                    src={grabPreview}
                    alt={files[0]?.name || "Grabbed photo"}
                    draggable={false}
                  />
                ) : (
                  <div className="grab-stage-file">
                    <File size={72} />
                    <strong>{files[0]?.name}</strong>
                  </div>
                )}
              </div>
              <div className="grab-success" role="status">
                <strong>
                  <Check size={22} /> Photo grabbed!
                </strong>
                <GestureFx
                  phase="throw"
                  preview={grabPreview}
                  label="Thrown to device!"
                  compact
                />
                <p>Open your fist near the receiving device.</p>
                <small>
                  Expires in{" "}
                  {Math.max(
                    0,
                    Math.ceil((handoffView.outgoing.expires - now) / 1000),
                  )}
                  s
                </small>
              </div>
              <button
                className="btn compact grabbed-cancel"
                onClick={() => handoffRef.current.cancel()}
              >
                Cancel grab
              </button>
            </section>
          </div>
        )}
      {catchMode && (
        <div className="overlay">
          <section
            className="modal catch-panel"
            role="dialog"
            aria-label="Catch mode"
          >
            <button
              className="close icon-btn"
              onClick={stopCatch}
              aria-label="Close catch mode"
            >
              <X />
            </button>
            <h2>Ready to catch.</h2>
            <p>
              Grab a file on another paired device. Show a closed fist to this
              camera, then open your palm.
            </p>
            {!window.AirThrowAndroid && (
              <video
                className="quick-video"
                ref={catchVideo}
                muted
                playsInline
              />
            )}
            <GestureFx
              phase={catchFxPhase}
              preview={arrival?.receipts?.[0]?.preview || ""}
              label={catchFxLabel}
            />
            <p role="status">
              {handoffView.offers.length
                ? tracking.state
                : "Waiting for a grabbed file…"}
            </p>
            {handoffView.offers.map((offer) => (
              <div className="file-row" key={offer.token}>
                <File />
                <span>{offer.name}</span>
                <button
                  className="btn yellow compact"
                  onClick={() => catchOffer(offer.peer, offer.token)}
                >
                  Catch
                </button>
              </div>
            ))}
            {window.AirThrowAndroid && (
              <>
                <p>
                  Keep Catch mode enabled to catch from the home screen or
                  another app. Allow “Display over other apps” so the caught
                  photo opens automatically on screen.
                </p>
                <button
                  className="btn"
                  onClick={() => window.AirThrowAndroid.enablePhotoOverlay()}
                >
                  {window.AirThrowAndroid.hasOverlayPermission?.()
                    ? "Auto-open over apps: On"
                    : "Allow auto-open over apps"}
                </button>
              </>
            )}
            <button className="btn compact" onClick={stopCatch}>
              Stop catch mode
            </button>
          </section>
        </div>
      )}
      {arrival && (
        <div className="overlay arrival-overlay">
          <section
            className="arrival-view"
            role="dialog"
            aria-label="Photo received"
          >
            <button
              className="close icon-btn arrival-close"
              onClick={closeArrival}
              aria-label="Close received photo"
            >
              <X />
            </button>
            <div className="arrival-head">
              <div className="arrival-hands" aria-hidden="true">
                <span className="fist">✊</span>
                <span className="whoosh">✦</span>
                <span className="palm">🖐</span>
              </div>
              <h2>Caught!</h2>
              <p>{arrival.name} · Transfer complete.</p>
            </div>
            {arrival.receipts?.map((receipt, i) => (
              <div className="arrival-media" key={receipt.id || i}>
                <div className="arrival-stage">
                  <span className="arrival-burst" aria-hidden="true" />
                  {receipt.preview ? (
                    <img
                      className="arrival-photo"
                      src={receipt.preview}
                      alt={receipt.name}
                    />
                  ) : (
                    <div className="grab-stage-file">
                      <File size={72} />
                      <strong>{receipt.name}</strong>
                    </div>
                  )}
                </div>
                {(receipt.location || receipt.id) && (
                  <div className="arrival-actions">
                    <button
                      className="btn yellow full"
                      onClick={() => {
                        if (window.airthrow)
                          window.airthrow.revealReceived(receipt.location);
                        else window.AirThrowAndroid?.openReceived(receipt.id);
                      }}
                    >
                      Open {receipt.name}
                    </button>
                  </div>
                )}
              </div>
            ))}
            <div className="arrival-actions">
              <button
                className="btn compact"
                onClick={() => {
                  closeArrival();
                  setPage("Activity");
                }}
              >
                View activity
              </button>
            </div>
          </section>
        </div>
      )}
      {modal && (
        <div className="overlay" onClick={() => setModal("")}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Connect device"
            className="modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close icon-btn"
              aria-label="Close dialog"
              onClick={() => setModal("")}
            >
              <X />
            </button>
            {modal === "pair" ? (
              <>
                <h2>Connect a device.</h2>
                <p>
                  Open AirThrow on another device connected to the same Wi-Fi.
                </p>
                {qr && invite?.expires > now && (
                  <img
                    className="qr"
                    src={qr}
                    alt="Temporary pairing QR code"
                  />
                )}
                <div className="pair-code">
                  {invite
                    ? invite.expires > now
                      ? invite.code
                      : "Expired"
                    : "Generating…"}
                  <button
                    className="icon-btn"
                    aria-label="Copy pairing code"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(invite?.code || "")
                        .then(() => setNotice("Code copied."))
                        .catch(() => setNotice("Copy the code manually."))
                    }
                  >
                    <Copy size={17} />
                  </button>
                </div>
                <small>
                  {invite?.expires > now
                    ? "Expires in " +
                      Math.ceil((invite.expires - now) / 1000) +
                      "s. "
                    : "Generate a fresh pairing code. "}{" "}
                  <button
                    className="text-btn"
                    onClick={() => sendMessage({ type: "invite" })}
                  >
                    Refresh
                  </button>
                </small>
                {(network[0] || desktopHost || androidHost || androidShareHost) && (
                  <p className="address">
                    Server:{" "}
                    {androidShareHost ||
                      androidHost ||
                      desktopHost ||
                      "http://" + network[0] + ":" + (location.port || 5173)}
                  </p>
                )}
                {window.airthrow && (
                  <details className="host-options">
                    <summary>Join another desktop host</summary>
                    <label>
                      Server address or QR link
                      <input
                        value={hostAddress}
                        onChange={(event) => setHostAddress(event.target.value)}
                        placeholder="http://192.168.1.5:5173"
                      />
                    </label>
                    <button
                      className="btn compact"
                      disabled={!hostAddress.trim()}
                      onClick={() => changeHost(hostAddress)}
                    >
                      Use host
                    </button>
                    <button
                      className="text-btn"
                      onClick={() => {
                        setDesktopHost("");
                        setHostAddress("");
                        setRemoteId("");
                        save("air-remote-host", "");
                        save("air-remote-id", "");
                        setInvite(null);
                        setQr("");
                      }}
                    >
                      Use this desktop
                    </button>
                    {discoveredHosts.map((host) => (
                      <button
                        key={host.id}
                        className="btn full compact"
                        onClick={() => changeHost(host.address, host.id)}
                      >
                        {host.name} · {host.address}
                      </button>
                    ))}
                  </details>
                )}
                <hr />
                <label>
                  Or enter a pairing code
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Pairing code"
                  />
                </label>
                <button
                  className="btn yellow full"
                  disabled={!code.trim() || !connected}
                  onClick={() => {
                    joinCode.current = code.trim().toUpperCase();
                    sendMessage({ type: "join", code: joinCode.current });
                  }}
                >
                  Pair device <ArrowRight />
                </button>
              </>
            ) : (
              <>
                <h2>Verify device.</h2>
                <p>
                  Match this code with {verification?.device.name} before
                  accepting.
                </p>
                <div className="pair-code verification">
                  {verification?.verify}
                </div>
                <label className="toggle">
                  Allow automatic receiving from paired devices
                  <input
                    type="checkbox"
                    checked={autoAccept}
                    onChange={(e) => {
                      setAutoAccept(e.target.checked);
                      save("air-auto-accept", e.target.checked);
                    }}
                  />
                </label>
                <div className="modal-actions">
                  <button
                    className="btn"
                    onClick={() => {
                      sendMessage({
                        type: "confirm",
                        token: verification.token,
                        accept: false,
                      });
                      setModal("");
                    }}
                  >
                    Decline
                  </button>
                  <button
                    className="btn yellow"
                    onClick={() => {
                      sendMessage({
                        type: "confirm",
                        token: verification.token,
                        accept: true,
                      });
                      setModal("");
                      setNotice("Waiting for the other device to confirm.");
                    }}
                  >
                    Confirm <Check />
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
      {incoming && (
        <div className="overlay">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Incoming file"
            className="modal"
          >
            <h2>Incoming file.</h2>
            <p>
              {devices.find((d) => d.id === incoming.job.peer)?.name ||
                "Paired device"}{" "}
              wants to send you {incoming.job.name} ({format(incoming.job.size)}
              ).
            </p>
            <div className="modal-actions">
              <button
                className="btn"
                onClick={() => {
                  incoming.answer(false);
                  setIncoming(null);
                }}
              >
                Decline
              </button>
              <button
                className="btn yellow"
                onClick={() => {
                  incoming.answer(true);
                  setIncoming(null);
                }}
              >
                Accept <Download />
              </button>
            </div>
          </section>
        </div>
      )}
      {rename && (
        <div className="overlay">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Rename device"
            className="modal"
          >
            <h2>Rename device.</h2>
            <label>
              Device name
              <input
                value={rename.name}
                onChange={(e) => setRename({ ...rename, name: e.target.value })}
              />
            </label>
            <div className="modal-actions">
              <button className="btn" onClick={() => setRename(null)}>
                Cancel
              </button>
              <button className="btn yellow" onClick={renameDevice}>
                Save
              </button>
            </div>
          </section>
        </div>
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
          <button
            className="icon-btn"
            aria-label="Dismiss message"
            onClick={() => setNotice("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
