// A handoff carries only an expiring invitation until a paired receiver catches it.
const LIFETIME = 45000;
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
export class Handoff {
  constructor({ signal, transfer, update, error, now = Date.now }) {
    this.signal = signal;
    this.transfer = transfer;
    this.update = update;
    this.error = error;
    this.now = now;
    this.outgoing = null;
    this.offers = new Map();
    this.claimed = new Map();
    this.enabled = false;
  }
  snapshot() {
    const now = this.now();
    for (const [key, offer] of this.offers)
      if (offer.expires < now) this.offers.delete(key);
    for (const [key, claim] of this.claimed)
      if (claim.expires < now) this.claimed.delete(key);
    return {
      outgoing: this.outgoing
        ? {
            token: this.outgoing.token,
            name: this.outgoing.name,
            expires: this.outgoing.expires,
          }
        : null,
      offers: [...this.offers.values()],
      enabled: this.enabled,
    };
  }
  changed() {
    this.update(this.snapshot());
  }
  enable(value) {
    this.enabled = value;
    this.changed();
  }
  grab(files, peers) {
    if (!files.length || !peers.length) {
      this.error("Choose a file and connect a paired device before grabbing.");
      return false;
    }
    this.cancel();
    const token = nonce(),
      name = files.length === 1 ? files[0].name : files.length + " files";
    this.outgoing = {
      token,
      name,
      files: [...files],
      peers: new Set(peers),
      expires: this.now() + LIFETIME,
    };
    for (const peer of peers)
      this.signal(peer, {
        handoff: "offer",
        token,
        name,
        size: files.reduce((total, file) => total + file.size, 0),
      });
    this.timer = setTimeout(() => this.cancel(), LIFETIME);
    this.changed();
    return true;
  }
  cancel() {
    clearTimeout(this.timer);
    const offer = this.outgoing;
    this.outgoing = null;
    if (offer)
      for (const peer of offer.peers)
        this.signal(peer, { handoff: "cancel", token: offer.token });
    this.changed();
  }
  receive(peer, data) {
    if (!/^[a-f0-9]{32}$/.test(data.token || "")) return;
    const key = peer + ":" + data.token;
    if (data.handoff === "offer") {
      if (
        typeof data.name !== "string" ||
        data.name.length > 255 ||
        !Number.isSafeInteger(data.size) ||
        data.size < 0
      )
        return;
      this.offers.set(key, {
        peer,
        token: data.token,
        name: data.name,
        size: data.size,
        expires: this.now() + LIFETIME,
      });
    } else if (data.handoff === "cancel") {
      this.offers.delete(key);
      this.claimed.delete(key);
    } else if (data.handoff === "claim") {
      const offer = this.outgoing;
      if (
        !offer ||
        offer.token !== data.token ||
        offer.expires < this.now() ||
        !offer.peers.has(peer)
      )
        return;
      this.outgoing = null;
      clearTimeout(this.timer);
      for (const other of offer.peers)
        if (other !== peer)
          this.signal(other, { handoff: "cancel", token: offer.token });
      this.transfer(peer, offer.files, offer.token).catch((e) => {
        this.error(e.message);
        this.signal(peer, { handoff: "cancel", token: offer.token });
      });
    }
    this.changed();
  }
  catch(peer, token) {
    // Gesture catching only happens while Catch mode is enabled. An explicit
    // Catch button chooses a specific offer, so it can claim without arming
    // the camera first.
    if (!this.enabled && !(peer && token)) return false;
    const offers = this.snapshot().offers;
    const offer =
      peer && token
        ? offers.find((o) => o.peer === peer && o.token === token)
        : offers.length === 1
          ? offers[0]
          : null;
    if (!offer) {
      this.error(
        offers.length > 1
          ? "Several files are waiting. Choose which one to catch."
          : "No grabbed file is waiting.",
      );
      return false;
    }
    const key = offer.peer + ":" + offer.token;
    this.offers.delete(key);
    this.claimed.set(key, { ...offer, expires: this.now() + LIFETIME });
    this.signal(offer.peer, { handoff: "claim", token: offer.token });
    this.changed();
    return true;
  }
  approved(job) {
    if (!job.handoffId) return false;
    const key = job.peer + ":" + job.handoffId;
    const claim = this.claimed.get(key);
    if (
      !claim ||
      claim.expires < this.now() ||
      claim.name !== job.name ||
      claim.size !== job.size
    )
      return false;
    this.claimed.delete(key);
    return true;
  }
}
