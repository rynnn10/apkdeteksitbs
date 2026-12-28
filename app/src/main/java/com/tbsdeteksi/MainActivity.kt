/* Updated: Jumat, 17-07-2026 12:00 WIB | v2.8.0 | Fix: WebChromeClient.FileChooserParams.createIntent() doesn't
   reliably honor the <input capture> attribute on many devices (long-standing Android WebView bug) — it built a
   generic ACTION_GET_CONTENT chooser that opened a gallery/file picker instead of the camera. Camera-capturing file
   inputs now get a hand-built MediaStore.ACTION_IMAGE_CAPTURE intent (via the already-declared FileProvider) instead. */
package com.tbsdeteksi

import android.Manifest
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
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
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Keluar Aplikasi")
                    .setMessage("Yakin ingin keluar dari TBS Deteksi?")
                    .setPositiveButton("Ya") { _, _ -> finish() }
                    .setNegativeButton("Batal", null)
                    .show()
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