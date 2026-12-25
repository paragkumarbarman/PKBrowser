package com.pkbrowser.mobile.theme

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.ui.graphics.Color
import kotlin.math.max
import kotlin.math.min

data class PKThemePalette(
    val id: String,
    val name: String,
    val primary: Color,
    val secondary: Color,
    val accent: Color,
    val surface: Color,
    val deep: Color
)

object ThemeEngine {
    val PRESETS = listOf(
        PKThemePalette("cyber", "Cyber Neon", Color(0xFF06B6D4), Color(0xFF3B82F6), Color(0xFF22D3EE), Color(0xFF11192C), Color(0xFF080D1A)),
        PKThemePalette("aurora", "Sunset Aurora", Color(0xFFEC4899), Color(0xFFF59E0B), Color(0xFFFB7185), Color(0xFF221329), Color(0xFF120919)),
        PKThemePalette("emerald", "Emerald 3D", Color(0xFF10B981), Color(0xFF06B6D4), Color(0xFF34D399), Color(0xFF0E2221), Color(0xFF061213)),
        PKThemePalette("prism", "Royal Prism", Color(0xFF8B5CF6), Color(0xFFEC4899), Color(0xFFC084FC), Color(0xFF1A1433), Color(0xFF0D091F)),
        PKThemePalette("solar", "Solar Gold", Color(0xFFF59E0B), Color(0xFFEF4444), Color(0xFFFBBF24), Color(0xFF241A10), Color(0xFF140D07))
    )

    fun decodeSampledBitmap(context: Context, uri: Uri, maxDim: Int = 720): Bitmap? {
        return try {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
            var sample = 1
            while ((opts.outWidth / sample) > maxDim || (opts.outHeight / sample) > maxDim) {
                sample *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
            context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, decodeOpts) }
        } catch (_: Exception) {
            null
        }
    }

    fun extractPaletteFromBitmap(bitmap: Bitmap): Pair<PKThemePalette, List<Color>> {
        val scaled = Bitmap.createScaledBitmap(bitmap, 48, 48, true)
        val pixels = IntArray(48 * 48)
        scaled.getPixels(pixels, 0, 48, 0, 0, 48, 48)

        data class Bucket(var count: Int = 0, var r: Long = 0, var g: Long = 0, var b: Long = 0)
        val buckets = HashMap<Int, Bucket>()

        for (px in pixels) {
            val a = (px ushr 24) and 0xFF
            if (a < 128) continue
            val r = (px ushr 16) and 0xFF
            val g = (px ushr 8) and 0xFF
            val b = px and 0xFF
            val key = ((r shr 5) shl 10) or ((g shr 5) shl 5) or (b shr 5)
            val bkt = buckets.getOrPut(key) { Bucket() }
            bkt.count++
            bkt.r += r
            bkt.g += g
            bkt.b += b
        }

        val ranked = buckets.values.map { b ->
            val ar = (b.r / b.count).toFloat()
            val ag = (b.g / b.count).toFloat()
            val ab = (b.b / b.count).toFloat()
            val mx = max(ar, max(ag, ab))
            val mn = min(ar, min(ag, ab))
            val sat = if (mx == 0f) 0f else (mx - mn) / mx
            val score = b.count * (0.4f + sat * 2.2f)
            Triple(Color(ar / 255f, ag / 255f, ab / 255f, 1f), score, sat)
        }.sortedByDescending { it.second }

        val swatches = ranked.take(5).map { it.first }
        val primary = swatches.getOrElse(0) { PRESETS[0].primary }
        val secondary = swatches.getOrElse(1) { darken(primary, 0.72f) }
        val accent = lighten(primary, 0.3f)
        val surface = darken(swatches.getOrElse(2) { primary }, 0.25f)
        val deep = darken(surface, 0.55f)

        return PKThemePalette("gallery", "Gallery Palette", primary, secondary, accent, surface, deep) to swatches
    }

    private fun darken(c: Color, factor: Float) = Color(
        red = (c.red * factor).coerceIn(0f, 1f),
        green = (c.green * factor).coerceIn(0f, 1f),
        blue = (c.blue * factor).coerceIn(0f, 1f),
        alpha = 1f
    )

    private fun lighten(c: Color, mix: Float) = Color(
        red = (c.red + (1f - c.red) * mix).coerceIn(0f, 1f),
        green = (c.green + (1f - c.green) * mix).coerceIn(0f, 1f),
        blue = (c.blue + (1f - c.blue) * mix).coerceIn(0f, 1f),
        alpha = 1f
    )
}
