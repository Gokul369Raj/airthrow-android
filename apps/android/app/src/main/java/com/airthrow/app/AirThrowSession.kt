package com.airthrow.app

import android.content.Context
import android.content.Intent
import android.content.ContentValues
import android.content.MutableContextWrapper
import android.net.Uri
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.*
import android.widget.FrameLayout
import android.widget.Toast
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.util.LruCache
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import org.json.JSONArray
import java.io.File
import java.io.RandomAccessFile
import java.io.ByteArrayInputStream
import android.graphics.BitmapFactory
import android.graphics.Bitmap
import java.util.concurrent.ConcurrentHashMap
import java.io.OutputStream
import java.io.ByteArrayOutputStream
import java.util.UUID
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.Response
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties

object AirThrowRuntime {
    private var active:AirThrowSession?=null
    fun get(context:Context):AirThrowSession = active ?: AirThrowSession(context.applicationContext).also { active=it }
    fun peek():AirThrowSession?=active
    fun stop(){active?.shutdownForUserStop()}
}

class AirThrowSession(private val context:Context) {
    private val main=Handler(Looper.getMainLooper())
    private val preferences=context.getSharedPreferences("airthrow",Context.MODE_PRIVATE)
    private val wrapper=MutableContextWrapper(context)
    private var activity: MainActivity?=null
    private val assetOrigin="https://appassets.androidplatform.net"
    private val http=OkHttpClient.Builder().pingInterval(20,TimeUnit.SECONDS).connectTimeout(8,TimeUnit.SECONDS).build()
    @Volatile private var socket:WebSocket?=null
    private var loaded=false
    private var listening=false
    private var galleryPending=false
    private val thumbCache=LruCache<String,ByteArray>(160)
    private var trustedOrigin=preferences.getString("host","").orEmpty()
    private var pairCode=""
    private var hostId=preferences.getString("hostId","").orEmpty()
    private val discoveryManager=context.getSystemService(NsdManager::class.java)
    private var discovery: NsdManager.DiscoveryListener?=null
    private val shared=mutableListOf<Uri>()
    private val shareCache=ConcurrentHashMap<String,File>()
    private val downloads=mutableMapOf<String, Pair<Uri,OutputStream>>()
    private var hosting=preferences.getBoolean("hosting",false)
    private var shareOrigin=""
    private var hostServer:SignalingHost?=null
    private var nsdRegistration:NsdManager.RegistrationListener?=null
    @Volatile private var pairingPending=false
    private var arrivalPendingId:String?=null
    val savedHost:String get()=if(hosting&&shareOrigin.isNotBlank())shareOrigin else if(hosting)trustedOrigin else trustedOrigin
    val isHosting:Boolean get()=hosting
    val isHostActive:Boolean get()=hosting&&hostServer!=null
    val isConfigured:Boolean get()=hosting||trustedOrigin.isNotBlank()
    fun backgroundLabel():String=when{
        hosting&&shareOrigin.isNotBlank()->"Hosting on $shareOrigin"
        hosting->"Hosting on this phone"
        trustedOrigin.isNotBlank()->"Connected to $trustedOrigin"
        else->"Listening on local Wi-Fi"
    }

    private val web:WebView
    init {
        if ((context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)
            WebView.setWebContentsDebuggingEnabled(true)
        val assets=WebViewAssetLoader.Builder().addPathHandler("/",WebViewAssetLoader.AssetsPathHandler(context)).build()
        web=WebView(wrapper).apply {
            settings.javaScriptEnabled=true
            settings.domStorageEnabled=true
            settings.allowFileAccess=false
            settings.allowContentAccess=true
            // Camera streams in a WebView are blocked without a visible user
            // gesture unless autoplay is allowed; Android would otherwise
            // reject video.play() and hand tracking would never receive frames.
            settings.mediaPlaybackRequiresUserGesture=false
            // Keep the renderer at foreground priority after the activity is
            // swiped away; the foreground services keep signaling and Catch
            // alive while the detached WebView handles protocol messages.
            setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT,false)
            addJavascriptInterface(NativeBridge(),"AirThrowAndroid")
            webViewClient=object:WebViewClient(){
                override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest)=request.url.host!="appassets.androidplatform.net"
                override fun shouldInterceptRequest(view:WebView,request:WebResourceRequest):WebResourceResponse? {
                    val url=request.url
                    if(url.host=="appassets.androidplatform.net"){
                        if(url.path?.startsWith("/__airthrow_thumb/")==true){
                            val id=url.lastPathSegment?.toLongOrNull()
                            if(id!=null){
                                val uri=android.content.ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,id)
                                val bytes=thumbnailBytes(uri)
                                if(bytes!=null)return WebResourceResponse("image/jpeg",null,200,"OK",mapOf("Cache-Control" to "public, max-age=31536000, immutable"),ByteArrayInputStream(bytes))
                            }
                            return WebResourceResponse("text/plain","UTF-8",404,"Not Found",emptyMap(),ByteArrayInputStream(ByteArray(0)))
                        }
                        return assets.shouldInterceptRequest(url)
                    }
                    return WebResourceResponse("text/plain","UTF-8",null)
                }
                override fun onPageStarted(view:WebView,url:String,favicon:android.graphics.Bitmap?){loaded=false}
            }
            webChromeClient=object:WebChromeClient(){
                override fun onShowFileChooser(view:WebView,callback:ValueCallback<Array<Uri>>,params:FileChooserParams):Boolean = activity?.chooseFiles(callback,params) ?: false
                override fun onPermissionRequest(request:PermissionRequest){
                    main.post{val current=activity;if(current!=null&&request.origin.host=="appassets.androidplatform.net"&&request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE))current.requestCamera(request) else request.deny()}
                }
            }
        }
        web.loadUrl("$assetOrigin/index.html")
        restoreConnection()
    }
    fun attach(current:MainActivity,container:FrameLayout){
        (web.parent as? ViewGroup)?.removeView(web)
        activity=current;wrapper.baseContext=current
        container.addView(web,FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT))
        web.onResume()
    }
    fun detach(current:MainActivity){
        if(activity!==current)return
        (web.parent as? ViewGroup)?.removeView(web)
        activity=null;wrapper.baseContext=context
    }
    fun nativeCatchStatus(message:String){web.evaluateJavascript("window.airthrowNativeCatchStatus && window.airthrowNativeCatchStatus(${JSONObject.quote(message)})",null)}
    fun nativeCatch(){web.evaluateJavascript("window.airthrowNativeCatch && window.airthrowNativeCatch()",null)}
    fun nativeCatchStopped(){web.evaluateJavascript("window.airthrowNativeCatchStopped && window.airthrowNativeCatchStopped()",null)}
    fun nativeCatchStarted(){web.evaluateJavascript("window.airthrowNativeCatchStarted && window.airthrowNativeCatchStarted()",null)}
    fun nativeCatchError(message:String){web.evaluateJavascript("window.airthrowNativeCatchError && window.airthrowNativeCatchError(${JSONObject.quote(message)})",null)}
    fun pauseCamera(){web.evaluateJavascript("window.airthrowPauseCamera && window.airthrowPauseCamera()",null)}
    fun requestBack(onUnhandled:()->Unit){
        main.post{
            web.evaluateJavascript("(window.airthrowHandleBack && window.airthrowHandleBack()) ? 'true' : 'false'"){ result ->
                if(result!="\"true\"")onUnhandled()
            }
        }
    }
    fun openGallery(){
        galleryPending=true
        if(!loaded)return
        main.post{
            if(!galleryPending)return@post
            galleryPending=false
            web.evaluateJavascript("window.airthrowOpenGallery && window.airthrowOpenGallery()",null)
        }
    }
    fun galleryPermissionResult(granted:Boolean){
        main.post{web.evaluateJavascript("window.airthrowGalleryPermission && window.airthrowGalleryPermission(${if(granted) "true" else "false"})",null)}
    }
    private fun thumbnailBytes(uri:Uri):ByteArray?{
        val key=uri.toString()
        synchronized(thumbCache){thumbCache.get(key)?.let{return it}}
        return try{
            val bitmap=context.contentResolver.loadThumbnail(uri,android.util.Size(480,480),null)?:return null
            val opaque=if(bitmap.hasAlpha()){
                val composed=Bitmap.createBitmap(bitmap.width,bitmap.height,Bitmap.Config.ARGB_8888)
                val canvas=android.graphics.Canvas(composed)
                canvas.drawColor(android.graphics.Color.WHITE)
                canvas.drawBitmap(bitmap,0f,0f,null)
                bitmap.recycle()
                composed
            }else bitmap
            val output=ByteArrayOutputStream()
            opaque.compress(Bitmap.CompressFormat.JPEG,84,output)
            opaque.recycle()
            val bytes=output.toByteArray()
            synchronized(thumbCache){thumbCache.put(key,bytes)}
            bytes
        }catch(_:Exception){null}
    }
    private fun primaryLanAddress():String?{
        val candidates=mutableListOf<Pair<Int,String>>()
        try{
            for(ni in Collections.list(NetworkInterface.getNetworkInterfaces())){
                if(!ni.isUp||ni.isLoopback)continue
                for(address in Collections.list(ni.inetAddresses)){
                    if(address !is Inet4Address||address.isLoopbackAddress||address.isLinkLocalAddress)continue
                    val ip=address.hostAddress?:continue
                    if(!NetAddress.isLanCandidate(ni.name,ip))continue
                    val name=ni.name.lowercase(Locale.US)
                    var score=100
                    if(name.startsWith("wlan")||name.startsWith("ap")||name.startsWith("swlan")||name.startsWith("eth")||name.startsWith("p2p"))score=0
                    score+=when{ip.startsWith("192.168.")->1;ip.startsWith("10.")->2;else->3}
                    candidates.add(score to ip)
                }
            }
        }catch(_:Exception){}
        return candidates.sortedWith(compareBy({it.first},{it.second})).firstOrNull()?.second
    }

    private fun flushPairing(){
        if(!loaded||!pairingPending)return
        pairingPending=false
        main.post{if(loaded)web.evaluateJavascript("window.airthrowOpenPair && window.airthrowOpenPair()",null)}
    }

    private fun storedArrivalId():String?{
        val id=preferences.getString("pending_arrival_id",null) ?: return null
        val at=preferences.getLong("pending_arrival_at",0L)
        if(System.currentTimeMillis()-at>15*60*1000L){
            preferences.edit().remove("pending_arrival_id").remove("pending_arrival_at").apply()
            return null
        }
        return id
    }

    /** Show the full-screen "Caught!" photo view inside the app. */
    private fun flushArrival(){
        if(!loaded)return
        val id=arrivalPendingId ?: storedArrivalId()
        if(id.isNullOrBlank())return
        arrivalPendingId=null
        main.post{
            if(loaded)web.evaluateJavascript("window.airthrowOpenArrival && window.airthrowOpenArrival(${JSONObject.quote(id)})",null)
        }
    }

    fun openArrival(id:String?){
        val target=id?.takeIf{it.isNotBlank()} ?: storedArrivalId() ?: return
        arrivalPendingId=target
        main.post{if(loaded)flushArrival()}
    }

    private fun launchArrivalActivity(id:String){
        try{
            val intent=Intent(context,MainActivity::class.java)
                .setAction("com.airthrow.app.OPEN_ARRIVAL")
                .putExtra("receipt_id",id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            context.startActivity(intent)
        }catch(_:Exception){}
    }
    fun showPairing(open:Boolean){
        if(!open)return
        pairingPending=true
        flushPairing()
    }

    private fun registerNsd(port:Int){
        if(nsdRegistration!=null||hostId.isBlank())return
        val manager=context.getSystemService(NsdManager::class.java)?:return
        val info=NsdServiceInfo().apply{
            serviceName="AirThrow "+hostId.take(8)
            serviceType="_airthrow._tcp."
            this.port=port
            setAttribute("id",hostId)
        }
        val listener=object:NsdManager.RegistrationListener{
            override fun onServiceRegistered(info:NsdServiceInfo){}
            override fun onRegistrationFailed(info:NsdServiceInfo,errorCode:Int){nsdRegistration=null}
            override fun onServiceUnregistered(info:NsdServiceInfo){nsdRegistration=null}
            override fun onUnregistrationFailed(info:NsdServiceInfo,errorCode:Int){nsdRegistration=null}
        }
        nsdRegistration=listener
        try{manager.registerService(info,NsdManager.PROTOCOL_DNS_SD,listener)}catch(_:Exception){nsdRegistration=null}
    }

    private fun unregisterNsd(){
        val current=nsdRegistration?:return
        nsdRegistration=null
        try{context.getSystemService(NsdManager::class.java)?.unregisterService(current)}catch(_:Exception){}
    }

    private fun closeHostServer(){
        try{hostServer?.stop()}catch(_:Exception){}
        hostServer=null
        unregisterNsd()
    }

    private fun stopHostingInternal(clearConfig:Boolean){
        closeHostServer()
        hosting=false
        pairingPending=false
        shareOrigin=""
        if(clearConfig){trustedOrigin="";preferences.edit().putBoolean("hosting",false).remove("host").remove("hostId").apply()}
        else preferences.edit().putBoolean("hosting",false).apply()
    }

    fun restoreConnection(){
        if(hosting){
            if(hostServer==null&&!startHosting(false))return
            if(hostServer!=null){listening=true;notifyHost()}
            return
        }
        if(trustedOrigin.isNotBlank()){listening=true;notifyHost();discoverHost()}
    }

    fun startHosting(openPair:Boolean=true):Boolean{
        if(hosting&&hostServer!=null){listening=true;notifyHost();if(openPair)showPairing(true);return true}
        val address=primaryLanAddress()?:return false
        val server=SignalingHost(5173)
        val bound=try{server.start()}catch(_:Exception){return false}
        val own=preferences.getString("ownHostId","").orEmpty().ifBlank{UUID.randomUUID().toString().also{preferences.edit().putString("ownHostId",it).apply()}}
        discovery?.let{try{discoveryManager.stopServiceDiscovery(it)}catch(_:Exception){}};discovery=null
        closeHostServer()
        hostServer=server
        hosting=true
        hostId=own
        trustedOrigin="http://127.0.0.1:$bound"
        shareOrigin="http://$address:$bound"
        pairCode=""
        listening=true
        preferences.edit().putString("host",trustedOrigin).putString("hostId",own).putBoolean("hosting",true).apply()
        registerNsd(bound)
        notifyHost()
        if(openPair)showPairing(true)
        return true
    }

    fun stopHostingByUser(){
        stopHostingInternal(true)
        listening=false
        pairCode=""
        discovery?.let{try{discoveryManager.stopServiceDiscovery(it)}catch(_:Exception){}};discovery=null
        preferences.edit().putBoolean("catch_enabled",false).putBoolean("listen_at_boot",false).apply()
        CatchCameraService.armed=false
        context.stopService(Intent(context,CatchCameraService::class.java))
        context.stopService(Intent(context,AirThrowService::class.java))
        web.evaluateJavascript("window.airthrowDisconnect && window.airthrowDisconnect()",null)
        socket?.cancel();socket=null
    }

    fun shutdownForUserStop(){
        if(hosting)stopHostingInternal(true) else closeHostServer()
        listening=false
        preferences.edit().putBoolean("catch_enabled",false).apply()
        CatchCameraService.armed=false
        context.stopService(Intent(context,CatchCameraService::class.java))
        discovery?.let{try{discoveryManager.stopServiceDiscovery(it)}catch(_:Exception){}};discovery=null
        web.evaluateJavascript("window.airthrowDisconnect && window.airthrowDisconnect()",null)
        socket?.cancel();socket=null
    }

    fun connect(raw:String):Boolean {
        val uri=Uri.parse(if(raw.contains("://"))raw else "http://$raw")
        val host=uri.host.orEmpty()
        if(uri.scheme !in listOf("http","https")||!NetAddress.isPrivateIpv4(host)||uri.userInfo!=null)return false
        closeHostServer()
        hosting=false
        pairingPending=false
        shareOrigin=""
        trustedOrigin="${uri.scheme}://$host:${if(uri.port==-1)if(uri.scheme=="https")443 else 80 else uri.port}"
        pairCode=uri.getQueryParameter("pair").orEmpty()
        val proposedId=uri.getQueryParameter("hostId")
        hostId=if(proposedId!=null&&proposedId.matches(Regex("[a-fA-F0-9-]{36}")))proposedId else ""
        preferences.edit().putString("host",trustedOrigin).putString("hostId",hostId).putBoolean("hosting",false).apply()
        discovery?.let{try{discoveryManager.stopServiceDiscovery(it)}catch(_:Exception){}};discovery=null
        listening=true;notifyHost();discoverHost()
        return true
    }

    private fun notifyHost(){
        if(!loaded||!listening||trustedOrigin.isBlank())return
        web.evaluateJavascript("window.airthrowConnect && window.airthrowConnect(${JSONObject.quote(trustedOrigin)},${JSONObject.quote(pairCode)},${JSONObject.quote(hostId)},${JSONObject.quote(if(hosting)shareOrigin else "")})",null)
        pairCode=""
    }

    @Suppress("DEPRECATION")
    private fun discoverHost(){
        if(hostId.isBlank()||discovery!=null)return
        val listener=object:NsdManager.DiscoveryListener{
            override fun onDiscoveryStarted(type:String){}
            override fun onStartDiscoveryFailed(type:String,error:Int){discovery=null}
            override fun onStopDiscoveryFailed(type:String,error:Int){discovery=null}
            override fun onDiscoveryStopped(type:String){discovery=null}
            override fun onServiceLost(info:NsdServiceInfo){}
            override fun onServiceFound(info:NsdServiceInfo){
                if(!info.serviceName.contains(hostId.take(8)))return
                try{discoveryManager.resolveService(info,object:NsdManager.ResolveListener{
                    override fun onResolveFailed(info:NsdServiceInfo,error:Int){}
                    override fun onServiceResolved(resolved:NsdServiceInfo){
                        val id=resolved.attributes["id"]?.toString(Charsets.UTF_8)
                        val address=resolved.host?.hostAddress?:return
                        if(id!=hostId||!address.contains('.'))return
                        main.post{val current="http://$address:${resolved.port}";if(listening&&current!=trustedOrigin){trustedOrigin=current;preferences.edit().putString("host",current).apply();notifyHost()}}
                    }
                })}catch(_:Exception){}
            }
        }
        discovery=listener
        try{discoveryManager.discoverServices("_airthrow._tcp.",NsdManager.PROTOCOL_DNS_SD,listener)}catch(_:Exception){discovery=null}
    }
    @Suppress("DEPRECATION")
    fun collectShare(intent:Intent){
        if(intent.action==Intent.ACTION_SEND)intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let{shared.add(it)}
        if(intent.action==Intent.ACTION_SEND_MULTIPLE)intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let{shared.addAll(it)}
        if(intent.action in listOf(Intent.ACTION_SEND,Intent.ACTION_SEND_MULTIPLE))intent.clipData?.let{clip->for(index in 0 until clip.itemCount){val uri=clip.getItemAt(index).uri;if(uri!=null&&!shared.contains(uri))shared.add(uri)}}
        deliverShared()
    }
    private fun deliverShared(){
        if(!loaded||shared.isEmpty())return
        val items=shared.toList();shared.clear()
        Thread{
            val batch=JSONArray()
            for(uri in items)try{
                if(uri.scheme!="content")continue
                val name=context.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else "shared-file"}?:"shared-file"
                val type=context.contentResolver.getType(uri)?:"application/octet-stream"
                val id=UUID.randomUUID().toString()
                val directory=File(context.cacheDir,"airthrow-shared").apply{mkdirs()}
                directory.listFiles()?.filter{System.currentTimeMillis()-it.lastModified()>24*60*60*1000L&&!shareCache.containsValue(it)}?.forEach{it.delete()}
                val target=File(directory,id)
                try{context.contentResolver.openInputStream(uri)?.use{input->target.outputStream().use{input.copyTo(it)}}?:continue}catch(error:Exception){target.delete();throw error}
                shareCache[id]=target
                val item=JSONObject().put("id",id).put("name",name).put("type",type).put("size",target.length())
                if(type.startsWith("image/")){
                    try{
                        val bitmap=android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(target)){decoder,info,_->
                            val scale=minOf(1f,720f/maxOf(info.size.width,info.size.height))
                            decoder.setTargetSize(maxOf(1,(info.size.width*scale).toInt()),maxOf(1,(info.size.height*scale).toInt()))
                        }
                        val output=ByteArrayOutputStream();bitmap.compress(Bitmap.CompressFormat.JPEG,75,output);bitmap.recycle()
                        item.put("preview","data:image/jpeg;base64,"+Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP))
                    }catch(_:Exception){}
                }
                batch.put(item)
            }catch(_:Exception){main.post{Toast.makeText(context,"Unable to open shared file",Toast.LENGTH_SHORT).show()}}
            if(batch.length()>0)main.post{web.evaluateJavascript("window.airthrowShareBatch && window.airthrowShareBatch($batch)",null)}
        }.start()
    }
    private fun identityKey():javax.crypto.SecretKey {
        val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        val existing=store.getKey("airthrow-identity",null) as? javax.crypto.SecretKey
        if(existing!=null)return existing
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply{
            init(KeyGenParameterSpec.Builder("airthrow-identity",KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    inner class NativeBridge {
        @JavascriptInterface fun startCatch(){
            main.post {
                val current=activity
                if(current==null||current.isFinishing||current.isDestroyed){nativeCatchError("Open AirThrow to enable the Catch camera.");nativeCatchStopped();return@post}
                current.startCatchWithPermission()
            }
        }
        @JavascriptInterface fun setCatchArmed(value:Boolean){CatchCameraService.armed=value}
        @JavascriptInterface fun stopCatch(){main.post{
            preferences.edit().putBoolean("catch_enabled",false).apply()
            CatchCameraService.armed=false
            context.stopService(Intent(context,CatchCameraService::class.java))
        }}
        @JavascriptInterface fun isCatchActive():Boolean=preferences.getBoolean("catch_enabled",false)
        @JavascriptInterface fun setFullscreen(enabled:Boolean,dark:Boolean){main.post{activity?.applyFullscreen(enabled,dark)}}
        @JavascriptInterface fun hasGalleryPermission():Boolean=activity?.hasGalleryPermission()?:false
        @JavascriptInterface fun requestGalleryPermission(){main.post{activity?.requestGalleryPermission()}}
        @JavascriptInterface fun openAppSettings(){main.post{
            val current=activity?:return@post
            try{current.startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+context.packageName)))}catch(_:Exception){}
        }}
        @JavascriptInterface fun choosePhoto(uri:String){main.post{
            try{
                val parsed=Uri.parse(uri)
                val type=context.contentResolver.getType(parsed)?:"image/*"
                if(parsed.scheme=="content"&&type.startsWith("image/"))collectShare(Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM,parsed).setType(type))
                else Toast.makeText(context,"Unable to open photo",Toast.LENGTH_SHORT).show()
            }catch(_:Exception){Toast.makeText(context,"Unable to open photo",Toast.LENGTH_SHORT).show()}
        }}
        @JavascriptInterface fun listPhotos(limit:Int):String{
            val allowed=activity?.hasGalleryPermission()?:false
            if(!allowed)return JSONObject().put("granted",false).put("photos",JSONArray()).toString()
            return try{
                val photos=JSONArray()
                val projection=arrayOf(MediaStore.Images.Media._ID,MediaStore.Images.Media.DISPLAY_NAME,MediaStore.Images.Media.SIZE,MediaStore.Images.Media.MIME_TYPE,MediaStore.Images.Media.DATE_ADDED)
                context.contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,projection,null,null,"${MediaStore.Images.Media.DATE_ADDED} DESC")?.use{cursor->
                    val idColumn=cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
                    val nameColumn=cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
                    val sizeColumn=cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE)
                    val typeColumn=cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE)
                    val addedColumn=cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED)
                    val max=limit.coerceIn(1,120)
                    var count=0
                    while(cursor.moveToNext()&&count<max){
                        val id=cursor.getLong(idColumn)
                        val uri=android.content.ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,id)
                        val thumbUrl="$assetOrigin/__airthrow_thumb/$id"
                        photos.put(JSONObject().put("uri",uri.toString()).put("thumbUrl",thumbUrl).put("name",cursor.getString(nameColumn)?:"photo").put("size",cursor.getLong(sizeColumn)).put("type",cursor.getString(typeColumn)?:"image/jpeg").put("date",cursor.getLong(addedColumn)*1000L))
                        count++
                    }
                }
                JSONObject().put("granted",true).put("photos",photos).toString()
            }catch(error:Exception){
                JSONObject().put("granted",true).put("photos",JSONArray()).put("error",error.message?:"Unable to read photos").toString()
            }
        }
        @JavascriptInterface fun enablePhotoOverlay(){main.post{
            if(android.provider.Settings.canDrawOverlays(context)){
                Toast.makeText(context,"Auto-open over other apps is already allowed.",Toast.LENGTH_SHORT).show();return@post
            }
            val current=activity?:return@post
            try{current.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,Uri.parse("package:"+context.packageName)))}catch(_:Exception){}
        }}
        @JavascriptInterface fun hasOverlayPermission():Boolean=android.provider.Settings.canDrawOverlays(context)
        @JavascriptInterface fun showCatchProgress(){main.post{if(activity?.hasWindowFocus()!=true)CaughtPhotoOverlay.progress(context)}}
        @JavascriptInterface fun clearCatchOverlay(){CaughtPhotoOverlay.clear(context)}
        @JavascriptInterface fun previewReceived(id:String):String{
            val saved=preferences.getString("received-"+id,null)?:return ""
            val uri=Uri.parse(saved)
            if(context.contentResolver.getType(uri)?.startsWith("image/")!=true)return ""
            return try{
                val bitmap=android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(context.contentResolver,uri)){decoder,info,_->
                    val scale=minOf(1f,800f/maxOf(info.size.width,info.size.height))
                    decoder.setTargetSize(maxOf(1,(info.size.width*scale).toInt()),maxOf(1,(info.size.height*scale).toInt()))
                }
                val output=ByteArrayOutputStream();bitmap.compress(Bitmap.CompressFormat.JPEG,85,output);bitmap.recycle()
                "data:image/jpeg;base64,"+Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP)
            }catch(_:Exception){""}
        }
        @JavascriptInterface fun showCaughtPhoto(id:String){
            val saved=preferences.getString("received-"+id,null)?:return
            val uri=Uri.parse(saved)
            val name=preferences.getString("received-name-"+id,"Photo")?:"Photo"
            preferences.edit().putString("pending_arrival_id",id).putLong("pending_arrival_at",System.currentTimeMillis()).apply()
            main.post{
                // Foreground: the renderer already switches to the Caught! photo view.
                if(activity?.hasWindowFocus()==true&&activity?.isFinishing!=true)return@post
                // Background: open AirThrow automatically. With "Display over other
                // apps" granted Android allows this; if an OEM still blocks it, the
                // animated full-screen photo overlay opens instead.
                launchArrivalActivity(id)
                try{AirThrowService.notifyPhoto(context,name,id)}catch(_:Exception){}
                main.postDelayed({
                    if(activity?.hasWindowFocus()!=true)CaughtPhotoOverlay.show(context,uri,id)
                },900)
            }
        }
        @JavascriptInterface fun receivedName(id:String):String=preferences.getString("received-name-"+id,"Photo")?:"Photo"
        @JavascriptInterface fun clearPendingArrival(){preferences.edit().remove("pending_arrival_id").remove("pending_arrival_at").apply()}

        @JavascriptInterface fun readShared(id:String,offset:Long,length:Int):String?{
            val source=shareCache[id]?:return null
            if(offset<0||length<0||length>65536||offset>source.length())return null
            return try{RandomAccessFile(source,"r").use{file->file.seek(offset);val bytes=ByteArray(minOf(length.toLong(),source.length()-offset).toInt());file.readFully(bytes);Base64.encodeToString(bytes,Base64.NO_WRAP)}}catch(_:Exception){null}
        }
        @JavascriptInterface fun openReceived(id:String){
            val saved=preferences.getString("received-"+id,null)?:return
            val uri=Uri.parse(saved)
            main.post{try{val view=Intent(Intent.ACTION_VIEW).setDataAndType(uri,context.contentResolver.getType(uri)?:"application/octet-stream").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK);context.startActivity(view)}catch(_:Exception){Toast.makeText(context,"Find the received file in Downloads",Toast.LENGTH_LONG).show()}}
        }
        @JavascriptInterface fun ready(){main.post{loaded=true;notifyHost();deliverShared();flushPairing();flushArrival();if(galleryPending){galleryPending=false;web.evaluateJavascript("window.airthrowOpenGallery && window.airthrowOpenGallery()",null)}}}
        @JavascriptInterface fun loadIdentity():String {
            return try{
                val value=preferences.getString("identity",null)?:return ""
                val split=value.split(":");val cipher=Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE,identityKey(),GCMParameterSpec(128,Base64.decode(split[0],Base64.NO_WRAP)))
                String(cipher.doFinal(Base64.decode(split[1],Base64.NO_WRAP)),Charsets.UTF_8)
            }catch(_:Exception){""}
        }
        @JavascriptInterface fun saveIdentity(value:String):Boolean {
            return try{val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,identityKey())
                val encrypted=Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)),Base64.NO_WRAP)
                preferences.edit().putString("identity",Base64.encodeToString(cipher.iv,Base64.NO_WRAP)+":"+encrypted).commit()
            }catch(_:Exception){false}
        }
        @JavascriptInterface fun openSignal(){
            if(trustedOrigin.isBlank()||!listening)return
            socket?.cancel()
            val target=trustedOrigin.replaceFirst("https://","wss://").replaceFirst("http://","ws://")+"/signal"
            try{
                socket=http.newWebSocket(Request.Builder().url(target).build(),object:WebSocketListener(){
                    override fun onOpen(webSocket:WebSocket,response:Response){dispatch(webSocket,"open","")}
                    override fun onMessage(webSocket:WebSocket,text:String){dispatch(webSocket,"message",text)}
                    override fun onFailure(webSocket:WebSocket,t:Throwable,response:Response?){dispatch(webSocket,"close","")}
                    override fun onClosed(webSocket:WebSocket,code:Int,reason:String){dispatch(webSocket,"close","")}
                })
            }catch(_:Exception){dispatch(null,"close","")}
        }
        @JavascriptInterface fun sendSignal(message:String):Boolean=socket?.send(message)?:false
        @JavascriptInterface fun closeSignal(){socket?.cancel();socket=null}
        private fun dispatch(source:WebSocket?,type:String,value:String){main.post{if(source==null||socket===source)web.evaluateJavascript("window.airthrowSignalEvent && window.airthrowSignalEvent(${JSONObject.quote(type)},${JSONObject.quote(value)})",null)}}
        @JavascriptInterface fun notifyTransfer(title:String,body:String){AirThrowService.notifyTransfer(context,title.take(80),body.take(180))}
        @JavascriptInterface @Synchronized fun begin(name:String,mime:String):String {
            val safe=name.substringAfterLast('/').substringAfterLast('\\').take(180).ifBlank{"received-file"}
            val values=ContentValues().apply{put(MediaStore.Downloads.DISPLAY_NAME,safe);put(MediaStore.Downloads.MIME_TYPE,if(mime.contains("/")&&mime.length<100)mime else "application/octet-stream");put(MediaStore.Downloads.IS_PENDING,1)}
            val uri=context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values)?:return ""
            val stream=context.contentResolver.openOutputStream(uri)?:run{context.contentResolver.delete(uri,null,null);return ""}
            val id=UUID.randomUUID().toString();downloads[id]=Pair(uri,stream);return id
        }
        @JavascriptInterface @Synchronized fun chunk(id:String,encoded:String):Boolean{
            if(encoded.length>100000)return false
            return try{downloads[id]?.second?.write(Base64.decode(encoded,Base64.DEFAULT))?:return false;true}catch(_:Exception){false}
        }
        @JavascriptInterface @Synchronized fun end(id:String,success:Boolean):String{
            val entry=downloads.remove(id)?:return ""
            entry.second.close()
            if(!success){context.contentResolver.delete(entry.first,null,null);return ""}
            context.contentResolver.update(entry.first,ContentValues().apply{put(MediaStore.Downloads.IS_PENDING,0)},null,null)
            val name=context.contentResolver.query(entry.first,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use{if(it.moveToFirst())it.getString(0) else "Received file"}?:"Received file"
            preferences.edit().putString("received-"+id,entry.first.toString()).putString("received-name-"+id,name).apply()
            val receipt=JSONObject().put("id",id).put("name",name)
            if(context.contentResolver.getType(entry.first)?.startsWith("image/")==true){
                try{val bitmap=context.contentResolver.loadThumbnail(entry.first,android.util.Size(112,112),null);val output=ByteArrayOutputStream();bitmap.compress(Bitmap.CompressFormat.JPEG,65,output);bitmap.recycle();receipt.put("preview","data:image/jpeg;base64,"+Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP))}catch(_:Exception){}
            }
            return receipt.toString()
        }
    }
}
