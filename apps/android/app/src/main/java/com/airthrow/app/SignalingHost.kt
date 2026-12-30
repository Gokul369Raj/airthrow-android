package com.airthrow.app

import net.i2p.crypto.eddsa.EdDSAEngine
import net.i2p.crypto.eddsa.EdDSAPublicKey
import net.i2p.crypto.eddsa.spec.EdDSANamedCurveTable
import net.i2p.crypto.eddsa.spec.EdDSAPublicKeySpec
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/** Address and identity helpers shared by the host server and the Android UI. */
object NetAddress {
    fun isPrivateIpv4(host: String): Boolean {
        val parts = host.split(".")
        if (parts.size != 4) return false
        val numbers = parts.map { it.toIntOrNull() ?: return false }
        if (numbers.any { it !in 0..255 }) return false
        return numbers[0] == 10 ||
            (numbers[0] == 192 && numbers[1] == 168) ||
            (numbers[0] == 172 && numbers[1] in 16..31)
    }

    /** Matches the Node host's LAN/local-address check (loopback, RFC1918, link-local). */
    fun isLocalAddress(address: String?): Boolean {
        val normalized = address.orEmpty().lowercase(Locale.US).removePrefix("::ffff:")
        if (
            normalized == "::1" || normalized.startsWith("fe80:") ||
            Regex("^f[cd][0-9a-f]{2}:").containsMatchIn(normalized)
        ) return true
        val parts = normalized.split(".")
        if (parts.size != 4) return false
        val numbers = parts.map { it.toIntOrNull() ?: return false }
        if (numbers.any { it !in 0..255 }) return false
        return numbers[0] == 127 ||
            numbers[0] == 10 ||
            (numbers[0] == 192 && numbers[1] == 168) ||
            (numbers[0] == 172 && numbers[1] in 16..31) ||
            (numbers[0] == 169 && numbers[1] == 254)
    }

    /** Public Wi-Fi/LAN addresses only; loopback, cellular and link-local are excluded. */
    fun isLanCandidate(interfaceName: String, address: String): Boolean {
        val name = interfaceName.lowercase(Locale.US)
        if (
            name.startsWith("rmnet") || name.startsWith("ccmni") ||
            name.startsWith("tun") || name.startsWith("ppp") ||
            name.startsWith("dummy")
        ) return false
        if (address.startsWith("127.") || address.startsWith("169.254.")) return false
        return isPrivateIpv4(address)
    }
}

object Ed25519 {
    private val curve = EdDSANamedCurveTable.getByName(EdDSANamedCurveTable.ED_25519)

    fun verify(publicKeyHex: String, message: String, signatureHex: String): Boolean {
        return try {
            val publicKey = hexToBytes(publicKeyHex) ?: return false
            val signature = hexToBytes(signatureHex) ?: return false
            if (publicKey.size != 32 || signature.size != 64) return false
            val key = EdDSAPublicKey(EdDSAPublicKeySpec(publicKey, curve))
            val engine = EdDSAEngine(MessageDigest.getInstance("SHA-512"))
            engine.initVerify(key)
            engine.update(message.toByteArray(StandardCharsets.UTF_8))
            engine.verify(signature)
        } catch (_: Exception) {
            false
        }
    }
}

internal fun hexToBytes(hex: String): ByteArray? {
    if (hex.length % 2 != 0) return null
    val output = ByteArray(hex.length / 2)
    for (index in output.indices) {
        val high = Character.digit(hex[index * 2], 16)
        val low = Character.digit(hex[index * 2 + 1], 16)
        if (high < 0 || low < 0) return null
        output[index] = ((high shl 4) or low).toByte()
    }
    return output
}

internal fun bytesToHex(bytes: ByteArray): String {
    val digits = "0123456789abcdef"
    val output = StringBuilder(bytes.size * 2)
    for (byte in bytes) {
        val value = byte.toInt() and 0xff
        output.append(digits[value ushr 4]).append(digits[value and 0x0f])
    }
    return output.toString()
}

/** JSON.stringify-compatible quoting for the small signed/relayed payloads. */
internal fun jsQuote(value: String): String {
    val output = StringBuilder(value.length + 2).append('"')
    for (character in value) {
        when (character) {
            '"' -> output.append("\\\"")
            '\\' -> output.append("\\\\")
            '\b' -> output.append("\\b")
            '\u000c' -> output.append("\\f")
            '\n' -> output.append("\\n")
            '\r' -> output.append("\\r")
            '\t' -> output.append("\\t")
            else -> if (character.code < 0x20)
                output.append("\\u").append(character.code.toString(16).padStart(4, '0'))
            else output.append(character)
        }
    }
    return output.append('"').toString()
}

private fun skipWhitespace(json: String, start: Int): Int {
    var index = start
    while (index < json.length && json[index] in " \t\r\n") index++
    return index
}

private fun skipJsonString(json: String, start: Int): Int? {
    if (start >= json.length || json[start] != '"') return null
    var index = start + 1
    while (index < json.length) {
        when (json[index]) {
            '\\' -> index += 2
            '"' -> return index + 1
            else -> index++
        }
    }
    return null
}

private fun skipJsonValue(json: String, start: Int): Int? {
    if (start >= json.length) return null
    if (json[start] == '"') return skipJsonString(json, start)
    if (json[start] == '{' || json[start] == '[') {
        var depth = 0
        var index = start
        while (index < json.length) {
            when (json[index]) {
                '"' -> index = skipJsonString(json, index) ?: return null
                '{', '[' -> {
                    depth++
                    index++
                }
                '}', ']' -> {
                    depth--
                    index++
                    if (depth == 0) return index
                }
                else -> index++
            }
        }
        return null
    }
    var index = start
    while (index < json.length && json[index] !in ",}] \t\r\n") index++
    return if (index > start) index else null
}

/**
 * Returns the exact source slice of a top-level object property. The signaling
 * relay uses this for `data` so client-side Ed25519 signatures keep verifying
 * after the host parses and forwards the message.
 */
internal fun rawTopLevelValue(json: String, wanted: String): String? {
    var index = skipWhitespace(json, 0)
    if (index >= json.length || json[index] != '{') return null
    index++
    while (index < json.length) {
        index = skipWhitespace(json, index)
        if (index < json.length && json[index] == '}') return null
        if (index >= json.length || json[index] != '"') return null
        val keyEnd = skipJsonString(json, index) ?: return null
        val key = try {
            JSONTokener(json.substring(index, keyEnd)).nextValue() as? String
        } catch (_: Exception) {
            null
        } ?: return null
        index = skipWhitespace(json, keyEnd)
        if (index >= json.length || json[index] != ':') return null
        index = skipWhitespace(json, index + 1)
        val valueStart = index
        val valueEnd = skipJsonValue(json, index) ?: return null
        if (key == wanted) return json.substring(valueStart, valueEnd)
        index = skipWhitespace(json, valueEnd)
        if (index < json.length && json[index] == ',') {
            index++
            continue
        }
        return null
    }
    return null
}

private fun jsJsonValue(value: Any?): String = when (value) {
    null, JSONObject.NULL -> "null"
    is String -> jsQuote(value)
    is Boolean -> value.toString()
    is Number -> value.toString()
    is JSONArray -> (0 until value.length()).joinToString(",", "[", "]") {
        jsJsonValue(value.opt(it))
    }
    else -> jsQuote(value.toString())
}

/**
 * Local Wi-Fi signaling host for phone-to-phone AirThrow.
 *
 * Implements the same /signal protocol as packages/protocol/server.mjs using a
 * small RFC 6455 server plus Ed25519 (EdDSA) hello verification. It has no
 * Android dependencies so it can be exercised by JVM unit tests.
 */
class SignalingHost(
    private val preferredPort: Int = 5173,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val random: SecureRandom = SecureRandom(),
) {
    @Volatile var port: Int = 0
        private set
    @Volatile private var running = false
    private var serverSocket: ServerSocket? = null
    private val lock = Any()
    private val connections = LinkedHashSet<Connection>()
    private val clients = LinkedHashMap<String, Peer>()
    private val invites = HashMap<String, Invite>()
    private val pending = HashMap<String, Pending>()

    private class Peer(
        val conn: Connection,
        val name: String,
        val platform: String,
        val trusted: MutableSet<String>,
    ) {
        var lastInvite = 0L
        var lastJoin = 0L
    }

    private class Invite(val id: String, val expires: Long)
    private class Pending(val ids: List<String>, val accepted: MutableSet<String>, val expires: Long)

    fun start(): Int {
        if (running) return port
        val socket = bind(preferredPort)
        serverSocket = socket
        port = socket.localPort
        running = true
        Thread({ acceptLoop(socket) }, "airthrow-signal-accept").apply {
            isDaemon = true
            start()
        }
        return port
    }

    private fun bind(preferred: Int): ServerSocket {
        if (preferred > 0) {
            try {
                return ServerSocket().apply {
                    reuseAddress = true
                    bind(InetSocketAddress(preferred))
                }
            } catch (_: Exception) {
            }
        }
        return ServerSocket().apply {
            reuseAddress = true
            bind(InetSocketAddress(0))
        }
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        val snapshot = synchronized(lock) {
            val copy = connections.toList()
            clients.clear()
            invites.clear()
            pending.clear()
            copy
        }
        for (connection in snapshot) connection.close(1001)
    }

    private fun acceptLoop(server: ServerSocket) {
        while (running) {
            val socket = try {
                server.accept()
            } catch (_: Exception) {
                if (!running) break
                continue
            }
            try {
                Thread({ Connection(socket).run() }, "airthrow-signal-client").apply {
                    isDaemon = true
                    start()
                }
            } catch (_: Exception) {
                try {
                    socket.close()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun registerConnection(connection: Connection): Boolean = synchronized(lock) {
        if (!running || connections.size >= 100) false
        else {
            connections.add(connection)
            true
        }
    }

    private fun unregisterConnection(connection: Connection) {
        synchronized(lock) {
            connections.remove(connection)
            val id = connection.peerId
            if (id != null && clients[id]?.conn === connection) {
                clients.remove(id)
                updateLocked()
            }
        }
    }

    private fun randomHex(bytes: Int): String {
        val data = ByteArray(bytes)
        random.nextBytes(data)
        return bytesToHex(data)
    }

    private inner class Connection(val socket: Socket) {
        private val input = BufferedInputStream(socket.getInputStream())
        private val output = BufferedOutputStream(socket.getOutputStream())
        private val outputLock = Any()
        private val closed = AtomicBoolean(false)
        @Volatile var open = true
        var challenge = ""
        var peerId: String? = null

        fun run() {
            try {
                socket.tcpNoDelay = true
                val remote = socket.inetAddress?.hostAddress
                if (!NetAddress.isLocalAddress(remote)) {
                    respond(403, "Forbidden")
                    return
                }
                val head = readHttpHead() ?: run {
                    respond(400, "Bad Request")
                    return
                }
                val lines = head.split("\r\n")
                val requestLine = lines.firstOrNull()?.split(" ") ?: emptyList()
                if (requestLine.size < 2 || requestLine[0] != "GET") {
                    respond(400, "Bad Request")
                    return
                }
                if (requestLine[1].substringBefore('?') != "/signal") {
                    respond(404, "Not Found")
                    return
                }
                val headers = HashMap<String, String>()
                for (line in lines.drop(1)) {
                    val colon = line.indexOf(':')
                    if (colon > 0) headers[line.substring(0, colon).trim().lowercase(Locale.US)] =
                        line.substring(colon + 1).trim()
                }
                val key = headers["sec-websocket-key"]
                val upgrade = headers["upgrade"]?.lowercase(Locale.US).orEmpty()
                if (key.isNullOrBlank() || !upgrade.contains("websocket")) {
                    respond(400, "Bad Request")
                    return
                }
                val accept = Base64.getEncoder().encodeToString(
                    MessageDigest.getInstance("SHA-1")
                        .digest((key + WS_GUID).toByteArray(StandardCharsets.US_ASCII))
                )
                if (!registerConnection(this)) {
                    respond(503, "Service Unavailable")
                    return
                }
                synchronized(outputLock) {
                    output.write(
                        ("HTTP/1.1 101 Switching Protocols\r\n" +
                            "Upgrade: websocket\r\n" +
                            "Connection: Upgrade\r\n" +
                            "Sec-WebSocket-Accept: $accept\r\n\r\n").toByteArray(StandardCharsets.US_ASCII)
                    )
                    output.flush()
                }
                challenge = randomHex(32)
                sendText("{\"type\":\"challenge\",\"challenge\":\"$challenge\"}")
                readFrames()
            } catch (_: Exception) {
            } finally {
                open = false
                closeSocket()
                unregisterConnection(this)
            }
        }

        private fun readHttpHead(): String? {
            val buffer = ByteArrayOutputStream()
            var matched = 0
            val terminator = byteArrayOf(13, 10, 13, 10)
            while (buffer.size() < 16384) {
                val next = input.read()
                if (next < 0) return null
                buffer.write(next)
                if (next.toByte() == terminator[matched]) {
                    matched++
                    if (matched == terminator.size) return buffer.toString("ISO-8859-1")
                } else if (next.toInt() == 13) {
                    matched = 1
                } else {
                    matched = 0
                }
            }
            return null
        }

        private fun respond(status: Int, message: String) {
            try {
                synchronized(outputLock) {
                    output.write(
                        ("HTTP/1.1 $status $message\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
                            .toByteArray(StandardCharsets.US_ASCII)
                    )
                    output.flush()
                }
            } catch (_: Exception) {
            }
        }

        private fun readFully(bytes: ByteArray) {
            var offset = 0
            while (offset < bytes.size) {
                val count = input.read(bytes, offset, bytes.size - offset)
                if (count < 0) throw EOFException()
                offset += count
            }
        }

        private fun readFrames() {
            val fragments = ByteArrayOutputStream()
            var fragmentOpcode = -1
            while (open && !socket.isClosed) {
                val first = input.read()
                if (first < 0) break
                val second = input.read()
                if (second < 0) break
                val fin = (first and 0x80) != 0
                val rsv = first and 0x70
                val opcode = first and 0x0f
                if (rsv != 0) {
                    close(1002)
                    break
                }
                val masked = (second and 0x80) != 0
                var length = (second and 0x7f).toLong()
                if (length == 126L) {
                    val high = input.read()
                    val low = input.read()
                    if (high < 0 || low < 0) break
                    length = ((high shl 8) or low).toLong()
                } else if (length == 127L) {
                    length = 0L
                    repeat(8) {
                        val part = input.read()
                        if (part < 0) throw EOFException()
                        length = (length shl 8) or part.toLong()
                    }
                }
                if (!masked) {
                    close(1002)
                    break
                }
                if (length < 0 || length > 65536L) {
                    close(1009)
                    break
                }
                val mask = ByteArray(4)
                readFully(mask)
                val payload = ByteArray(length.toInt())
                readFully(payload)
                for (index in payload.indices) {
                    payload[index] = (payload[index].toInt() xor mask[index and 3].toInt()).toByte()
                }
                when (opcode) {
                    0x0 -> {
                        if (fragmentOpcode == -1) {
                            close(1002)
                            break
                        }
                        if (fragments.size() + payload.size > 65536) {
                            close(1009)
                            break
                        }
                        fragments.write(payload)
                        if (fin) {
                            val complete = fragments.toByteArray()
                            val completedOpcode = fragmentOpcode
                            fragmentOpcode = -1
                            fragments.reset()
                            if (completedOpcode == 0x1) handleText(String(complete, StandardCharsets.UTF_8))
                        }
                    }
                    0x1 -> {
                        if (fragmentOpcode != -1) {
                            close(1002)
                            break
                        }
                        if (fin) handleText(String(payload, StandardCharsets.UTF_8))
                        else {
                            fragmentOpcode = 0x1
                            fragments.reset()
                            fragments.write(payload)
                        }
                    }
                    0x2 -> {
                        if (!fin) {
                            fragmentOpcode = 0x2
                            fragments.reset()
                            fragments.write(payload)
                        }
                    }
                    0x8 -> {
                        val code = if (payload.size >= 2)
                            ((payload[0].toInt() and 0xff) shl 8) or (payload[1].toInt() and 0xff)
                        else 1000
                        close(code)
                        break
                    }
                    0x9 -> sendFrame(0xA, payload)
                    0xA -> Unit
                    else -> {
                        close(1002)
                        break
                    }
                }
            }
        }

        private fun handleText(raw: String) {
            try {
                onClientText(this, raw)
            } catch (_: Exception) {
                sendText("{\"type\":\"error\",\"message\":\"Invalid request.\"}")
            }
        }

        fun sendText(text: String) = sendFrame(0x1, text.toByteArray(StandardCharsets.UTF_8))

        private fun sendFrame(opcode: Int, payload: ByteArray) {
            if (!open) return
            synchronized(outputLock) {
                if (!open) return
                try {
                    output.write(0x80 or opcode)
                    when {
                        payload.size < 126 -> output.write(payload.size)
                        payload.size <= 65535 -> {
                            output.write(126)
                            output.write((payload.size ushr 8) and 0xff)
                            output.write(payload.size and 0xff)
                        }
                        else -> {
                            output.write(127)
                            val size = payload.size.toLong()
                            for (shift in 7 downTo 0) output.write(((size ushr (8 * shift)) and 0xff).toInt())
                        }
                    }
                    output.write(payload)
                    output.flush()
                } catch (_: Exception) {
                    open = false
                    closeSocket()
                }
            }
        }

        private fun sendClose(code: Int) {
            if (!open) return
            synchronized(outputLock) {
                try {
                    output.write(0x88)
                    output.write(2)
                    output.write((code ushr 8) and 0xff)
                    output.write(code and 0xff)
                    output.flush()
                } catch (_: Exception) {
                }
            }
        }

        fun close(code: Int = 1000) {
            if (!open) return
            sendClose(code)
            open = false
            closeSocket()
        }

        fun closeSocket() {
            if (!closed.compareAndSet(false, true)) return
            open = false
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun onClientText(conn: Connection, raw: String) {
        val message = JSONObject(raw)
        synchronized(lock) {
            if (!running || !connections.contains(conn)) return
            val type = message.opt("type") as? String
            val id = conn.peerId
            if (type == "hello" && id == null) {
                val candidate = message.opt("id") as? String ?: return
                val nameValue = message.opt("name")
                val platformValue = message.opt("platform")
                val trustedValue = message.opt("trusted")
                val signature = message.opt("signature") as? String ?: return
                if (
                    !HEX_ID.matches(candidate) || nameValue !is String ||
                    platformValue !is String || trustedValue !is JSONArray
                ) return
                val canonical = "{\"challenge\":${jsQuote(conn.challenge)}," +
                    "\"name\":${jsQuote(nameValue)}," +
                    "\"platform\":${jsQuote(platformValue)}," +
                    "\"trusted\":${jsJsonValue(trustedValue)}}"
                if (!Ed25519.verify(candidate, canonical, signature)) return
                // Replace a stale connection with the same verified identity
                // (e.g. a previous TCP session that died silently on Wi-Fi).
                clients[candidate]?.conn?.close()
                val trusted = LinkedHashSet<String>()
                for (index in 0 until trustedValue.length()) {
                    val entry = trustedValue.opt(index) as? String
                    if (entry != null && HEX_ID.matches(entry) && trusted.size < 200) trusted.add(entry)
                }
                conn.peerId = candidate
                clients[candidate] = Peer(conn, nameValue.take(80), platformValue.take(30), trusted)
                updateLocked()
                return
            }
            val peerId = id ?: return
            val peer = clients[peerId] ?: return
            if (peer.conn !== conn) return
            when (type) {
                "invite" -> {
                    val now = clock()
                    if (peer.lastInvite != 0L && now - peer.lastInvite < 1000) return
                    peer.lastInvite = now
                    val iterator = invites.entries.iterator()
                    while (iterator.hasNext()) {
                        val entry = iterator.next()
                        if (entry.value.id == peerId || entry.value.expires < now) iterator.remove()
                    }
                    val code = randomHex(6).uppercase(Locale.US)
                    val expires = now + 180000
                    invites[code] = Invite(peerId, expires)
                    conn.sendText(
                        JSONObject().put("type", "invite").put("code", code).put("expires", expires).toString()
                    )
                }
                "join" -> {
                    val now = clock()
                    if (peer.lastJoin != 0L && now - peer.lastJoin < 700) return
                    peer.lastJoin = now
                    val pendingIterator = pending.entries.iterator()
                    while (pendingIterator.hasNext()) {
                        if (pendingIterator.next().value.expires < now) pendingIterator.remove()
                    }
                    val code = (message.opt("code") as? String).orEmpty().trim().uppercase(Locale.US)
                    val invite = invites[code]
                    if (
                        invite == null || invite.expires < now || invite.id == peerId ||
                        !clients.containsKey(invite.id)
                    ) {
                        conn.sendText(
                            JSONObject().put("type", "error")
                                .put("message", "Pairing code is invalid or expired.").toString()
                        )
                        return
                    }
                    invites.remove(code)
                    val token = randomHex(16)
                    val verifyBytes = ByteArray(4)
                    random.nextBytes(verifyBytes)
                    val verifyNumber = (((verifyBytes[0].toLong() and 0xff) shl 24) or
                        ((verifyBytes[1].toLong() and 0xff) shl 16) or
                        ((verifyBytes[2].toLong() and 0xff) shl 8) or
                        (verifyBytes[3].toLong() and 0xff)) % 1000000L
                    val verify = verifyNumber.toString().padStart(6, '0')
                    pending[token] = Pending(listOf(peerId, invite.id), mutableSetOf(), now + 120000)
                    for (participant in listOf(peerId, invite.id)) {
                        val other = if (participant == peerId) invite.id else peerId
                        val otherPeer = clients[other] ?: continue
                        val target = clients[participant]?.conn ?: continue
                        val reply = JSONObject()
                            .put("type", "verify")
                            .put("token", token)
                            .put("role", if (participant == invite.id) "initiator" else "joiner")
                            .put("verify", verify)
                            .put("device", JSONObject().put("id", other).put("name", otherPeer.name).put("platform", otherPeer.platform))
                        target.sendText(reply.toString())
                    }
                }
                "confirm" -> {
                    val token = message.opt("token") as? String ?: return
                    val pendingPair = pending[token] ?: return
                    if (peerId !in pendingPair.ids || pendingPair.expires < clock()) return
                    if (message.opt("accept") != true) {
                        pending.remove(token)
                        for (participant in pendingPair.ids) {
                            clients[participant]?.conn?.sendText(
                                JSONObject().put("type", "error").put("message", "Pairing declined.").toString()
                            )
                        }
                        return
                    }
                    pendingPair.accepted.add(peerId)
                    if (pendingPair.accepted.size == 2) {
                        pending.remove(token)
                        for (participant in pendingPair.ids) {
                            val other = pendingPair.ids.first { it != participant }
                            val first = clients[participant]
                            val second = clients[other]
                            if (first != null && second != null) {
                                first.trusted.add(other)
                                first.conn.sendText(
                                    JSONObject().put("type", "paired").put(
                                        "device",
                                        JSONObject().put("id", other).put("name", second.name).put("platform", second.platform)
                                    ).toString()
                                )
                            }
                        }
                        updateLocked()
                    }
                }
                "remove" -> {
                    val target = message.opt("target") as? String
                    if (target != null) peer.trusted.remove(target)
                    updateLocked()
                }
                "signal" -> {
                    val target = message.opt("target") as? String ?: return
                    val targetPeer = clients[target] ?: return
                    if (target !in peer.trusted || peerId !in targetPeer.trusted) return
                    val data = rawTopLevelValue(raw, "data") ?: "null"
                    val nonce = rawTopLevelValue(raw, "nonce") ?: "null"
                    val signature = rawTopLevelValue(raw, "signature") ?: "null"
                    targetPeer.conn.sendText(
                        "{\"type\":\"signal\",\"from\":${jsQuote(peerId)}," +
                            "\"data\":$data,\"nonce\":$nonce,\"signature\":$signature}"
                    )
                }
            }
        }
    }

    private fun updateLocked() {
        for ((id, peer) in clients) {
            val devices = JSONArray()
            for ((otherId, other) in clients) {
                if (otherId != id && peer.trusted.contains(otherId) && other.trusted.contains(id)) {
                    devices.put(
                        JSONObject().put("id", otherId).put("name", other.name).put("platform", other.platform)
                    )
                }
            }
            peer.conn.sendText(JSONObject().put("type", "devices").put("devices", devices).toString())
        }
    }

    companion object {
        private const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        private val HEX_ID = Regex("^[a-f0-9]{64}$")
    }
}
