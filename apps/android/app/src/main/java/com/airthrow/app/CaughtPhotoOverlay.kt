package com.airthrow.app

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

object CaughtPhotoOverlay {
    private val main=Handler(Looper.getMainLooper())
    private var view:LinearLayout?=null
    fun clear(context:Context){
        main.post{view?.let{try{context.getSystemService(WindowManager::class.java).removeView(it)}catch(_:Exception){};view=null}}
    }
    fun progress(context:Context){
        if(!Settings.canDrawOverlays(context)||context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)return
        main.post{
            val wm=context.getSystemService(WindowManager::class.java)
            view?.let{try{wm.removeView(it)}catch(_:Exception){}}
            val panel=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER;setPadding(24,24,24,24);setBackgroundColor(0xfff8df4e.toInt());elevation=12f}
            panel.addView(ProgressBar(context))
            panel.addView(TextView(context).apply{text="Catching your photo…";textSize=17f;setTextColor(Color.BLACK);setPadding(0,12,0,0)})
            panel.addView(Button(context).apply{text="Hide";setOnClickListener{clear(context)}})
            val params=WindowManager.LayoutParams((context.resources.displayMetrics.widthPixels*.65).toInt(),WindowManager.LayoutParams.WRAP_CONTENT,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,PixelFormat.TRANSLUCENT).apply{gravity=Gravity.CENTER}
            try{wm.addView(panel,params);view=panel;main.postDelayed({if(view===panel)clear(context)},25000)}catch(_:Exception){}
        }
    }
    fun show(context:Context,uri:Uri) {
        if(!Settings.canDrawOverlays(context)||context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)return
        if(context.contentResolver.getType(uri)?.startsWith("image/")!=true)return
        Thread {
            val image=try{ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver,uri)){decoder,info,_->
                val factor=minOf(1f,800f/maxOf(info.size.width,info.size.height))
                decoder.setTargetSize(maxOf(1,(info.size.width*factor).toInt()),maxOf(1,(info.size.height*factor).toInt()))
            }}catch(_:Exception){return@Thread}
            main.post {
                if(!Settings.canDrawOverlays(context)||context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)return@post
                val wm=context.getSystemService(WindowManager::class.java)
                view?.let{try{wm.removeView(it)}catch(_:Exception){}}
                val panel=LinearLayout(context).apply {
                    orientation=LinearLayout.VERTICAL;setPadding(16,16,16,16);setBackgroundColor(0xfff8f7ef.toInt());elevation=12f
                }
                val title=TextView(context).apply{text="CAUGHT! • AirThrow";textSize=22f;setTextColor(Color.BLACK);setPadding(8,8,8,8)}
                panel.addView(title)
                val picture=ImageView(context).apply{setImageBitmap(image);adjustViewBounds=true;scaleType=ImageView.ScaleType.FIT_CENTER}
                panel.addView(picture,LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,(context.resources.displayMetrics.heightPixels*.42).toInt()))
                fun dismiss(){if(view===panel){try{wm.removeView(panel)}catch(_:Exception){};view=null}}
                val actions=LinearLayout(context)
                actions.addView(Button(context).apply{text="Open photo";setOnClickListener{
                    try{context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,context.contentResolver.getType(uri)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))}catch(_:Exception){}
                    dismiss()
                }},LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f))
                actions.addView(Button(context).apply{text="Close";setOnClickListener{dismiss()}},LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1f))
                panel.addView(actions)
                val params=WindowManager.LayoutParams((context.resources.displayMetrics.widthPixels*.85).toInt(),WindowManager.LayoutParams.WRAP_CONTENT,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,PixelFormat.TRANSLUCENT).apply{gravity=Gravity.CENTER}
                try{wm.addView(panel,params);view=panel;main.postDelayed({dismiss()},25000)}catch(_:Exception){}
            }
        }.start()
    }
}
