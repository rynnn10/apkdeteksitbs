/* Updated: Jumat, 17-07-2026 12:00 WIB | v2.8.0 | Fix: WebChromeClient.FileChooserParams.createIntent() doesn't
   reliably honor the <input capture> attribute on many devices (long-standing Android WebView bug) — it built a
   generic ACTION_GET_CONTENT chooser that opened a gallery/file picker instead of the camera. Camera-capturing file
   inputs now get a hand-built MediaStore.ACTION_IMAGE_CAPTURE intent (via the already-declared FileProvider) instead. */
package com.tbsdeteksi

import android.Manifest
import android.app.Dialog
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.view.Gravity
import android.view.Window
import android.widget.LinearLayout
import android.widget.TextView
import android.webkit.*
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.OnBackPressedCallback
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.tbsdeteksi.ui.theme.TBSDeteksiTheme
import java.io.File

class MainActivity : ComponentActivity() {
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { isGranted ->
        if (!isGranted) {
            Toast.makeText(this, "Izin kamera diperlukan untuk fitur foto", Toast.LENGTH_SHORT).show()
        }
    }

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { isGranted ->
        if (!isGranted) {
            Toast.makeText(this, "Izin lokasi diperlukan untuk GPS tagging", Toast.LENGTH_SHORT).show()
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cameraUri = pendingCameraUri
        pendingCameraUri = null
        val uris = if (cameraUri != null) {
            if (result.resultCode == RESULT_OK) arrayOf(cameraUri) else null
        } else {
            WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        }
        fileUploadCallback?.onReceiveValue(uris ?: arrayOf())
        fileUploadCallback = null
    }

    override fun onResume() {
        super.onResume()
        Updater.check(this) // on launch and on every return to the app (throttled)
    }

    /** ACTION_IMAGE_CAPTURE straight to the system camera app, writing to a FileProvider Uri —
     *  bypasses createIntent()'s broken capture handling. */
    private fun buildCameraIntent(): Intent? {
        val imagesDir = File(cacheDir, "images").apply { mkdirs() }
        val photoFile = try {
            File.createTempFile("foto_tbs_", ".jpg", imagesDir)
        } catch (e: Exception) {
            return null
        }
        val uri = FileProvider.getUriForFile(this, "$packageName.provider", photoFile)
        pendingCameraUri = uri
        return Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        }
    }

    /** "Unduh Foto Hasil": a WebView cannot download a data: URL itself. Only our bundled page is ever loaded here. */
    private inner class Simpan {
        @JavascriptInterface
        fun simpanFoto(base64: String, nama: String) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
            ) {
                requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 1)
                pesan("Izinkan penyimpanan, lalu tekan Unduh sekali lagi")
                return
            }
            try {
                val data = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, File(nama).name)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/TBSDeteksi")
                    }
                }
                val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, data)!!
                contentResolver.openOutputStream(uri)!!.use { it.write(android.util.Base64.decode(base64, android.util.Base64.DEFAULT)) }
                pesan("Tersimpan di Galeri (folder TBSDeteksi)")
            } catch (e: Exception) {
                pesan("Gagal menyimpan foto: ${e.message}")
            }
        }

        private fun pesan(teks: String) = runOnUiThread { Toast.makeText(this@MainActivity, teks, Toast.LENGTH_LONG).show() }
    }

    /** Popup keluar, gaya sama dengan popup update. */
    private fun tanyaKeluar() {
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        fun box(color: Int, radius: Int) = GradientDrawable().apply { setColor(color); cornerRadius = radius * dp }
        fun label(isi: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
            text = isi
            textSize = size
            gravity = Gravity.CENTER
            setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }
        fun button(isi: String, color: Int, textColor: Int) = label(isi, 16f, textColor, true).apply {
            setPadding(0, px(13), 0, px(13))
            background = box(color, 14)
        }
        fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fun row(top: Int) = LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(top) }

        val header = column().apply {
            setPadding(px(20), px(20), px(20), px(18))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(0xFF14532D.toInt(), 0xFF16A34A.toInt())).apply {
                cornerRadii = floatArrayOf(22 * dp, 22 * dp, 22 * dp, 22 * dp, 0f, 0f, 0f, 0f)
            }
            addView(label("\uD83C\uDF34", 40f, Color.WHITE))
            addView(label("Keluar Aplikasi?", 22f, Color.WHITE, true), row(4))
        }
        val tetap = button("Tetap di sini", 0xFF16A34A.toInt(), Color.WHITE)
        val keluar = button("Keluar", 0xFFFEE2E2.toInt(), 0xFFB91C1C.toInt())
        val body = column().apply {
            setPadding(px(18), px(16), px(18), px(18))
            addView(label("Riwayat deteksi tetap tersimpan.", 14f, 0xFF6B7280.toInt()))
            addView(tetap, row(16))
            addView(keluar, row(8))
        }
        val popup = Dialog(this).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(column().apply {
                background = box(Color.WHITE, 22)
                addView(header, row(0))
                addView(body, row(0))
            })
        }
        tetap.setOnClickListener { popup.dismiss() }
        keluar.setOnClickListener { finish() }
        popup.show()
        popup.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout((resources.displayMetrics.widthPixels * 0.82f).toInt(), -2)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            locationPermissionLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION)
        }

        // ponytail: OnBackPressedCallback — non-deprecated, no crash
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                tanyaKeluar()
            }
        })

        setContent {
            TBSDeteksiTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    WebViewScreen()
                }
            }
        }
    }

    @Composable
    fun WebViewScreen() {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { context ->
                WebView(context).apply {
                    settings.apply {
                        javaScriptEnabled = true
                        domStorageEnabled = true
                        databaseEnabled = true
                        allowFileAccess = true
                        allowContentAccess = true
                        allowFileAccessFromFileURLs = true
                        allowUniversalAccessFromFileURLs = true
                        mediaPlaybackRequiresUserGesture = false
                        setSupportZoom(true)
                        builtInZoomControls = false
                        displayZoomControls = false
                    }

                    webViewClient = object : WebViewClient() {
                        override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                            super.onReceivedError(view, request, error)
                            // only when the page itself fails: probing for an optional model file is not an error
                            if (request?.isForMainFrame == true) {
                                Toast.makeText(context, "Error: ${error?.description}", Toast.LENGTH_SHORT).show()
                            }
                        }

                        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                            return false
                        }
                    }

                    webChromeClient = object : WebChromeClient() {
                        override fun onPermissionRequest(request: PermissionRequest?) {
                            request?.grant(request.resources)
                        }

                        override fun onShowFileChooser(
                            webView: WebView?,
                            filePathCallback: ValueCallback<Array<Uri>>?,
                            fileChooserParams: FileChooserParams?
                        ): Boolean {
                            fileUploadCallback?.onReceiveValue(null)
                            fileUploadCallback = filePathCallback
                            val intent = if (fileChooserParams?.isCaptureEnabled == true) {
                                buildCameraIntent()
                            } else {
                                fileChooserParams?.createIntent()
                            }
                            if (intent == null) {
                                pendingCameraUri = null
                                fileUploadCallback = null
                                return false
                            }
                            try {
                                fileChooserLauncher.launch(intent)
                            } catch (e: Exception) {
                                pendingCameraUri = null
                                fileUploadCallback = null
                                return false
                            }
                            return true
                        }

                        override fun onGeolocationPermissionsShowPrompt(
                            origin: String?,
                            callback: GeolocationPermissions.Callback?
                        ) {
                            callback?.invoke(origin, true, false)
                        }
                    }

                    addJavascriptInterface(Simpan(), "AndroidSimpan")
                    loadUrl("file:///android_asset/index.html")
                }
            }
        )
    }
}