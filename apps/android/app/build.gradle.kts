plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.airthrow.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.airthrow.app"
        minSdk = 29
        targetSdk = 35
        versionCode = 5
        versionName = "0.1.4"
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.lifecycle:lifecycle-service:2.8.7")
    implementation("androidx.camera:camera-core:1.4.2")
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("com.google.mediapipe:tasks-vision:0.10.26")
    implementation("net.i2p.crypto:eddsa:0.3.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}

val syncWebAssets by tasks.registering(Sync::class) {
    from(rootProject.file("../../dist"))
    into(layout.buildDirectory.dir("generated/airthrowAssets"))
}
android.sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/airthrowAssets"))
tasks.named("preBuild") { dependsOn(syncWebAssets) }
