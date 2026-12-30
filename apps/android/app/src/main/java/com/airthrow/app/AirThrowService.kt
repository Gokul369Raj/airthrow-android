package com.airthrow.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder

/**
 * Foreground listener/host service. It deliberately does not stop when the
 * activity is swiped from recents, and its onDestroy does not tear down Catch
 * or the detached WebView runtime. Only the explicit Stop action shuts down.
 */
class AirThrowService : Service() {
    override fun onCreate() {
        super.onCreate()
        createChannels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "STOP") {
            getSharedPreferences("airthrow", MODE_PRIVATE).edit()
                .putBoolean("listen_at_boot", false)
                .putBoolean("catch_enabled", false)
                .apply()
            CatchCameraService.armed = false
            stopService(Intent(this, CatchCameraService::class.java))
            AirThrowRuntime.stop()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        startForeground(100, buildNotification(this, "Active on local Wi-Fi"))
        val session = AirThrowRuntime.get(this)
        session.restoreConnection()
        getSystemService(NotificationManager::class.java).notify(
            100,
            buildNotification(this, session.backgroundLabel()),
        )
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Swiping the task away must keep hosting, signaling and Catch alive.
        super.onTaskRemoved(rootIntent)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        // Do not call AirThrowRuntime.stop() here: the system may recreate a
        // sticky service, and the Catch camera / detached WebView live in the
        // runtime independently of this service instance.
        super.onDestroy()
    }

    companion object {
        fun createChannels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(
                    "airthrow_service",
                    "AirThrow background",
                    NotificationManager.IMPORTANCE_LOW,
                )
            )
            manager.createNotificationChannel(
                NotificationChannel(
                    "airthrow_transfers",
                    "File transfers",
                    NotificationManager.IMPORTANCE_DEFAULT,
                )
            )
            manager.createNotificationChannel(
                NotificationChannel(
                    "airthrow_photos",
                    "Caught photos",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "Photos caught in the background, tap to open in AirThrow"
                    enableVibration(true)
                }
            )
        }

        fun buildNotification(context: Context, label: String): Notification {
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val quick = PendingIntent.getActivity(
                context,
                2,
                Intent(context, MainActivity::class.java).setAction("com.airthrow.app.QUICK_GRAB"),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val stop = PendingIntent.getService(
                context,
                1,
                Intent(context, AirThrowService::class.java).setAction("STOP"),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            return Notification.Builder(context, "airthrow_service")
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle("AirThrow is active")
                .setContentText("$label · Swipe-away stays on")
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(
                    Notification.Action.Builder(
                        android.R.drawable.ic_menu_share,
                        "Grab photo",
                        quick,
                    ).build()
                )
                .addAction(
                    Notification.Action.Builder(
                        android.R.drawable.ic_menu_close_clear_cancel,
                        "Stop AirThrow",
                        stop,
                    ).build()
                )
                .build()
        }

        fun notifyPhoto(context: Context, name: String, id: String) {
            createChannels(context)
            val open = PendingIntent.getActivity(
                context,
                ("photo:" + id).hashCode(),
                Intent(context, MainActivity::class.java)
                    .setAction("com.airthrow.app.OPEN_ARRIVAL")
                    .putExtra("receipt_id", id)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = Notification.Builder(context, "airthrow_photos")
                .setSmallIcon(android.R.drawable.ic_menu_gallery)
                .setContentTitle("Photo received")
                .setContentText("$name · Tap to open in AirThrow")
                .setContentIntent(open)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .build()
            try {
                context.getSystemService(NotificationManager::class.java).notify(103, notification)
            } catch (_: SecurityException) {
            }
        }

        fun notifyTransfer(context: Context, title: String, body: String) {
            createChannels(context)
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val notification = Notification.Builder(context, "airthrow_transfers")
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title)
                .setContentText(body)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            try {
                context.getSystemService(NotificationManager::class.java).notify(101, notification)
            } catch (_: SecurityException) {
            }
        }
    }
}
