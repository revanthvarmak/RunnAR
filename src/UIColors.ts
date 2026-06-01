// ═══ FLASHBACK UI COLOR PALETTE ═══
// All colors are tuned for Spectacles additive display:
// - Additive means light is ADDED to the real world (no dark backgrounds possible)
// - Black (0,0,0) = fully transparent (invisible on glasses)
// - White (1,1,1) = fully opaque bright overlay
// - Dark colors (< 0.3 per channel) are barely visible — avoid for important UI
// - Our palette uses bright, high-saturation colors for maximum visibility outdoors

export const U = {
    // Primary text and UI elements
    white:      new vec4(1, 1, 1, 1),           // Default text, labels
    whiteSoft:  new vec4(1, 1, 1, 0.7),         // Secondary text (slightly transparent)
    whiteDim:   new vec4(1, 1, 1, 0.5),         // Tertiary text, subtle elements

    // Accent colors — all bright enough for outdoor visibility
    cyan:       new vec4(0, 0.91, 1, 1),        // Race theme, highlights, scan ring
    cyanDim:    new vec4(0, 0.55, 0.65, 0.6),   // Subtle cyan (race button idle border)
    green:      new vec4(0.18, 1, 0.48, 1),     // AHEAD state, win, positive feedback
    orange:     new vec4(1, 0.6, 0.2, 1),       // BEHIND state, warnings, countdown "2"
    red:        new vec4(1, 0.227, 0.29, 1),    // Record button, recording indicator
    redDim:     new vec4(0.7, 0.18, 0.22, 0.7), // Record button idle border
    yellow:     new vec4(1, 0.96, 0.35, 1),     // PB stats, star decorations

    // Confetti-only colors (results celebration)
    pink:       new vec4(1, 0.4, 0.7, 1),
    purple:     new vec4(0.7, 0.4, 1, 1),
    lime:       new vec4(0.6, 1, 0.2, 1),

    // Utility
    dim:        new vec4(1, 1, 1, 0.6),         // Dimmed labels (ELAPSED TIME, DIST, PACE)

    // Panel backgrounds — VERY dark, nearly invisible on additive display.
    // Used as subtle readability plates behind text. On Spectacles these appear
    // as faint dark rectangles. On phone preview they look solid.
    panel:      new vec4(0.06, 0.07, 0.09, 0.95),
    darkGray:   new vec4(0.12, 0.13, 0.16, 0.85),
};

// 8-color confetti rotation for win celebration.
// Each sparkle cycles through this palette by index.
export const CONFETTI_COLORS = [U.yellow, U.green, U.cyan, U.white, U.pink, U.purple, U.lime, U.red];
