import { WebSocketServer } from "ws";
import { randomBytes } from "node:crypto";
import { verify } from "./identity.mjs";
import { networkInterfaces } from "node:os";

export function isLocalAddress(address = "") {
  const normalized = address.toLowerCase().replace(/^::ffff:/, "");
  if (
    normalized === "::1" ||
    normalized.startsWith("fe80:") ||
    /^f[cd][0-9a-f]{2}:/.test(normalized)
  )
    return true;
  const parts = normalized.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  )
    return false;
  return (
    parts[0] === 127 ||
    parts[0] === 10 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 169 && parts[1] === 254)
  );
}
export function attachSignaling(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  server.on("upgrade", (request, socket, head) => {
    if (new URL(request.url, "http://localhost").pathname === "/signal") {
      if (
        !isLocalAddress(request.socket.remoteAddress) ||
        wss.clients.size >= 100
      ) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (client) =>
        wss.emit("connection", client, request),
      );
    }
  });
  const clients = new Map(),
    invites = new Map(),
    pending = new Map();
  const send = (socket, data) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(data));
  };
  const update = () => {
    for (const [id, peer] of clients)
      send(peer.socket, {
        type: "devices",
        devices: [...clients]
          .filter(
            ([other, p]) =>
              other !== id && peer.trusted.has(other) && p.trusted.has(id),
          )
          .map(([id, p]) => ({ id, name: p.name, platform: p.platform })),
      });
  };
  wss.on("connection", (socket) => {
    let id;
    const challenge = randomBytes(32).toString("hex");
    send(socket, { type: "challenge", challenge });
    socket.on("message", (raw) => {
      try {
        const m = JSON.parse(raw);
        if (
          m.type === "hello" &&
          !id &&
          /^[a-f0-9]{64}$/.test(m.id) &&
          verify(
            m.id,
            {
              challenge,
              name: m.name,
              platform: m.platform,
              trusted: m.trusted,
            },
            m.signature,
          )
        ) {
          if (clients.has(m.id)) {
            socket.close();
            return;
          }
          id = m.id;
          clients.set(id, {
            socket,
            name: String(m.name).slice(0, 80),
            platform: String(m.platform).slice(0, 30),
            trusted: new Set(
              Array.isArray(m.trusted)
                ? m.trusted
                    .filter(
                      (id) =>
                        typeof id === "string" && /^[a-f0-9]{64}$/.test(id),
                    )
                    .slice(0, 200)
                : [],
            ),
          });
          update();
          return;
        }
        if (!id || clients.get(id)?.socket !== socket) return;
        const peer = clients.get(id);
        if (m.type === "invite") {
          if (peer.lastInvite && Date.now() - peer.lastInvite < 1000) return;
          peer.lastInvite = Date.now();
          for (const [code, entry] of invites)
            if (entry.id === id || entry.expires < Date.now())
              invites.delete(code);
          const code = randomBytes(6).toString("hex").toUpperCase();
          invites.set(code, { id, expires: Date.now() + 180000 });
          send(socket, { type: "invite", code, expires: Date.now() + 180000 });
        } else if (m.type === "join") {
          if (peer.lastJoin && Date.now() - peer.lastJoin < 700) return;
          peer.lastJoin = Date.now();
          for (const [key, p] of pending)
            if (p.expires < Date.now()) pending.delete(key);
          const invite = invites.get(String(m.code).trim().toUpperCase());
          if (
            !invite ||
            invite.expires < Date.now() ||
            invite.id === id ||
            !clients.has(invite.id)
          ) {
            send(socket, {
              type: "error",
              message: "Pairing code is invalid or expired.",
            });
            return;
          }
          invites.delete(String(m.code).trim().toUpperCase());
          const token = randomBytes(16).toString("hex"),
            verify = String(randomBytes(4).readUInt32BE() % 1000000).padStart(
              6,
              "0",
            );
          pending.set(token, {
            ids: [id, invite.id],
            accepted: new Set(),
            expires: Date.now() + 120000,
          });
          for (const participant of [id, invite.id]) {
            const other = participant === id ? invite.id : id;
            send(clients.get(participant)?.socket, {
              type: "verify",
              token,
              role: participant === invite.id ? "initiator" : "joiner",
              verify,
              device: {
                id: other,
                name: clients.get(other).name,
                platform: clients.get(other).platform,
              },
            });
          }
        } else if (m.type === "confirm") {
          const p = pending.get(m.token);
          if (!p || !p.ids.includes(id) || p.expires < Date.now()) return;
          if (!m.accept) {
            pending.delete(m.token);
            for (const i of p.ids)
              send(clients.get(i)?.socket, {
                type: "error",
                message: "Pairing declined.",
              });
            return;
          }
          p.accepted.add(id);
          if (p.accepted.size === 2) {
            pending.delete(m.token);
            for (const i of p.ids) {
              const other = p.ids.find((x) => x !== i),
                a = clients.get(i),
                b = clients.get(other);
              if (a && b) {
                a.trusted.add(other);
                send(a.socket, {
                  type: "paired",
                  device: { id: other, name: b.name, platform: b.platform },
                });
              }
            }
            update();
          }
        } else if (m.type === "remove") {
          peer.trusted.delete(m.target);
          update();
        } else if (
          m.type === "signal" &&
          peer.trusted.has(m.target) &&
          clients.get(m.target)?.trusted.has(id)
        )
          send(clients.get(m.target).socket, {
            type: "signal",
            from: id,
            data: m.data,
            nonce: m.nonce,
            signature: m.signature,
          });
      } catch {
        send(socket, { type: "error", message: "Invalid request." });
      }
    });
    socket.on("close", () => {
      if (clients.get(id)?.socket === socket) clients.delete(id);
      update();
    });
  });
  return wss;
}
export function addresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter(
      (i) => i.family === "IPv4" && !i.internal && isLocalAddress(i.address),
    )
    .map((i) => i.address);
}
