package com.tbsdeteksi

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Update lewat GitHub Releases (repo publik, tanpa token). Offline atau gagal: diam. */
object Updater {
    private const val REPO = "rynnn10/apkdeteksitbs" // harus sama dengan rilis.ps1
    private const val BASE = "https://github.com/$REPO/releases"
    private var pending: File? = null

    fun newer(a: String, b: String): Boolean {
        val x = a.split(".")
        val y = b.split(".")
        for (i in 0 until maxOf(x.size, y.size)) {
            val p = x.getOrNull(i)?.toIntOrNull() ?: 0
            val q = y.getOrNull(i)?.toIntOrNull() ?: 0
            if (p != q) return p > q
        }
        return false
    }

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15000
        readTimeout = 30000
    }

    fun check(activity: Activity) = thread {
        try {
            // alamat web rilis, bukan api.github.com (API dibatasi per IP)
            val latest = open("$BASE/latest").apply { instanceFollowRedirects = false }
            val tag = latest.getHeaderField("Location")?.substringAfter("/releases/tag/v", "") ?: ""
            latest.disconnect()
            if (tag.isEmpty() || !newer(tag, BuildConfig.VERSION_NAME)) return@thread
            val notes = try {
                open("$BASE/download/v$tag/riwayat.txt").inputStream.bufferedReader().readText()
                    .split("## ")
                    .filter { it.isNotBlank() && newer(it.substringBefore(" "), BuildConfig.VERSION_NAME) }
                    .joinToString("\n") { "v" + it.trim() + "\n" }
            } catch (_: Exception) {
                ""
            }
            activity.runOnUiThread { offer(activity, tag, notes) }
        } catch (_: Exception) {
        }
    }

    private fun offer(activity: Activity, tag: String, notes: String) {
        if (activity.isFinishing || activity.isDestroyed) return
        AlertDialog.Builder(activity)
            .setTitle("Versi baru v$tag")
            .setMessage("$notes\nData tetap ada. Jangan uninstall.")
            .setPositiveButton("Update sekarang") { _, _ -> download(activity, tag) }
            .setNegativeButton("Nanti saja", null)
            .show()
    }

    private fun download(activity: Activity, tag: String) {
        Toast.makeText(activity, "Mengunduh v$tag...", Toast.LENGTH_LONG).show()
        thread {
            try {
                val dir = File(activity.filesDir, "update").apply { mkdirs() }
                dir.listFiles()?.forEach { it.delete() }
                val part = File(dir, "TBSDeteksi.part")
                val conn = open("$BASE/download/v$tag/TBSDeteksi.apk")
                conn.inputStream.use { input -> part.outputStream().use { input.copyTo(it) } }
                val expected = conn.contentLength
                check(expected <= 0 || part.length() == expected.toLong()) { "unduhan terputus" }
                val apk = File(dir, "TBSDeteksi.apk")
                check(part.renameTo(apk)) { "gagal menyimpan" }
                activity.runOnUiThread {
                    pending = apk
                    installPending(activity)
                }
            } catch (e: Exception) {
                activity.runOnUiThread {
                    Toast.makeText(activity, "Unduhan gagal: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private var askedPermission = false

    // Android memeriksa tanda tangan: APK dengan kunci berbeda ditolak.
    fun installPending(activity: Activity) {
        val apk = pending ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            if (askedPermission) return
            askedPermission = true
            Toast.makeText(activity, "Aktifkan \"Izinkan dari sumber ini\", lalu kembali.", Toast.LENGTH_LONG).show()
            activity.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
            )
            return
        }
        pending = null
        askedPermission = false
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.provider", apk)
        activity.startActivity(
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        )
    }
}
