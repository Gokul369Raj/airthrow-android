package com.airthrow.app

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.net.Uri
import android.provider.Settings
import android.widget.*
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import com.google.zxing.integration.android.IntentIntegrator

class MainActivity : Activity() {
    private lateinit var session: AirThrowSession
    private lateinit var address: EditText
    private lateinit var hostButton: Button
    private lateinit var buttons: LinearLayout
    private lateinit var rootView: LinearLayout
    private lateinit var webContainer: FrameLayout
    private var picker: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PermissionRequest? = null
    private var pendingCatchStart = false
    private var fullscreenActive = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        session = AirThrowRuntime.get(this)
        rootView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xfff8f7ef.toInt())
            setPadding(14.dp, 30.dp, 14.dp, 12.dp)
        }
        address = EditText(this).apply {
            hint = "Wi-Fi host address (192.168.x.x:5173)"
            setSingleLine()
            setText(session.savedHost)
            setTextColor(Color.BLACK)
            textSize = 14f
        }
        buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val connect = actionButton("Connect", 0xfff8df4e.toInt()) { connect(address.text.toString()) }
        val scan = actionButton("Scan QR", 0xffc5ed81.toInt()) { IntentIntegrator(this).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE).setPrompt("Scan AirThrow pairing QR").initiateScan() }
        hostButton = actionButton("Host", 0xffffb38a.toInt()) { toggleHost() }
        buttons.addView(connect, LinearLayout.LayoutParams(0,48.dp,1f).apply { marginEnd=6.dp })
        buttons.addView(scan, LinearLayout.LayoutParams(0,48.dp,1f).apply { marginEnd=6.dp })
        buttons.addView(hostButton, LinearLayout.LayoutParams(0,48.dp,1f))
        webContainer = FrameLayout(this)
        rootView.addView(address)
        rootView.addView(buttons)
        rootView.addView(webContainer, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(rootView)
        rootView.setOnApplyWindowInsetsListener { view, insets ->
            if (fullscreenActive) {
                if (Build.VERSION.SDK_INT >= 35) {
                    val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                    view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                } else view.setPadding(0, 0, 0, 0)
            } else if (Build.VERSION.SDK_INT >= 35) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(14.dp + bars.left, bars.top + 14.dp, 14.dp + bars.right, bars.bottom + 12.dp)
            } else view.setPadding(14.dp, 30.dp, 14.dp, 12.dp)
            insets
        }
        session.attach(this,webContainer)
        handleIncoming(intent)
        if(intent.action==Intent.ACTION_MAIN&&intent.hasCategory(Intent.CATEGORY_LAUNCHER))session.openGallery()
        if(session.savedHost.isNotBlank()) startListener()
        refreshTopBar(true)
        setupPermissions()
    }
    @Suppress("DEPRECATION")
    fun applyFullscreen(enabled: Boolean, dark: Boolean) {
        fullscreenActive = enabled
        val darkSurface = enabled && dark
        val background = when {
            !enabled -> 0xfff8f7ef.toInt()
            darkSurface -> 0xff10120e.toInt()
            else -> 0xffffffff.toInt()
        }
        rootView.setBackgroundColor(background)
        val visibility = if (enabled) View.GONE else View.VISIBLE
        address.visibility = visibility
        buttons.visibility = visibility
        window.statusBarColor = background
        window.navigationBarColor = background
        var flags = window.decorView.systemUiVisibility
        flags = if (darkSurface) flags and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv() else flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        if (Build.VERSION.SDK_INT >= 26) {
            flags = if (darkSurface) flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv() else flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        }
        window.decorView.systemUiVisibility = flags
        rootView.requestApplyInsets()
    }
    private val Int.dp : Int get() = (this * resources.displayMetrics.density).toInt()
    private fun actionButton(label:String,color:Int,action:()->Unit) = Button(this).apply {
        text=label;isAllCaps=false;setTextColor(Color.BLACK);typeface=Typeface.DEFAULT_BOLD;textSize=13f
        minWidth=0;minimumWidth=0;setPadding(4.dp,0,4.dp,0)
        background=GradientDrawable().apply{setColor(color);setStroke(2.dp,Color.BLACK)}
        setOnClickListener{action()}
    }
    private fun refreshTopBar(updateAddress:Boolean) {
        hostButton.text=if(session.isHostActive)"Stop host" else "Host"
        if(updateAddress&&session.isHostActive)address.setText(session.savedHost)
    }
    private fun toggleHost() {
        if(session.isHostActive){
            session.stopHostingByUser()
            address.setText("")
            refreshTopBar(false)
            Toast.makeText(this,"Hosting stopped.",Toast.LENGTH_SHORT).show()
            return
        }
        if(!session.startHosting(true)){
            Toast.makeText(this,"Join Wi-Fi or start a hotspot first, then tap Host.",Toast.LENGTH_LONG).show()
            return
        }
        address.setText(session.savedHost)
        startListener()
        refreshTopBar(false)
        Toast.makeText(this,"Hosting on "+session.savedHost+". Tap Host again to stop.",Toast.LENGTH_LONG).show()
    }
    private fun connect(raw:String) {
        if(!session.connect(raw)){Toast.makeText(this,"Enter a private Wi-Fi address such as 192.168.1.5:5173",Toast.LENGTH_LONG).show();return}
        address.setText(session.savedHost)
        startListener()
        refreshTopBar(false)
        Toast.makeText(this,"Connected. Pair with the code shown on the host.",Toast.LENGTH_SHORT).show()
    }
    private fun startListener() {
        getSharedPreferences("airthrow",MODE_PRIVATE).edit().putBoolean("listen_at_boot",true).apply()
        startForegroundService(Intent(this,AirThrowService::class.java))
    }
    private fun setupPermissions(){
        val prefs=getPreferences(0)
        if(prefs.getBoolean("setup_explained",false))return
        AlertDialog.Builder(this).setTitle("Set up AirThrow")
            .setMessage("Allow camera for hand gestures and notifications for receiving files while AirThrow runs in the background. Swiping AirThrow from recents keeps Catch and hosting alive; if your phone has an aggressive battery saver, set AirThrow to Unrestricted battery. When you enable Catch, AirThrow will also ask for \"Display over other apps\" so caught photos can open automatically on screen. Gallery items are shared through Android's Share menu.")
            .setPositiveButton("Continue"){_,_->
                prefs.edit().putBoolean("setup_explained",true).apply()
                val required=mutableListOf<String>()
                if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)required.add(Manifest.permission.CAMERA)
                if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)required.add(Manifest.permission.POST_NOTIFICATIONS)
                if(required.isNotEmpty())requestPermissions(required.toTypedArray(),22)
            }.setNegativeButton("Later",null).show()
    }
    fun chooseFiles(callback:ValueCallback<Array<Uri>>,params:WebChromeClient.FileChooserParams):Boolean {
        picker?.onReceiveValue(null);picker=callback
        try{startActivityForResult(params.createIntent(),12)}catch(_:Exception){picker?.onReceiveValue(null);picker=null}
        return true
    }
    fun requestCamera(request:PermissionRequest) {
        if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        else {pendingPermission=request;requestPermissions(arrayOf(Manifest.permission.CAMERA),21)}
    }
    fun startCatchWithPermission() {
        if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED){startCatchService();return}
        pendingCatchStart=true
        requestPermissions(arrayOf(Manifest.permission.CAMERA),24)
    }
    private fun galleryPermissions():Array<String> = when {
        Build.VERSION.SDK_INT>=34 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        Build.VERSION.SDK_INT>=33 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES)
        else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    fun hasGalleryPermission():Boolean =
        if(Build.VERSION.SDK_INT>=33)
            checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES)==PackageManager.PERMISSION_GRANTED||(Build.VERSION.SDK_INT>=34&&checkSelfPermission(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)==PackageManager.PERMISSION_GRANTED)
        else checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE)==PackageManager.PERMISSION_GRANTED
    fun requestGalleryPermission(){
        if(hasGalleryPermission()){session.galleryPermissionResult(true);return}
        val permissions=galleryPermissions()
        requestPermissions(permissions,25)
    }
    private fun startCatchService() {
        try {
            if(session.isConfigured)startListener()
            startForegroundService(Intent(this,CatchCameraService::class.java))
            ensureOverlayPrompt()
        }
        catch(error:Exception){
            session.nativeCatchError(error.message?:"Cannot start Catch camera")
            session.nativeCatchStopped()
        }
    }
    private fun ensureOverlayPrompt() {
        if (Settings.canDrawOverlays(this)) return
        val prefs = getSharedPreferences("airthrow", MODE_PRIVATE)
        if (prefs.getBoolean("overlay_prompted", false)) return
        prefs.edit().putBoolean("overlay_prompted", true).apply()
        AlertDialog.Builder(this)
            .setTitle("Auto-open caught photos")
            .setMessage("Allow AirThrow to display over other apps so a caught photo opens automatically on screen even when AirThrow is in the background or was swiped away.")
            .setPositiveButton("Allow") { _, _ ->
                try { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + packageName))) } catch (_: Exception) {}
            }
            .setNegativeButton("Not now", null)
            .show()
    }
    override fun onResume(){super.onResume();CaughtPhotoOverlay.clear(this);refreshTopBar(false)}
    override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,results:IntArray){
        super.onRequestPermissionsResult(requestCode,permissions,results)
        if(requestCode==21){val request=pendingPermission;pendingPermission=null;if(results.firstOrNull()==PackageManager.PERMISSION_GRANTED)request?.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request?.deny()}
        if(requestCode==24){
            val wanted=pendingCatchStart;pendingCatchStart=false
            if(results.firstOrNull()==PackageManager.PERMISSION_GRANTED)startCatchService()
            else if(wanted){session.nativeCatchError("Camera permission is required for Catch mode.");session.nativeCatchStopped()}
        }
        if(requestCode==25)session.galleryPermissionResult(hasGalleryPermission())
    }
    private fun handleIncoming(intent:Intent){
        when(intent.action){
            "com.airthrow.app.QUICK_GRAB"->session.openGallery()
            "com.airthrow.app.QUICK_THROW"->startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),23)
            "com.airthrow.app.OPEN_ARRIVAL"->session.openArrival(intent.getStringExtra("receipt_id"))
            Intent.ACTION_VIEW->{
                val uri=intent.data
                if(uri!=null)
                    session.collectShare(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM,uri).setType(intent.type?:contentResolver.getType(uri)))
            }
            else->session.collectShare(intent)
        }
    }
    override fun onNewIntent(intent:Intent){
        super.onNewIntent(intent);setIntent(intent)
        if(intent.action==Intent.ACTION_MAIN&&intent.hasCategory(Intent.CATEGORY_LAUNCHER))session.openGallery()
        else handleIncoming(intent)
    }
    override fun onActivityResult(request:Int,result:Int,data:Intent?){
        val scan=IntentIntegrator.parseActivityResult(request,result,data)
        if(scan!=null){scan.contents?.let{connect(it)};return}
        super.onActivityResult(request,result,data)
        if(request==12){picker?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));picker=null}
        if(request==23&&result==RESULT_OK&&data!=null){
            val items=ArrayList<Uri>()
            data.data?.let{items.add(it)}
            data.clipData?.let{clip->for(index in 0 until clip.itemCount)items.add(clip.getItemAt(index).uri)}
            if(items.isNotEmpty())session.collectShare(Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM,items))
        }
    }
    @Deprecated("Back closes AirThrow overlays before moving the running listener to the background")
    override fun onBackPressed(){
        session.requestBack {
            session.pauseCamera()
            moveTaskToBack(true)
        }
    }
    override fun onStop(){super.onStop();session.pauseCamera()}
    override fun onDestroy(){session.detach(this);super.onDestroy()}
}
