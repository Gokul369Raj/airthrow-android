package com.airthrow.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.os.Build
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.sqrt

/** User-started, visible camera service. No camera is started at boot. */
class CatchCameraService : LifecycleService() {
    private val worker = Executors.newSingleThreadExecutor()
    private var detector: HandLandmarker? = null
    private var provider: ProcessCameraProvider? = null
    private var analysis: ImageAnalysis? = null
    private var started = false
    @Volatile private var stopping = false
    private var lastFrame = 0L
    private var lastArmed = false
    private var fistSeen = false
    private var lastPose = ""
    private var stable = 0
    private val failing = AtomicBoolean(false)

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        val prefs = getSharedPreferences("airthrow", MODE_PRIVATE)
        if (intent?.action == "STOP") {
            stopping = true
            prefs.edit().putBoolean("catch_enabled", false).apply()
            stopSelf()
            return START_NOT_STICKY
        }
        // A null intent means Android recreated the sticky service. Only
        // resume the camera when Catch was enabled by the user.
        if (intent == null && !prefs.getBoolean("catch_enabled", false)) {
            stopSelf()
            return START_NOT_STICKY
        }
        prefs.edit().putBoolean("catch_enabled", true).apply()
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            prefs.edit().putBoolean("catch_enabled", false).apply()
            fail("Camera permission is required for Catch mode.")
            return START_NOT_STICKY
        }
        if (!started) {
            try {
                if(Build.VERSION.SDK_INT>=30)startForeground(102, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA) else startForeground(102,notification())
                started = true
                stopping = false
                AirThrowRuntime.get(this).nativeCatchStarted()
                startCamera()
            } catch (error: Exception) {
                prefs.edit().putBoolean("catch_enabled", false).apply()
                fail("Could not start Catch camera: " + (error.message ?: "camera unavailable"))
                return START_NOT_STICKY
            }
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Keep the camera and gesture detector running after the task is swiped.
        super.onTaskRemoved(rootIntent)
    }

    private fun notification(status:String="Show a fist then open your palm to catch a grabbed photo."): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("airthrow_catch", "AirThrow Catch camera", NotificationManager.IMPORTANCE_LOW))
        val stop = PendingIntent.getService(this, 14, Intent(this, CatchCameraService::class.java).setAction("STOP"), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val open = PendingIntent.getActivity(this, 15, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "airthrow_catch")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setContentTitle("AirThrow Catch camera is on")
            .setContentText(status)
            .setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Stop camera", stop).build())
            .build()
    }

    private fun startCamera() {
        worker.execute {
            try {
                detector = HandLandmarker.createFromOptions(this,
                    HandLandmarker.HandLandmarkerOptions.builder()
                        .setBaseOptions(BaseOptions.builder().setModelAssetPath("models/hand_landmarker.task").build())
                        .setRunningMode(RunningMode.VIDEO).setNumHands(1).build())
                ContextCompat.getMainExecutor(this).execute {
                    if (stopping) return@execute
                    val future = ProcessCameraProvider.getInstance(this)
                    future.addListener({
                        if(stopping)return@addListener
                        try {
                            val cameraProvider = future.get()
                            provider = cameraProvider
                            val useCase = ImageAnalysis.Builder()
                                .setTargetResolution(Size(640,480))
                                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                                .build()
                            analysis=useCase
                            useCase.setAnalyzer(worker, ::analyze)
                            cameraProvider.bindToLifecycle(this, CameraSelector.DEFAULT_FRONT_CAMERA, useCase)
                        } catch(error: Exception) { fail("Catch camera unavailable: "+(error.message ?: "unknown error")) }
                    }, ContextCompat.getMainExecutor(this))
                }
            } catch(error: Exception) { fail("Could not load the local hand model: "+(error.message ?: "unknown error")) }
        }
    }

    private fun analyze(image: ImageProxy) {
        try {
            val armedNow = armed
            if (lastArmed != armedNow) {
                lastArmed=armedNow;fistSeen=false;stable=0;lastPose=""
                status(if(armedNow)"Photo waiting — show a fist" else "Waiting for a grabbed photo")
            }
            val now=SystemClock.uptimeMillis()
            if(!armedNow || stopping || now-lastFrame<120)return
            lastFrame=now
            val bitmap=image.toBitmap()
            val matrix=Matrix().apply{postRotate(image.imageInfo.rotationDegrees.toFloat())}
            val upright=Bitmap.createBitmap(bitmap,0,0,bitmap.width,bitmap.height,matrix,true)
            try {
                val mpImage=BitmapImageBuilder(upright).build()
                try {
                    val result=detector?.detectForVideo(mpImage,now)
                    val landmarks=result?.landmarks()?.firstOrNull()
                    consume(landmarks)
                } finally { mpImage.close() }
            } finally {
                if(upright!==bitmap)upright.recycle()
                bitmap.recycle()
            }
        }catch(error:Exception){fail("Catch camera processing stopped: "+(error.message ?: "unknown error"))}
        finally{image.close()}
    }

    private fun distance(a: NormalizedLandmark,b: NormalizedLandmark):Float {
        val x=a.x()-b.x();val y=a.y()-b.y();val z=a.z()-b.z()
        return sqrt(x*x+y*y+z*z)
    }

    private fun consume(points:List<NormalizedLandmark>?) {
        if(points==null||points.size<21){stable=0;lastPose="";return}
        val wrist=points[0]
        val palm=maxOf(.03f,distance(wrist,points[9]))
        val extended=listOf(8,12,16,20).count{tip->distance(wrist,points[tip])>distance(wrist,points[tip-2])+palm*.23f}
        val pose=if(extended==4)"open" else if(extended<=1)"fist" else "other"
        if(lastPose!=pose){lastPose=pose;stable=0}
        stable++
        if(pose=="fist"&&stable>=3&&!fistSeen){fistSeen=true;status("Fist detected — open your palm")}
        if(fistSeen&&pose=="open"&&stable>=3){
            fistSeen=false;armed=false
            ContextCompat.getMainExecutor(this).execute{AirThrowRuntime.get(this).nativeCatch()}
        }
    }

    private fun status(message:String){
        ContextCompat.getMainExecutor(this).execute{
            if(!stopping){AirThrowRuntime.get(this).nativeCatchStatus(message);getSystemService(NotificationManager::class.java).notify(102,notification(message))}
        }
    }
    private fun fail(message:String){
        if(stopping||!failing.compareAndSet(false,true))return
        ContextCompat.getMainExecutor(this).execute{
            if(stopping)return@execute
            getSharedPreferences("airthrow",MODE_PRIVATE).edit().putBoolean("catch_enabled",false).apply()
            AirThrowRuntime.get(this).nativeCatchError(message)
            stopSelf()
        }
    }

    override fun onDestroy() {
        stopping=true;armed=false
        analysis?.clearAnalyzer()
        analysis?.let { provider?.unbind(it) }
        worker.execute{detector?.close();detector=null}
        worker.shutdown()
        AirThrowRuntime.peek()?.nativeCatchStopped()
        super.onDestroy()
    }

    companion object { @Volatile var armed=false }
}
