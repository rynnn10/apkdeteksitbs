package com.tbsdeteksi

import android.app.Activity
import android.app.Dialog
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.Window
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Update lewat GitHub Releases (repo publik, tanpa token), tampilan mengikuti UCard. Offline atau gagal: diam. */
object Updater {
    private const val REPO = "rynnn10/apkdeteksitbs" // harus sama dengan rilis.ps1
    private const val BASE = "https://github.com/$REPO/releases"
    private const val GREEN = 0xFF16A34A.toInt()
    private const val DARK = 0xFF14532D.toInt()
    private const val GREY = 0xFF6B7280.toInt()

    private var lastCheck = -60_000L
    private var checking = false
    private var later = "" // versi yang dijawab "Nanti": tidak ditawarkan lagi sampai aplikasi dibuka ulang
    private var dialog: Dialog? = null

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

    /** Dipanggil saat aplikasi dibuka atau kembali ke depan. */
    fun check(activity: Activity) {
        val now = SystemClock.elapsedRealtime()
        if (checking || dialog?.isShowing == true || now - lastCheck < 60_000) return
        checking = true
        thread {
            try {
                // alamat web rilis, bukan api.github.com (API dibatasi per IP)
                val latest = open("$BASE/latest").apply { instanceFollowRedirects = false }
                val tag = latest.getHeaderField("Location")?.substringAfter("/releases/tag/v", "") ?: ""
                latest.disconnect()
                if (tag.isNotEmpty()) lastCheck = now // gagal: coba lagi saat dibuka berikutnya
                if (tag.isNotEmpty() && tag != later && newer(tag, BuildConfig.VERSION_NAME)) {
                    // "## 2.11.2 (2026-12-28)\n- ..." per versi; yang terlewat ikut tampil
                    val notes = try {
                        open("$BASE/download/v$tag/riwayat.txt").inputStream.bufferedReader().readText()
                            .split("## ")
                            .filter { it.isNotBlank() && newer(it.substringBefore(" "), BuildConfig.VERSION_NAME) }
                    } catch (_: Exception) {
                        emptyList()
                    }
                    activity.runOnUiThread { offer(activity, tag, notes) }
                }
            } catch (_: Exception) {
            } finally {
                checking = false
            }
        }
    }

    private fun offer(activity: Activity, tag: String, notes: List<String>) {
        if (activity.isFinishing || activity.isDestroyed || dialog?.isShowing == true) return
        val dp = activity.resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        fun box(color: Int, radius: Int) = GradientDrawable().apply { setColor(color); cornerRadius = radius * dp }
        fun label(text: String, size: Float, color: Int, bold: Boolean = false) = TextView(activity).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }
        fun column() = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        fun row(top: Int = 0) = LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(top) }
        fun button(text: String, color: Int, textColor: Int) = label(text, 16f, textColor, true).apply {
            gravity = Gravity.CENTER
            setPadding(0, px(14), 0, px(14))
            background = box(color, 14)
        }

        val header = column().apply {
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(px(20), px(20), px(20), px(18))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(DARK, GREEN)).apply {
                cornerRadii = floatArrayOf(22 * dp, 22 * dp, 22 * dp, 22 * dp, 0f, 0f, 0f, 0f)
            }
            addView(label("Versi Baru!", 24f, Color.WHITE, true))
            addView(label("v${BuildConfig.VERSION_NAME}  →  v$tag", 15f, 0xFFDCFCE7.toInt()))
        }

        val list = column()
        notes.forEach { block ->
            val lines = block.trim().lines()
            val card = column().apply {
                setPadding(px(14), px(12), px(14), px(12))
                background = box(0xFFF0FDF4.toInt(), 14)
            }
            val head = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
            head.addView(label("v" + lines[0].substringBefore(" "), 14f, DARK, true).apply {
                setPadding(px(10), px(3), px(10), px(3))
                background = box(0xFFFFD166.toInt(), 10)
            })
            head.addView(label(lines[0].substringAfter("(", "").removeSuffix(")"), 12f, GREY).apply {
                gravity = Gravity.END
            }, LinearLayout.LayoutParams(0, -2, 1f))
            card.addView(head)
            lines.drop(1).filter { it.isNotBlank() }.forEach { change ->
                val item = LinearLayout(activity)
                item.addView(label("•", 15f, GREEN, true).apply { setPadding(0, 0, px(8), 0) })
                item.addView(label(change.removePrefix("- "), 14f, 0xFF374151.toInt()))
                card.addView(item, row(6))
            }
            list.addView(card, row(10))
        }

        val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progressTintList = ColorStateList.valueOf(GREEN)
            scaleY = 2.5f
            visibility = View.GONE
        }
        val percent = label("", 13f, DARK, true).apply { gravity = Gravity.CENTER; visibility = View.GONE }
        val go = button("Update sekarang", GREEN, Color.WHITE)
        val skip = button("Nanti saja", 0xFFF3F4F6.toInt(), 0xFF374151.toInt())

        val body = column().apply {
            setPadding(px(18), px(6), px(18), px(18))
            // daftar panjang menggulung sendiri, tombol tetap terlihat
            addView(ScrollView(activity).apply { addView(list) }, LinearLayout.LayoutParams(-1, 0, 1f))
            addView(bar, row(16))
            addView(percent, row(6))
            addView(label("Data tetap ada. Jangan uninstall.", 12f, GREY).apply { gravity = Gravity.CENTER }, row(10))
            addView(go, row(12))
            addView(skip, row(8))
        }
        val root = column().apply {
            background = box(Color.WHITE, 22)
            addView(header)
            addView(body, LinearLayout.LayoutParams(-1, 0, 1f))
        }

        val popup = Dialog(activity).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(root)
            setCancelable(false)
        }
        dialog = popup

        var apk: File? = null
        go.setOnClickListener {
            val ready = apk
            if (ready != null) {
                install(activity, ready)
                return@setOnClickListener
            }
            go.isEnabled = false
            skip.isEnabled = false
            go.text = "Mengunduh..."
            bar.visibility = View.VISIBLE
            percent.visibility = View.VISIBLE
            bar.progress = 0
            percent.text = "0%"
            download(activity, tag, { done, total ->
                if (total > 0) {
                    bar.progress = (done * 100 / total).toInt()
                    percent.text = "%d%%  (%.1f / %.1f MB)".format(bar.progress, done / 1048576f, total / 1048576f)
                }
            }) { file, error ->
                go.isEnabled = true
                skip.isEnabled = true
                if (file == null) {
                    go.text = "Coba lagi"
                    percent.text = "Unduhan gagal: $error"
                } else {
                    apk = file
                    go.text = "Pasang"
                    install(activity, file)
                }
            }
        }
        skip.setOnClickListener {
            later = tag
            popup.dismiss()
        }
        popup.show()
        val metrics = activity.resources.displayMetrics
        popup.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout((metrics.widthPixels * 0.9f).toInt(), (metrics.heightPixels * 0.78f).toInt())
        }
    }

    private fun download(
        activity: Activity,
        tag: String,
        progress: (Long, Long) -> Unit,
        finished: (File?, String?) -> Unit,
    ) = thread {
        try {
            val dir = File(activity.filesDir, "update").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val part = File(dir, "TBSDeteksi.part")
            val conn = open("$BASE/download/v$tag/TBSDeteksi.apk")
            val total = conn.contentLength.toLong()
            var done = 0L
            var shown = -1L
            conn.inputStream.use { input ->
                part.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        output.write(buffer, 0, n)
                        done += n
                        val step = if (total > 0) done * 100 / total else 0
                        if (step != shown) {
                            shown = step
                            val soFar = done
                            activity.runOnUiThread { progress(soFar, total) }
                        }
                    }
                }
            }
            check(total <= 0 || done == total) { "unduhan terputus" }
            val apk = File(dir, "TBSDeteksi.apk")
            check(part.renameTo(apk)) { "gagal menyimpan" }
            activity.runOnUiThread { finished(apk, null) }
        } catch (e: Exception) {
            activity.runOnUiThread { finished(null, e.message) }
        }
    }

    // Android memeriksa tanda tangan: APK dengan kunci berbeda ditolak.
    private fun install(activity: Activity, apk: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            Toast.makeText(activity, "Aktifkan \"Izinkan dari sumber ini\", kembali, lalu tekan Pasang.", Toast.LENGTH_LONG).show()
            activity.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
            )
            return
        }
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.provider", apk)
        activity.startActivity(
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        )
    }
}
