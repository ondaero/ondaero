// SPDX-License-Identifier: GPL-3.0-or-later
package app.isle.phone.ui

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.HazeStyle
import dev.chrisbanes.haze.HazeTint
import dev.chrisbanes.haze.hazeEffect
import dev.chrisbanes.haze.hazeSource

/**
 * The backdrop behind the glass: a ground and soft glows of the accent, which drift with the page (`depth`, 0..n)
 * and the scroll (`lift`, in px). Nothing moves on its own, so an idle screen draws no frames.
 */
@Composable
fun Backdrop(depth: Float, lift: () -> Float, modifier: Modifier = Modifier) {
    val palette = LocalPalette.current
    val look = LocalLook.current
    val haze = LocalHaze.current
    val shift by animateFloatAsState(depth, Motion.spring(look), label = "depth")
    Canvas(modifier.fillMaxSize().hazeSource(haze, zIndex = 0f)) {
        drawRect(palette.ground)
        val w = size.width
        val h = size.height
        val y = -lift() * 0.15f
        val spots = listOf(
            Triple(Offset(w * (0.15f + 0.12f * shift), h * 0.12f + y), w * 0.85f, palette.glows[0]),
            Triple(Offset(w * (0.95f - 0.10f * shift), h * 0.45f + y * 0.6f), w * 0.75f, palette.glows[1]),
            Triple(Offset(w * (0.30f + 0.05f * shift), h * 0.92f + y * 0.3f), w * 0.9f, palette.glows[2]),
        )
        for ((center, radius, color) in spots) {
            drawCircle(Brush.radialGradient(listOf(color, Color.Transparent), center, radius), radius, center)
        }
    }
}

/** The glass's shape at the person's radius. */
@Composable
fun glassShape(scale: Float = 1f): Shape = RoundedCornerShape((LocalLook.current.radius * scale).dp)

/** Frosted glass over the backdrop: blurred where the phone can, a deeper tint where it can't or shouldn't. */
@Composable
fun Modifier.glass(shape: Shape, tint: Color? = null): Modifier {
    val palette = LocalPalette.current
    val look = LocalLook.current
    val haze = LocalHaze.current
    val glassTint = tint ?: palette.glass
    return this
        .clip(shape)
        .hazeEffect(
            haze,
            HazeStyle(
                backgroundColor = palette.ground,
                tints = listOf(HazeTint(glassTint)),
                blurRadius = look.blurDp.dp,
                noiseFactor = if (look.simple) 0f else 0.06f,
                fallbackTint = HazeTint(glassTint.copy(alpha = (glassTint.alpha + 0.25f).coerceAtMost(0.96f))),
            ),
        ) { blurEnabled = !look.simple && look.blur > 0.02f }
        .border(0.6.dp, Brush.verticalGradient(listOf(palette.rim, Color.Transparent)), shape)
}

/** Pressed, it gives a little, on a spring; let go, it springs back. */
@Composable
fun Modifier.springPress(onClick: (() -> Unit)?, feel: Feel = Feel.Tap, role: Role = Role.Button): Modifier {
    if (onClick == null) return this
    val look = LocalLook.current
    val haptics = rememberHaptics()
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.95f else 1f, Motion.spring(look, bouncy = true), label = "press")
    return this
        .graphicsLayer { scaleX = scale; scaleY = scale }
        .clickable(source, indication = null, role = role) {
            haptics(feel)
            onClick()
        }
}

@Composable
fun GlassCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    padding: Dp = 18.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = glassShape()
    Column(modifier.fillMaxWidth().springPress(onClick).glass(shape).padding(padding), content = content)
}

/** A pill button: filled with the accent when it matters most, glass otherwise; it reshapes as it changes. */
@Composable
fun GlassButton(
    text: String?,
    icon: ImageVector? = null,
    modifier: Modifier = Modifier,
    prominent: Boolean = false,
    danger: Boolean = false,
    feel: Feel = Feel.Tap,
    onClick: () -> Unit,
) {
    val palette = LocalPalette.current
    val look = LocalLook.current
    val fill = when {
        danger -> palette.danger.copy(alpha = 0.16f)
        prominent -> palette.accent
        else -> palette.text.copy(alpha = if (palette.dark) 0.10f else 0.06f)
    }
    val color = when {
        danger -> palette.danger
        prominent -> palette.onAccent
        else -> palette.text
    }
    // Icon-only buttons are round; with words, a capsule.
    val corner by animateDpAsState(if (text == null) 28.dp else 22.dp, Motion.spring(look), label = "corner")
    Row(
        modifier
            .springPress(onClick, feel)
            .clip(RoundedCornerShape(corner))
            .background(fill)
            .padding(horizontal = if (text == null) 14.dp else 20.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icon != null) Icon(icon, contentDescription = text, tint = color, modifier = Modifier.size(22.dp))
        if (icon != null && text != null) Spacer(Modifier.width(8.dp))
        if (text != null) Text(text, color = color, style = MaterialTheme.typography.labelLarge, maxLines = 1)
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        modifier = modifier.padding(start = 6.dp, top = 14.dp, bottom = 2.dp),
    )
}

/** A row of a list on glass: its sign, its words, and what is at its end. */
@Composable
fun GlassRow(
    title: String,
    subtitle: String? = null,
    leading: (@Composable () -> Unit)? = null,
    onClick: (() -> Unit)? = null,
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val palette = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().springPress(onClick).padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (leading != null) {
            leading()
            Spacer(Modifier.width(14.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (subtitle != null) {
                Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = palette.secondary, maxLines = 2,
                    overflow = TextOverflow.Ellipsis)
            }
        }
        trailing()
    }
}

/** A round tile behind an icon, in a colour. */
@Composable
fun IconTile(icon: ImageVector, color: Color, size: Dp = 36.dp) {
    Box(
        Modifier.size(size).clip(RoundedCornerShape(size * 0.3f)).background(color.copy(alpha = 0.18f)),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(size * 0.58f)) }
}

/** The floating tab bar: glass, the chosen tab under a sliding light that follows on a spring. */
@Composable
fun GlassTabBar(
    tabs: List<Pair<ImageVector, String>>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalPalette.current
    val look = LocalLook.current
    val haptics = rememberHaptics()
    val shape = RoundedCornerShape(32.dp)
    BoxWithConstraints(modifier.fillMaxWidth().height(66.dp).glass(shape).padding(5.dp)) {
        val width = maxWidth / tabs.size
        val x by animateDpAsState(width * selected, Motion.spring(look, bouncy = true), label = "tab")
        Box(
            Modifier.offset { androidx.compose.ui.unit.IntOffset(x.roundToPx(), 0) }.width(width).fillMaxHeight()
                .clip(RoundedCornerShape(27.dp))
                .background(palette.text.copy(alpha = if (palette.dark) 0.12f else 0.07f)),
        )
        Row(Modifier.fillMaxSize()) {
            tabs.forEachIndexed { index, (icon, label) ->
                val on = index == selected
                val tint by androidx.compose.animation.animateColorAsState(
                    if (on) palette.accent else palette.secondary, Motion.spring(look), label = "tint",
                )
                Column(
                    Modifier.weight(1f).fillMaxHeight().clip(CircleShape).clickable(
                        remember { MutableInteractionSource() }, indication = null, role = Role.Tab,
                    ) {
                        if (!on) haptics(Feel.Tick)
                        onSelect(index)
                    },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size(24.dp))
                    Text(label, color = tint, style = MaterialTheme.typography.labelSmall.copy(color = tint))
                }
            }
        }
    }
}

/** The status pill: a dot and a word. */
@Composable
fun StatusPill(text: String, color: Color) {
    val palette = LocalPalette.current
    Row(
        Modifier.glass(CircleShape).padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(7.dp))
        Text(text, style = MaterialTheme.typography.labelMedium.copy(color = palette.text))
    }
}
