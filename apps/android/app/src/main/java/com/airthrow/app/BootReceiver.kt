package com.airthrow.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if(intent.action!=Intent.ACTION_BOOT_COMPLETED)return
        val preferences=context.getSharedPreferences("airthrow",Context.MODE_PRIVATE)
        if(!preferences.getBoolean("listen_at_boot",false)||preferences.getString("host","").isNullOrBlank())return
        try { context.startForegroundService(Intent(context,AirThrowService::class.java)) } catch(_:Exception) {}
    }
}
