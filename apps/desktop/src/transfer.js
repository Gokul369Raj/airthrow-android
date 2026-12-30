import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
const CHUNK = 65536;
const CREDIT_WINDOW = 1024 * 1024;
const MAX_BROWSER_BYTES = 512 * 1024 * 1024;
function randomId() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
}
function safeName(name) {
  return name.replace(/[\\/\x00-\x1f]/g, "_").slice(0, 180) || "received-file";
}
async function openSink(file) {
  if (window.airthrow) {
    const id = await window.airthrow.receiveBegin(safeName(file.name));
    return {
      write: (bytes) => window.airthrow.receiveChunk(id, bytes),
      end: (ok) => window.airthrow.receiveEnd(id, ok),
    };
  }
  if (window.AirThrowAndroid) {
    const id = window.AirThrowAndroid.begin(
      safeName(file.name),
      file.type || "application/octet-stream",
    );
    if (!id) throw Error("Cannot create download");
    return {
      write: async (bytes) => {
        let binary = "";
        for (const byte of new Uint8Array(bytes))
          binary += String.fromCharCode(byte);
        if (!window.AirThrowAndroid.chunk(id, btoa(binary)))
          throw Error("Cannot write download");
      },
      end: async (ok) => {
        const receipt = window.AirThrowAndroid.end(id, ok);
        return receipt ? JSON.parse(receipt) : null;
      },
    };
  }
  const parts = [];
  return {
    write: async (bytes) => {
      parts.push(bytes);
    },
    end: async (ok) => {
      if (!ok) {
        parts.length = 0;
        return null;
      }
      const blob = new Blob(parts, {
        type: file.type || "application/octet-stream",
      });
      parts.length = 0;
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = safeName(file.name);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      const receipt = { name: safeName(file.name) };
      if (blob.type.startsWith("image/") && blob.size < 20 * 1024 * 1024)
        try {
          const bitmap = await createImageBitmap(blob),
            scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          canvas
            .getContext("2d")
            .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          bitmap.close();
          receipt.preview = canvas.toDataURL("image/jpeg", 0.8);
        } catch {}
      return receipt;
    },
  };
}
export class Transfers {
  constructor(signal, update, ask) {
    this.signal = signal;
    this.update = update;
    this.ask = ask;
    this.peers = new Map();
    this.retries = new Map();
    this.signalQueues = new Map();
  }
  receiveSignal(id, data) {
    const next = (this.signalQueues.get(id) || Promise.resolve())
      .catch(() => {})
      .then(() => this.applySignal(id, data));
    this.signalQueues.set(id, next);
    return next;
  }
  async applySignal(id, data) {
    let peer = this.peers.get(id);
    if (data.description?.type === "offer") {
      if (peer?.job) {
        this.fail(peer, "Another transfer started simultaneously");
        return;
      }
      if (peer) peer.pc.close();
      peer = this.create(id);
      await peer.pc.setRemoteDescription(data.description);
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      this.signal(id, { description: peer.pc.localDescription });
    } else if (peer && data.description) {
      await peer.pc.setRemoteDescription(data.description);
    } else if (peer && data.candidate) {
      await peer.pc.addIceCandidate(data.candidate);
    }
  }
  create(id) {
    const pc = new RTCPeerConnection({ iceServers: [] }),
      p = { pc, id };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal(id, { candidate: e.candidate });
    };
    pc.ondatachannel = (e) => this.bind(p, e.channel);
    pc.onconnectionstatechange = () => {
      if (
        ["failed", "disconnected", "closed"].includes(pc.connectionState) &&
        p.job
      )
        this.fail(p, "Connection lost");
    };
    return p;
  }
  bind(p, channel) {
    p.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = 256 * 1024;
    channel.onmessage = (e) => {
      p.queue = (p.queue || Promise.resolve())
        .then(() => this.message(p, e.data))
        .catch((err) => this.fail(p, err.message));
    };
    channel.onclose = () => {
      if (p.job) this.fail(p, "Connection closed");
    };
  }
  async send(id, files, handoffId = null) {
    if (!files.length) return;
    if (this.peers.get(id)?.job)
      throw Error("A transfer is already in progress");
    const prior = this.peers.get(id);
    if (prior) prior.pc.close();
    const p = this.create(id);
    this.bind(p, p.pc.createDataChannel("files"));
    p.job = {
      id: randomId(),
      handoffId,
      name: files.length === 1 ? files[0].name : files.length + " files",
      size: files.reduce((a, f) => a + f.size, 0),
      files: files.map((f) => ({
        name: f.name,
        size: f.size,
        type: f.type || "",
      })),
      createdAt: Date.now(),
      done: 0,
      status: "Connecting",
      direction: "Sent",
      peer: id,
    };
    p.files = files;
    this.retries.set(p.job.id, { id, files });
    if (this.retries.size > 10)
      this.retries.delete(this.retries.keys().next().value);
    this.update({ ...p.job });
    const timeout = setTimeout(() => {
      if (p.job?.status === "Connecting")
        this.fail(p, "Could not connect. Check local network isolation.");
    }, 15000);
    p.channel.onopen = () => {
      clearTimeout(timeout);
      if (!p.job) return;
      p.job.status = "Awaiting approval";
      this.update({ ...p.job });
      p.channel.send(
        JSON.stringify({
          type: "offer",
          job: p.job.id,
          handoffId,
          files: files.map((f) => ({
            name: f.name,
            size: f.size,
            type: f.type || "",
          })),
        }),
      );
    };
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer());
      this.signal(id, { description: p.pc.localDescription });
    } catch (e) {
      this.fail(p, e.message);
      throw e;
    }
  }
  async message(p, data) {
    if (typeof data !== "string") {
      if (!p.incoming || !p.job || p.job.status !== "Receiving")
        throw Error("Unexpected file data");
      const file = p.incoming[p.index];
      if (
        !file ||
        file.done + data.byteLength > file.size ||
        data.byteLength > CHUNK
      )
        throw Error("File exceeds declared size");
      await file.sink.write(data);
      if (!p.job) return;
      file.hash.update(new Uint8Array(data));
      file.done += data.byteLength;
      p.job.done += data.byteLength;
      if (p.job.done - p.lastCredit >= CREDIT_WINDOW) {
        p.lastCredit = p.job.done;
        p.channel.send(JSON.stringify({ type: "credit", bytes: p.job.done }));
      }
      this.update({ ...p.job });
      return;
    }
    const m = JSON.parse(data);
    if (m.type === "offer") {
      const maxBytes =
        window.airthrow || window.AirThrowAndroid
          ? 10 * 1024 * 1024 * 1024
          : MAX_BROWSER_BYTES;
      if (
        p.job ||
        typeof m.job !== "string" ||
        !/^[a-f0-9]{32}$/.test(m.job) ||
        !Array.isArray(m.files) ||
        !m.files.length ||
        m.files.length > 100 ||
        m.files.some(
          (f) =>
            typeof f.name !== "string" ||
            f.name.length > 255 ||
            !Number.isSafeInteger(f.size) ||
            f.size < 0,
        ) ||
        m.files.reduce((a, f) => a + f.size, 0) > maxBytes
      ) {
        p.channel.send(
          JSON.stringify({
            type: "reject",
            reason: "File size or metadata exceeds receiver limits",
          }),
        );
        return;
      }
      p.job = {
        id: m.job,
        handoffId: typeof m.handoffId === "string" ? m.handoffId : null,
        name:
          m.files.length === 1 ? m.files[0].name : m.files.length + " files",
        size: m.files.reduce((a, f) => a + f.size, 0),
        files: m.files.map((f) => ({
          name: f.name,
          size: f.size,
          type: f.type || "",
        })),
        createdAt: Date.now(),
        done: 0,
        status: "Awaiting approval",
        direction: "Received",
        peer: p.id,
      };
      this.update({ ...p.job });
      this.ask({ ...p.job }, (accepted) => {
        if (!p.job) return;
        if (!accepted) {
          p.channel.send(JSON.stringify({ type: "reject" }));
          this.fail(p, "Declined", false);
          return;
        }
        this.accept(p, m.files).catch((e) => this.fail(p, e.message));
      });
    } else if (m.type === "accept") {
      if (p.files && p.job?.status === "Awaiting approval")
        this.write(p).catch((e) => this.fail(p, e.message));
    } else if (m.type === "credit") {
      if (
        p.job?.status === "Sending" &&
        Number.isSafeInteger(m.bytes) &&
        m.bytes >= p.acked &&
        m.bytes <= p.job.done
      )
        p.acked = m.bytes;
    } else if (m.type === "file-end") {
      const f = p.incoming?.[p.index];
      if (!f || f.done !== f.size) throw Error("Incomplete file");
      if (bytesToHex(f.hash.digest()) !== m.hash)
        throw Error("Integrity check failed");
      p.index++;
      p.lastCredit = p.job.done;
      p.channel.send(JSON.stringify({ type: "credit", bytes: p.job.done }));
    } else if (m.type === "complete") {
      if (!p.incoming || p.index !== p.incoming.length)
        throw Error("Incomplete transfer");
      p.job.receipts = [];
      for (const f of p.incoming) {
        const receipt = await f.sink.end(true);
        if (receipt) p.job.receipts.push(receipt);
        f.sink = null;
      }
      p.channel.send(JSON.stringify({ type: "ack" }));
      this.finish(p);
    } else if (m.type === "ack") this.finish(p);
    else if (m.type === "reject" || m.type === "cancel")
      this.fail(
        p,
        m.reason || (m.type === "reject" ? "Declined" : "Cancelled"),
        false,
      );
  }
  async accept(p, files) {
    p.incoming = [];
    p.index = 0;
    p.lastCredit = 0;
    for (const file of files) {
      const sink = await openSink(file);
      if (!p.job) {
        await sink.end(false);
        return;
      }
      p.incoming.push({ ...file, done: 0, hash: sha256.create(), sink });
    }
    p.job.status = "Receiving";
    p.job.started = Date.now();
    this.update({ ...p.job });
    p.channel.send(JSON.stringify({ type: "accept" }));
  }
  async write(p) {
    p.job.status = "Sending";
    p.acked = 0;
    p.job.started = Date.now();
    this.update({ ...p.job });
    for (const file of p.files) {
      const hash = sha256.create();
      for (let offset = 0; offset < file.size; offset += CHUNK) {
        if (!p.job || p.channel.readyState !== "open") return;
        while (
          p.channel.bufferedAmount > 512 * 1024 ||
          p.job.done - p.acked >= CREDIT_WINDOW
        ) {
          await new Promise((r) => setTimeout(r, 20));
          if (!p.job) return;
        }
        const bytes = await file.slice(offset, offset + CHUNK).arrayBuffer();
        if (!p.job) return;
        if (bytes.byteLength !== Math.min(CHUNK, file.size - offset))
          throw Error("Source file changed during transfer");
        hash.update(new Uint8Array(bytes));
        p.channel.send(bytes);
        p.job.done += bytes.byteLength;
        this.update({ ...p.job });
      }
      if (!p.job) return;
      p.channel.send(
        JSON.stringify({ type: "file-end", hash: bytesToHex(hash.digest()) }),
      );
    }
    if (p.job) p.channel.send(JSON.stringify({ type: "complete" }));
  }
  finish(p) {
    if (!p.job) return;
    this.retries.delete(p.job.id);
    this.update({ ...p.job, status: "Completed", done: p.job.size });
    p.job = null;
    p.files = null;
    p.incoming = null;
  }
  fail(p, status, notify = true) {
    if (!p.job) return;
    if (notify && p.channel?.readyState === "open")
      p.channel.send(JSON.stringify({ type: "cancel" }));
    this.update({ ...p.job, status });
    const incoming = p.incoming;
    p.job = null;
    p.files = null;
    p.incoming = null;
    p.pc.close();
    for (const file of incoming || []) file.sink?.end(false).catch(() => {});
  }
  disconnectMissing(ids) {
    for (const p of this.peers.values())
      if (p.job && !ids.includes(p.id)) this.fail(p, "Connection lost");
  }
  canRetry(id) {
    return this.retries.has(id);
  }
  retry(id) {
    const retry = this.retries.get(id);
    if (!retry)
      return Promise.reject(Error("Original files are no longer available"));
    return this.send(retry.id, retry.files);
  }
  cancel(id) {
    for (const p of this.peers.values())
      if (p.job?.id === id) this.fail(p, "Cancelled");
  }
}
