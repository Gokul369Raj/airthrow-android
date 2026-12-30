package com.airthrow.app

import net.i2p.crypto.eddsa.EdDSAEngine
import net.i2p.crypto.eddsa.EdDSAPrivateKey
import net.i2p.crypto.eddsa.spec.EdDSANamedCurveTable
import net.i2p.crypto.eddsa.spec.EdDSAPrivateKeySpec
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class SignalingHostTest {
    private val curve = EdDSANamedCurveTable.getByName(EdDSANamedCurveTable.ED_25519)

    private class Identity(seed: ByteArray, val curve: net.i2p.crypto.eddsa.spec.EdDSANamedCurveSpec) {
        val privateKey = EdDSAPrivateKey(EdDSAPrivateKeySpec(seed, curve))
        val id: String = bytesToHex(privateKey.abyte)

        fun sign(message: String): String {
            val engine = EdDSAEngine(MessageDigest.getInstance("SHA-512"))
            engine.initSign(privateKey)
            engine.update(message.toByteArray(StandardCharsets.UTF_8))
            return bytesToHex(engine.sign())
        }
    }

    private fun identity(): Identity {
        val seed = ByteArray(32)
        SecureRandom().nextBytes(seed)
        return Identity(seed, curve)
    }

    private class TestClient(port: Int, name: String) {
        val queue = LinkedBlockingQueue<String>()
        var lastRaw = ""
        val name = name
        private val ready = CompletableFuture<Unit>()
        private val http = OkHttpClient()
        private val socket: WebSocket = http.newWebSocket(
            Request.Builder().url("ws://127.0.0.1:$port/signal").build(),
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    ready.complete(Unit)
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    queue.offer(text)
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(1000, "")
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    ready.completeExceptionally(t)
                }
            },
        )

        init {
            ready.get(4, TimeUnit.SECONDS)
        }

        fun send(json: String) {
            assertTrue("Could not send $json", socket.send(json))
        }

        fun next(timeoutMs: Long = 3000): JSONObject {
            val message = queue.poll(timeoutMs, TimeUnit.MILLISECONDS)
                ?: throw AssertionError("Timed out waiting for $name message")
            lastRaw = message
            return JSONObject(message)
        }

        fun awaitType(type: String): JSONObject {
            val deadline = System.currentTimeMillis() + 4000
            while (System.currentTimeMillis() < deadline) {
                val message = next(4000)
                if (message.optString("type") == type) return message
            }
            throw AssertionError("$name never received $type")
        }

        fun hello(identity: Identity) {
            val challenge = awaitType("challenge").getString("challenge")
            val canonical = "{\"challenge\":${jsQuote(challenge)}," +
                "\"name\":${jsQuote(name)},\"platform\":\"Android\",\"trusted\":[]}"
            send(
                "{\"type\":\"hello\",\"id\":${jsQuote(identity.id)},\"name\":${jsQuote(name)}," +
                    "\"platform\":\"Android\",\"trusted\":[],\"signature\":${jsQuote(identity.sign(canonical))}}"
            )
        }

        fun close() {
            try {
                socket.close(1000, "")
            } catch (_: Exception) {
            }
            http.dispatcher.executorService.shutdown()
            http.connectionPool.evictAll()
        }
    }

    @Test
    fun verifiesNobleEd25519Vector() {
        val message = "{\"challenge\":\"${"a".repeat(64)}\",\"name\":\"Test Phone\"," +
            "\"platform\":\"Android\",\"trusted\":[]}"
        val id = "27140461f39350d41557c5f9083b1fd252dd9c751beef038cf86f25b6cb348d5"
        val signature = "f88c69c6c67f67e91d49777052f90c877584b5f92183c31a967cc038976ec29c" +
            "48d79fe988b667ad7154c8785c2affff35a237c1397cfbea1c8cc9984fbb8009"
        assertTrue(Ed25519.verify(id, message, signature))
        assertFalse(Ed25519.verify(id, message.replace("Test Phone", "Test Phone!"), signature))
        assertFalse(Ed25519.verify(id, message, signature.dropLast(2) + "00"))
    }

    @Test
    fun enforcesLocalPrivateAddressRules() {
        assertTrue(NetAddress.isLocalAddress("127.0.0.1"))
        assertTrue(NetAddress.isLocalAddress("192.168.1.22"))
        assertTrue(NetAddress.isLocalAddress("10.0.0.8"))
        assertTrue(NetAddress.isLocalAddress("172.20.1.2"))
        assertTrue(NetAddress.isLocalAddress("::ffff:192.168.1.4"))
        assertTrue(NetAddress.isLocalAddress("fe80::1"))
        assertTrue(NetAddress.isLocalAddress("fd00::10"))
        assertFalse(NetAddress.isLocalAddress("8.8.8.8"))
        assertFalse(NetAddress.isLocalAddress("172.40.0.1"))
        assertFalse(NetAddress.isLocalAddress("192.169.1.1"))
        assertTrue(NetAddress.isPrivateIpv4("192.168.1.9"))
        assertFalse(NetAddress.isPrivateIpv4("127.0.0.1"))
        assertFalse(NetAddress.isPrivateIpv4("example.com"))
        assertTrue(NetAddress.isLanCandidate("wlan0", "192.168.1.7"))
        assertFalse(NetAddress.isLanCandidate("rmnet_data0", "10.20.30.40"))
        assertFalse(NetAddress.isLanCandidate("wlan0", "169.254.1.2"))
    }

    @Test
    fun extractsRawNestedJsonWithoutReordering() {
        val raw = "{\"type\":\"signal\",\"data\":{\"z\":1,\"description\":{\"type\":\"offer\",\"sdp\":\"a\\\"b\"}},\"nonce\":\"n\"}"
        assertEquals(
            "{\"z\":1,\"description\":{\"type\":\"offer\",\"sdp\":\"a\\\"b\"}}",
            rawTopLevelValue(raw, "data"),
        )
        assertEquals("\"n\"", rawTopLevelValue(raw, "nonce"))
        assertNull(rawTopLevelValue(raw, "missing"))
    }

    @Test
    fun pairsDevicesAndRelaysVerbatimSignedSignals() {
        val host = SignalingHost(preferredPort = 0)
        val port = host.start()
        assertTrue(port > 0)
        val a = TestClient(port, "Host Phone")
        val b = TestClient(port, "Guest Phone")
        val idA = identity()
        val idB = identity()
        try {
            a.hello(idA)
            a.awaitType("devices")
            b.hello(idB)
            b.awaitType("devices")
            a.awaitType("devices")

            a.send("{\"type\":\"invite\"}")
            val invite = a.awaitType("invite")
            val code = invite.getString("code")
            assertTrue(code.matches(Regex("[0-9A-F]{12}")))
            assertTrue(invite.getLong("expires") > System.currentTimeMillis())

            b.send("{\"type\":\"join\",\"code\":\"$code\"}")
            val verifyA = a.awaitType("verify")
            val verifyB = b.awaitType("verify")
            assertEquals("initiator", verifyA.getString("role"))
            assertEquals("joiner", verifyB.getString("role"))
            assertEquals(verifyA.getString("token"), verifyB.getString("token"))
            assertEquals(idB.id, verifyA.getJSONObject("device").getString("id"))
            assertEquals("Guest Phone", verifyA.getJSONObject("device").getString("name"))
            assertEquals("Host Phone", verifyB.getJSONObject("device").getString("name"))

            val token = verifyA.getString("token")
            a.send("{\"type\":\"confirm\",\"token\":\"$token\",\"accept\":true}")
            b.send("{\"type\":\"confirm\",\"token\":\"$token\",\"accept\":true}")
            val pairedA = a.awaitType("paired")
            val pairedB = b.awaitType("paired")
            assertEquals(idB.id, pairedA.getJSONObject("device").getString("id"))
            assertEquals(idA.id, pairedB.getJSONObject("device").getString("id"))
            val devicesA = a.awaitType("devices")
            assertEquals(idB.id, devicesA.getJSONArray("devices").getJSONObject(0).getString("id"))
            val devicesB = b.awaitType("devices")
            assertEquals(idA.id, devicesB.getJSONArray("devices").getJSONObject(0).getString("id"))

            val data = "{\"handoff\":\"offer\",\"z\":1,\"token\":\"0123456789abcdef0123456789abcdef\",\"size\":42}"
            val nonce = "00112233445566778899aabbccddeeff"
            val signed = "{\"target\":${jsQuote(idB.id)},\"data\":$data,\"nonce\":${jsQuote(nonce)}}"
            val signature = idA.sign(signed)
            a.send(
                "{\"type\":\"signal\",\"target\":${jsQuote(idB.id)},\"data\":$data," +
                    "\"nonce\":${jsQuote(nonce)},\"signature\":${jsQuote(signature)}}"
            )
            val relay = b.awaitType("signal")
            assertEquals(idA.id, relay.getString("from"))
            assertEquals(nonce, relay.getString("nonce"))
            assertEquals(signature, relay.getString("signature"))
            assertEquals(data, rawTopLevelValue(b.lastRaw, "data"))
            assertTrue(Ed25519.verify(idA.id, signed, relay.getString("signature")))

            // Removing the trust edge stops further relays.
            a.send("{\"type\":\"remove\",\"target\":${jsQuote(idB.id)}}")
            a.awaitType("devices")
            b.awaitType("devices")
            a.send(
                "{\"type\":\"signal\",\"target\":${jsQuote(idB.id)},\"data\":{\"handoff\":\"cancel\"}," +
                    "\"nonce\":\"n2\",\"signature\":\"00\"}"
            )
            assertNull(b.queue.poll(350, TimeUnit.MILLISECONDS))
        } finally {
            a.close()
            b.close()
            host.stop()
        }
    }

    @Test
    fun rejectsInvalidHelloAndDeclinedPairing() {
        val host = SignalingHost(preferredPort = 0)
        val port = host.start()
        val a = TestClient(port, "A")
        val b = TestClient(port, "B")
        val c = TestClient(port, "C")
        val idA = identity()
        val idB = identity()
        val idC = identity()
        try {
            // Invalid signature must never authenticate.
            val challenge = a.awaitType("challenge").getString("challenge")
            a.send(
                "{\"type\":\"hello\",\"id\":${jsQuote(idA.id)},\"name\":\"A\",\"platform\":\"Android\"," +
                    "\"trusted\":[],\"signature\":\"${"00".repeat(64)}\"}"
            )
            a.send("{\"type\":\"invite\"}")
            assertNull(a.queue.poll(350, TimeUnit.MILLISECONDS))

            // A fresh connection works after the failed one.
            val a2 = TestClient(port, "A2")
            a2.hello(idA)
            a2.awaitType("devices")
            b.hello(idB)
            b.awaitType("devices")
            a2.awaitType("devices")

            a2.send("{\"type\":\"invite\"}")
            val code = a2.awaitType("invite").getString("code")
            b.send("{\"type\":\"join\",\"code\":\"$code\"}")
            val verifyA = a2.awaitType("verify")
            val verifyB = b.awaitType("verify")
            val token = verifyA.getString("token")
            assertEquals(token, verifyB.getString("token"))
            b.send("{\"type\":\"confirm\",\"token\":\"$token\",\"accept\":false}")
            assertEquals("Pairing declined.", a2.awaitType("error").getString("message"))
            assertEquals("Pairing declined.", b.awaitType("error").getString("message"))

            // C is not trusted and cannot inject a signal.
            c.hello(idC)
            c.awaitType("devices")
            b.awaitType("devices")
            a2.awaitType("devices")
            c.send(
                "{\"type\":\"signal\",\"target\":${jsQuote(idB.id)},\"data\":{\"x\":1}," +
                    "\"nonce\":\"n\",\"signature\":\"00\"}"
            )
            assertNull(b.queue.poll(350, TimeUnit.MILLISECONDS))
            a2.close()
            c.close()
        } finally {
            a.close()
            b.close()
            host.stop()
        }
    }
}
