package com.airthrow.app

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.animation.OvershootInterpolator
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.max
import kotlin.math.min

/**
 * Overlay shown over other apps when a caught photo arrives while AirThrow is
 * in the background (or if Android blocks the automatic activity launch).
 * It animates fist → open palm → thrown photo and opens AirThrow on tap.
 */
object CaughtPhotoOverlay {
    private val main=Handler(Looper.getMainLooper())
    private var view:View?=null
    private var shownBitmap:Bitmap?=null

    private fun dp(context:Context,value:Int)=(value*context.resources.displayMetrics.density).toInt()
    private fun rounded(color:Int,radiusPx:Int,strokePx:Int=0,strokeColor:Int=0)=GradientDrawable().apply{
        setColor(color);cornerRadius=radiusPx.toFloat()
        if(strokePx>0)setStroke(strokePx,strokeColor)
    }

    fun clear(context:Context){
        main.post{
            view?.let{try{context.getSystemService(WindowManager::class.java).removeView(it)}catch(_:Exception){}}
            view=null
            shownBitmap?.let{try{it.recycle()}catch(_:Exception){}}
            shownBitmap=null
        }
    }

    fun progress(context:Context){
        if(!Settings.canDrawOverlays(context)||context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)return
        main.post{
            val wm=context.getSystemService(WindowManager::class.java)
            view?.let{try{wm.removeView(it)}catch(_:Exception){}}
            val card=LinearLayout(context).apply{
                orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER
                setPadding(dp(context,22),dp(context,16),dp(context,22),dp(context,14))
                background=rounded(0xff181b13.toInt(),dp(context,22),dp(context,2),0xfff8df4e.toInt())
                elevation=dp(context,10).toFloat()
            }
            val hands=TextView(context).apply{
                text="✊  →  🖐";textSize=32f;gravity=Gravity.CENTER;setTextColor(Color.WHITE)
            }
            val label=TextView(context).apply{
                text="Catching your photo…";textSize=15f;gravity=Gravity.CENTER
                setTextColor(0xfff8df4e.toInt());setPadding(0,dp(context,8),0,dp(context,8))
            }
            val hide=TextView(context).apply{
                text="Hide";textSize=12f;gravity=Gravity.CENTER;setTextColor(0xffb3b7a9.toInt())
                setPadding(dp(context,10),dp(context,6),dp(context,10),dp(context,4))
                setOnClickListener{clear(context)}
            }
            card.addView(hands);card.addView(label);card.addView(hide)
            val params=WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply{gravity=Gravity.CENTER}
            try{
                wm.addView(card,params);view=card
                for(property in listOf("scaleX","scaleY")){
                    ObjectAnimator.ofFloat(hands,property,1f,1.16f).apply{
                        duration=380;repeatCount=ValueAnimator.INFINITE;repeatMode=ValueAnimator.REVERSE
                    }.start()
                }
            }catch(_:Exception){}
            main.postDelayed({if(view===card)clear(context)},30000)
        }
    }

    fun show(context:Context,uri:Uri,id:String=""){
        if(!Settings.canDrawOverlays(context)||context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)return
        if(context.contentResolver.getType(uri)?.startsWith("image/")!=true)return
        Thread{
            val image=try{
                ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver,uri)){decoder,info,_->
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE)
                    val scale=min(1f,min(1440f/info.size.width,1920f/info.size.height).coerceAtLeast(0.01f))
                    decoder.setTargetSize(max(1,(info.size.width*scale).toInt()),max(1,(info.size.height*scale).toInt()))
                }
            }catch(_:Exception){null}
            if(image==null)return@Thread
            main.post{
                if(!Settings.canDrawOverlays(context)||context.getSystemService(KeyguardManager::class.java).isKeyguardLocked){image.recycle();return@post}
                val wm=context.getSystemService(WindowManager::class.java)
                view?.let{try{wm.removeView(it)}catch(_:Exception){}}
                shownBitmap?.let{try{it.recycle()}catch(_:Exception){}}
                shownBitmap=image
                val metrics=context.resources.displayMetrics
                val root=FrameLayout(context).apply{setBackgroundColor(0xf50d0f0b.toInt());isClickable=true}
                val panel=LinearLayout(context).apply{
                    orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER_HORIZONTAL
                    setPadding(dp(context,16),dp(context,42),dp(context,16),dp(context,22))
                }
                val hands=TextView(context).apply{
                    text="✊  →  🖐";textSize=30f;gravity=Gravity.CENTER;setTextColor(0xfff8df4e.toInt())
                }
                val title=TextView(context).apply{
                    text="CAUGHT!";textSize=30f;typeface=Typeface.DEFAULT_BOLD;letterSpacing=0.06f
                    gravity=Gravity.CENTER;setTextColor(0xfff8df4e.toInt())
                }
                val subtitle=TextView(context).apply{
                    text="Tap the photo to open AirThrow";textSize=13f;gravity=Gravity.CENTER
                    setTextColor(0xffc9cdbf.toInt());setPadding(0,dp(context,4),0,dp(context,14))
                }
                panel.addView(hands);panel.addView(title);panel.addView(subtitle)
                val picture=ImageView(context).apply{
                    setImageBitmap(image);scaleType=ImageView.ScaleType.FIT_CENTER;adjustViewBounds=true
                    setOnClickListener{openApp(context,id);clear(context)}
                }
                panel.addView(picture,LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,(metrics.heightPixels*0.58f).toInt()))
                fun actionButton(label:String,bg:Int,fg:Int,action:()->Unit)=Button(context).apply{
                    text=label;isAllCaps=false;textSize=15f;setTextColor(fg);typeface=Typeface.DEFAULT_BOLD
                    setPadding(0,0,0,0)
                    background=rounded(bg,dp(context,14),dp(context,2),0xff0d0f0b.toInt())
                    setOnClickListener{action()}
                }
                val actions=LinearLayout(context).apply{orientation=LinearLayout.HORIZONTAL;gravity=Gravity.CENTER}
                actions.addView(actionButton("Open in AirThrow",0xfff8df4e.toInt(),0xff17190f.toInt()){openApp(context,id);clear(context)},LinearLayout.LayoutParams(0,dp(context,52),1f).apply{marginEnd=dp(context,8)})
                actions.addView(actionButton("Close",0xff24271f.toInt(),Color.WHITE){clear(context)},LinearLayout.LayoutParams(0,dp(context,52),1f))
                panel.addView(actions,LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT).apply{topMargin=dp(context,12)})
                root.addView(panel,FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,FrameLayout.LayoutParams.MATCH_PARENT))
                // The caught photo flies out of the hand into full view.
                root.alpha=0f
                picture.scaleX=0.22f;picture.scaleY=0.22f;picture.alpha=0f
                picture.translationY=dp(context,190).toFloat();picture.rotation=-10f
                val params=WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
                ).apply{gravity=Gravity.TOP or Gravity.START}
                try{
                    wm.addView(root,params);view=root
                    root.animate().alpha(1f).setDuration(180).start()
                    hands.animate().scaleX(1.22f).scaleY(1.22f).setDuration(240).setStartDelay(100).withEndAction{
                        hands.animate().scaleX(1f).scaleY(1f).setDuration(220).start()
                    }.start()
                    picture.animate().scaleX(1f).scaleY(1f).alpha(1f).translationY(0f).rotation(0f)
                        .setStartDelay(130).setDuration(740).setInterpolator(OvershootInterpolator(0.85f)).start()
                }catch(_:Exception){
                    try{image.recycle()}catch(_:Exception){}
                    shownBitmap=null;return@post
                }
                main.postDelayed({if(view===root)clear(context)},30000)
            }
        }.start()
    }

    private fun openApp(context:Context,id:String){
        try{
            val intent=Intent(context,MainActivity::class.java)
                .setAction("com.airthrow.app.OPEN_ARRIVAL")
                .putExtra("receipt_id",id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            context.startActivity(intent)
        }catch(_:Exception){}
    }
}
