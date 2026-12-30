import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  ipcMain,
  session,
  safeStorage,
  Notification,
  globalShortcut,
  dialog,
  shell,
} from "electron";
import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Bonjour } from "bonjour-service";
import WebSocket from "ws";
import { generateIdentity } from "../../../packages/protocol/identity.mjs";
import { startHost } from "../../../packages/protocol/host.mjs";
const pickedFiles = new Map(),
  receiving = new Map();
let queuedPaths = [];
let remoteSocket = null;
const knownHosts = new Map();
let win,
  tray,
  server,
  bonjour,
  quitting = false,
  settings = { tray: true, login: false, savePath: null };
function registerFiles(paths) {
  return paths.flatMap((location) => {
    try {
      const stat = fs.statSync(location);
      if (!stat.isFile()) return [];
      const id = randomUUID();
      pickedFiles.set(id, location);
      const extension = path.extname(location).toLowerCase();
      const types = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".heic": "image/heic",
        ".mp4": "video/mp4",
        ".mov": "video/quicktime",
        ".pdf": "application/pdf",
        ".txt": "text/plain",
      };
      const item = {
        id,
        name: path.basename(location),
        size: stat.size,
        type: types[extension] || "application/octet-stream",
      };
      if (item.type.startsWith("image/") && stat.size < 30 * 1024 * 1024)
        try {
          const image = nativeImage.createFromPath(location);
          if (!image.isEmpty())
            item.preview =
              "data:image/jpeg;base64," +
              image
                .resize({ width: Math.min(720, image.getSize().width) })
                .toJPEG(78)
                .toString("base64");
        } catch {}
      return [item];
    } catch {
      return [];
    }
  });
}
function openPaths(paths) {
  const files = registerFiles(paths);
  if (!files.length) return;
  if (win && !win.webContents.isLoading()) {
    win.show();
    win.focus();
    win.webContents.send("selected-files", files);
  } else queuedPaths.push(...paths);
}
if (!app.requestSingleInstanceLock()) app.quit();
app.on("open-file", (event, filename) => {
  event.preventDefault();
  openPaths([filename]);
});
app.on("second-instance", (_event, args) =>
  openPaths(args.slice(1).filter((arg) => path.isAbsolute(arg))),
);
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
app.whenReady().then(async () => {
  try {
    settings = {
      ...settings,
      ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")),
    };
  } catch {}
  settings.hostId = settings.hostId || randomUUID();
  const preferredPort = settings.port || 5173;
  try {
    server = await startHost(
      path.join(app.getAppPath(), "dist"),
      preferredPort,
      { hostId: settings.hostId },
    );
  } catch (e) {
    if (e.code !== "EADDRINUSE") throw e;
    server = await startHost(path.join(app.getAppPath(), "dist"), 0, {
      hostId: settings.hostId,
    });
  }
  settings.port = server.address().port;
  fs.writeFileSync(settingsFile(), JSON.stringify(settings));
  try {
    bonjour = new Bonjour();
    const service = bonjour.publish({
      name: "AirThrow " + settings.hostId.slice(0, 8),
      type: "airthrow",
      port: settings.port,
      txt: { id: settings.hostId },
    });
    service.on("error", () => {});
    const discovery = bonjour.find({ type: "airthrow" }, (host) => {
      const address = host.addresses?.find((value) =>
        /^\d+\.\d+\.\d+\.\d+$/.test(value),
      );
      if (address && host.txt?.id && host.txt.id !== settings.hostId)
        knownHosts.set(host.txt.id, {
          id: host.txt.id,
          name: host.name,
          address: "http://" + address + ":" + host.port,
        });
    });
    discovery.on("down", (host) => {
      if (host.txt?.id) knownHosts.delete(host.txt.id);
    });
    discovery.on("error", () => {});
  } catch {}
  const origin = "http://127.0.0.1:" + server.address().port;
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback, details) =>
      callback(
        permission === "media" &&
          details.requestingUrl?.startsWith(origin + "/"),
      ),
  );
  win = new BrowserWindow({
    width: 1240,
    height: 900,
    minWidth: 375,
    minHeight: 630,
    title: "AirThrow",
    backgroundColor: "#f8f7ef",
    webPreferences: {
      preload: path.join(app.getAppPath(), "apps/desktop/electron/preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.loadURL(origin);
  win.webContents.on("did-finish-load", () => {
    const args = queuedPaths.splice(0);
    if (args.length) setTimeout(() => openPaths(args), 500);
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("close", (e) => {
    if (settings.tray && !quitting) {
      e.preventDefault();
      win.webContents.send("pause-camera", false);
      win.hide();
    }
  });
  const icon = nativeImage.createFromPath(
    path.join(app.getAppPath(), "apps/desktop/electron/assets/tray.png"),
  );
  if (process.platform === "darwin") icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("AirThrow");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open AirThrow", click: () => win.show() },
      {
        label: "Pause camera",
        click: () => win.webContents.send("pause-camera", true),
      },
      { type: "separator" },
      {
        label: "Quit AirThrow",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("click", () => win.show());
  if (process.platform === "darwin")
    tray.on("drop-files", (_, files) => openPaths(files));
  ipcMain.handle("catch-active", (_, enabled) => {
    tray.setToolTip(enabled ? "AirThrow — Catch camera active" : "AirThrow");
  });
  ipcMain.handle("show-caught", () => {
    win.show();
    win.focus();
  });
  ipcMain.handle("discover-hosts", () => [...knownHosts.values()]);
  ipcMain.handle("open-signal", (_, address) => {
    const url = new URL(address);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      !/^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}|127\.0\.0\.1)$/.test(
        url.hostname,
      )
    )
      throw Error("Enter a private network IPv4 address");
    remoteSocket?.close();
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.pathname = "/signal";
    url.search = "";
    url.hash = "";
    const client = new WebSocket(url.href, { maxPayload: 65536 });
    remoteSocket = client;
    const dispatch = (type, value = "") => {
      if (remoteSocket === client && !win.isDestroyed())
        win.webContents.send("signal-event", type, value);
    };
    client.on("open", () => dispatch("open"));
    client.on("message", (data) => dispatch("message", data.toString()));
    client.on("close", () => dispatch("close"));
    client.on("error", () => {});
  });
  ipcMain.handle("send-signal", (_, message) => {
    if (remoteSocket?.readyState === WebSocket.OPEN) remoteSocket.send(message);
  });
  ipcMain.handle("close-signal", () => {
    const previous = remoteSocket;
    remoteSocket = null;
    previous?.close();
  });
  ipcMain.handle("choose-save-location", async () => {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
    });
    if (!result.canceled && result.filePaths[0]) {
      settings.savePath = result.filePaths[0];
      fs.writeFileSync(settingsFile(), JSON.stringify(settings));
    }
    return settings.savePath || app.getPath("downloads");
  });
  ipcMain.handle("receive-begin", async (_, rawName) => {
    const dir = settings.savePath || app.getPath("downloads");
    const name =
      String(rawName)
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
        .replace(/[. ]+$/, "")
        .slice(0, 180) || "received-file";
    const safe = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(name)
      ? "_" + name
      : name;
    const id = randomUUID(),
      temp = path.join(dir, ".airthrow-" + id + ".part");
    await fs.promises.mkdir(dir, { recursive: true });
    const file = await fs.promises.open(temp, "wx");
    receiving.set(id, { dir, name: safe, temp, file });
    return id;
  });
  ipcMain.handle("receive-chunk", async (_, id, bytes) => {
    const entry = receiving.get(id);
    if (!entry || bytes.byteLength > 65536)
      throw Error("Invalid incoming chunk");
    await entry.file.writeFile(Buffer.from(bytes));
  });
  ipcMain.handle("receive-end", async (_, id, success) => {
    const entry = receiving.get(id);
    if (!entry) return;
    receiving.delete(id);
    try {
      await entry.file.close();
      if (success) {
        const extension = path.extname(entry.name),
          stem = entry.name.slice(0, entry.name.length - extension.length);
        let committed = false;
        let committedPath = "";
        for (let n = 0; n < 10000; n++) {
          const target = path.join(
            entry.dir,
            n === 0 ? entry.name : stem + " (" + n + ")" + extension,
          );
          try {
            await fs.promises.link(entry.temp, target);
            committed = true;
            committedPath = target;
            break;
          } catch (error) {
            if (error.code === "EEXIST") continue;
            if (["EPERM", "ENOTSUP", "EXDEV"].includes(error.code)) {
              try {
                await fs.promises.copyFile(
                  entry.temp,
                  target,
                  fs.constants.COPYFILE_EXCL,
                );
                committed = true;
                committedPath = target;
                break;
              } catch (copyError) {
                if (copyError.code === "EEXIST") continue;
                throw copyError;
              }
            }
            throw error;
          }
        }
        if (!committed) throw Error("No available destination filename");
        const receipt = {
          name: path.basename(committedPath),
          location: committedPath,
        };
        if (
          /\.(png|jpe?g|webp|gif)$/i.test(committedPath) &&
          fs.statSync(committedPath).size < 20 * 1024 * 1024
        ) {
          try {
            const image = nativeImage.createFromPath(committedPath);
            if (!image.isEmpty())
              receipt.preview =
                "data:image/jpeg;base64," +
                image.resize({ width: 112 }).toJPEG(65).toString("base64");
          } catch {}
        }
        return receipt;
      }
    } finally {
      await fs.promises.unlink(entry.temp).catch(() => {});
    }
  });
  ipcMain.handle("preview-received", (_, location) => {
    const root = path.resolve(settings.savePath || app.getPath("downloads")),
      target = path.resolve(location);
    if (
      !target.startsWith(root + path.sep) ||
      !fs.existsSync(target) ||
      fs.statSync(target).size > 50 * 1024 * 1024
    )
      return "";
    try {
      const image = nativeImage.createFromPath(target);
      if (image.isEmpty()) return "";
      const size = image.getSize();
      const width = Math.min(800, size.width);
      return (
        "data:image/jpeg;base64," +
        image.resize({ width }).toJPEG(85).toString("base64")
      );
    } catch {
      return "";
    }
  });
  ipcMain.handle("reveal-received", (_, location) => {
    const root = path.resolve(settings.savePath || app.getPath("downloads"));
    const target = path.resolve(location);
    if (target.startsWith(root + path.sep) && fs.existsSync(target))
      shell.showItemInFolder(target);
  });
  ipcMain.handle("identity", () => {
    const target = path.join(app.getPath("userData"), "identity.enc");
    if (!safeStorage.isEncryptionAvailable()) return null;
    try {
      return JSON.parse(safeStorage.decryptString(fs.readFileSync(target)));
    } catch {
      const identity = generateIdentity();
      fs.writeFileSync(
        target,
        safeStorage.encryptString(JSON.stringify(identity)),
      );
      return identity;
    }
  });
  ipcMain.handle("notify", (_, title, body) => {
    if (Notification.isSupported()) {
      const notice = new Notification({
        title: String(title).slice(0, 80),
        body: String(body).slice(0, 180),
      });
      notice.on("click", () => {
        win.show();
        win.focus();
      });
      notice.show();
    }
  });
  const chooseFiles = async () => {
    const result = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
    });
    return result.canceled ? [] : registerFiles(result.filePaths);
  };
  ipcMain.handle("choose-files", chooseFiles);
  ipcMain.handle("read-file-chunk", async (_, id, offset, length) => {
    if (
      !pickedFiles.has(id) ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > 1024 * 1024
    )
      throw Error("Invalid file chunk");
    const handle = await fs.promises.open(pickedFiles.get(id), "r");
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, offset);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  });
  globalShortcut.register("CommandOrControl+Shift+T", async () => {
    win.show();
    win.focus();
    const files = await chooseFiles();
    if (files.length) win.webContents.send("selected-files", files);
  });
  ipcMain.handle("get-settings", () => ({
    ...settings,
    savePath: settings.savePath || app.getPath("downloads"),
  }));
  ipcMain.handle("set-setting", (_, key, value) => {
    if (!["tray", "login"].includes(key) || typeof value !== "boolean") return;
    settings[key] = value;
    if (key === "login") app.setLoginItemSettings({ openAtLogin: value });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings));
  });
});
app.on("before-quit", () => {
  quitting = true;
  globalShortcut.unregisterAll();
  for (const entry of receiving.values()) {
    entry.file
      .close()
      .then(() => fs.promises.unlink(entry.temp))
      .catch(() => {});
  }
  remoteSocket?.close();
  bonjour?.destroy();
  server?.close();
});
app.on("window-all-closed", () => app.quit());
app.on("activate", () => win?.show());
