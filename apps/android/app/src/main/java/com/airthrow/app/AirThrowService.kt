package com.airthrow.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.Build

class AirThrowService : Service() {
    override fun onCreate() {
        super.onCreate()
        createChannels(this)
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "STOP") {
            getSharedPreferences("airthrow",MODE_PRIVATE).edit().putBoolean("listen_at_boot",false).apply()
            AirThrowRuntime.stop()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val quick = PendingIntent.getActivity(this,2,Intent(this,MainActivity::class.java).setAction("com.airthrow.app.QUICK_GRAB"),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 1, Intent(this, AirThrowService::class.java).setAction("STOP"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = Notification.Builder(this, "airthrow_service")
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("AirThrow is ready")
            .setContentText("Listening for paired devices · Catch camera is separately controlled")
            .setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(android.R.drawable.ic_menu_share,"Grab photo",quick).build())
            .addAction(Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stop).build())
            .build()
        startForeground(100, notification)
        AirThrowRuntime.get(this).restoreConnection()
        return START_STICKY
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onDestroy() { AirThrowRuntime.stop(); super.onDestroy() }
    companion object {
        fun createChannels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel("airthrow_service","AirThrow background",NotificationManager.IMPORTANCE_LOW))
            manager.createNotificationChannel(NotificationChannel("airthrow_transfers","File transfers",NotificationManager.IMPORTANCE_DEFAULT))
        }
        fun notifyTransfer(context:Context,title:String,body:String) {
            createChannels(context)
            val open = PendingIntent.getActivity(context,0,Intent(context,MainActivity::class.java),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val notification=Notification.Builder(context,"airthrow_transfers").setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle(title).setContentText(body).setContentIntent(open).setAutoCancel(true).build()
            try { context.getSystemService(NotificationManager::class.java).notify(101,notification) } catch (_:SecurityException) {}
        }
    }
}
