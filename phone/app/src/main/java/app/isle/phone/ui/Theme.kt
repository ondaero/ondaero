// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone.ui

import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.spring
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.chrisbanes.haze.HazeState

/** Isle's own colours beside the scheme's: the glass and the backdrop. */
@Immutable
data class Palette(
    val dark: Boolean,
    val accent: Color,
    val onAccent: Color,
    /** What is written on the glass, and less so. */
    val text: Color,
    val secondary: Color,
    /** The glass's tint, at the person's transparency. */
    val glass: Color,
    /** A hairline along the glass's top, as light catches an edge. */
    val rim: Color,
    /** The backdrop: its ground and its glows. */
    val ground: Color,
    val glows: List<Color>,
    val danger: Color,
    val good: Color,
)

val LocalLook = staticCompositionLocalOf { Look() }
val LocalPalette = staticCompositionLocalOf<Palette> { error("no palette") }
/** The backdrop, for the glass to blur. */
val LocalHaze = staticCompositionLocalOf { HazeState() }

@Composable
fun IsleTheme(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val look by LookStore.look.collectAsStateWithLifecycle()
    val dark = when (look.theme) {
        ThemeMode.Auto -> isSystemInDarkTheme()
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
    }
    val scheme: ColorScheme = when {
        look.accent == Accent.Wallpaper && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
            if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        else -> {
            val accent = Color(look.accent.argb)
            if (dark) darkColorScheme(primary = accent, onPrimary = Color.White)
            else lightColorScheme(primary = accent, onPrimary = Color.White)
        }
    }
    val palette = remember(scheme, dark, look.transparency) { paletteOf(scheme, dark, look.transparency) }
    val base = LocalDensity.current
    val density = remember(base, look.scale) { Density(base.density * look.scale, base.fontScale) }
    val haze = remember { HazeState() }
    CompositionLocalProvider(
        LocalLook provides look,
        LocalPalette provides palette,
        LocalHaze provides haze,
        LocalDensity provides density,
    ) {
        MaterialTheme(colorScheme = scheme, typography = typography(palette), content = content)
    }
}

private fun paletteOf(scheme: ColorScheme, dark: Boolean, transparency: Float): Palette {
    val accent = scheme.primary
    // Frosted at 0, nearly clear at 1: the glass keeps enough body to read on.
    val body = 0.82f - transparency * 0.6f
    return if (dark) {
        Palette(
            dark = true, accent = accent, onAccent = scheme.onPrimary,
            text = Color(0xFFF5F5F7), secondary = Color(0xFF98989F),
            glass = Color(0xFF1C1C1E).copy(alpha = body), rim = Color.White.copy(alpha = 0.10f),
            ground = Color(0xFF050507),
            glows = listOf(accent.copy(alpha = 0.55f), scheme.tertiary.copy(alpha = 0.40f),
                scheme.secondary.copy(alpha = 0.30f)),
            danger = Color(0xFFFF453A), good = Color(0xFF30D158),
        )
    } else {
        Palette(
            dark = false, accent = accent, onAccent = scheme.onPrimary,
            text = Color(0xFF1D1D1F), secondary = Color(0xFF6E6E73),
            glass = Color.White.copy(alpha = body), rim = Color.White.copy(alpha = 0.7f),
            ground = Color(0xFFF2F2F7),
            glows = listOf(accent.copy(alpha = 0.35f), scheme.tertiary.copy(alpha = 0.28f),
                scheme.secondary.copy(alpha = 0.22f)),
            danger = Color(0xFFFF3B30), good = Color(0xFF34C759),
        )
    }
}

private fun typography(palette: Palette): Typography {
    val base = TextStyle(color = palette.text, letterSpacing = 0.sp)
    return Typography(
        displayLarge = base.copy(fontSize = 64.sp, fontWeight = FontWeight.Thin, letterSpacing = (-2).sp),
        headlineLarge = base.copy(fontSize = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.6).sp),
        titleLarge = base.copy(fontSize = 20.sp, fontWeight = FontWeight.SemiBold),
        titleMedium = base.copy(fontSize = 17.sp, fontWeight = FontWeight.SemiBold),
        bodyLarge = base.copy(fontSize = 17.sp),
        bodyMedium = base.copy(fontSize = 15.sp),
        labelLarge = base.copy(fontSize = 15.sp, fontWeight = FontWeight.Medium),
        labelMedium = base.copy(fontSize = 13.sp, fontWeight = FontWeight.Medium, color = palette.secondary),
        labelSmall = base.copy(fontSize = 12.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.4.sp,
            color = palette.secondary),
    )
}

/** Springs at the person's speed: stiffer as it is quicker. The system's "remove animations" applies on top. */
object Motion {
    fun <T> spring(look: Look, bouncy: Boolean = false): SpringSpec<T> = spring(
        dampingRatio = if (bouncy) Spring.DampingRatioMediumBouncy else Spring.DampingRatioNoBouncy,
        stiffness = Spring.StiffnessMediumLow * look.speed * look.speed,
    )
}

/** A light tap felt, as the person allows. */
@Composable
fun rememberHaptics(): (Feel) -> Unit {
    val view = LocalView.current
    val look = LocalLook.current
    return remember(view, look.haptics) {
        { feel ->
            if (look.haptics) view.performHapticFeedback(feel.constant)
        }
    }
}

enum class Feel(val constant: Int) {
    Tap(HapticFeedbackConstants.VIRTUAL_KEY),
    Tick(HapticFeedbackConstants.CLOCK_TICK),
    Confirm(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY),
    Reject(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS),
}
