// ═══ FLASHBACK UI HELPERS ═══
// Shared utility functions for creating and styling UI elements.
// Extracted from UIManager so screen-specific files can reuse them.

import {U} from './UIColors'

export function suppressTextBackground(txt: any): void {
    try {
        // Disable background AND force it to be completely invisible.
        // On Spectacles additive display, we keep PremultipliedAlpha blending (default)
        // but ensure the background renders as pure black with zero alpha.
        // blendMode=Add caused colored outlines to bleed into background area.
        txt.backgroundSettings.enabled = false;
        try { txt.backgroundSettings.blendMode = 0; } catch (e) {}
        try { txt.backgroundSettings.fill.mode = 0; } catch (e) {}
        try { txt.backgroundSettings.fill.color = new vec4(0, 0, 0, 0); } catch (e) {}
        try { txt.backgroundSettings.fill.texture = null; } catch (e) {}
        try { txt.backgroundSettings.cornerRadius = 0; } catch (e) {}
        try { txt.backgroundSettings.margins = Rect.create(0, 0, 0, 0); } catch (e) {}
        // Prevent outline/dropshadow from bleeding into background area.
        // The background quad inherits the text's outline style on some LS versions.
        try { txt.backgroundSettings.fill.colorTint = new vec4(0, 0, 0, 0); } catch (e) {}
        try { txt.backgroundSettings.enabled = false; } catch (e) {}
    } catch (e) {}
}

export function suppressSceneTextBackgrounds(root: SceneObject | null): void {
    if (!root) return;
    try {
        const txt = root.getComponent('Component.Text') as any;
        if (txt) suppressTextBackground(txt);
    } catch (e) {}
    try {
        for (let i = 0; i < root.getChildrenCount(); i++) {
            suppressSceneTextBackgrounds(root.getChild(i));
        }
    } catch (e) {}
}

// Creates a Text component on the given SceneObject with standard RunnAR styling.
// All text in RunnAR uses:
//   - Centered alignment (horizontal + vertical)
//   - Outline glow for readability on additive display (bright outline = visible halo)
//   - Drop shadow disabled; offset (0,0) renders as a solid box on Spectacles
//   - depthTest disabled so text always renders on top of 3D content
//   - renderOrder 10 (above panels at 0, below countdown at 30)
export function makeText(obj: SceneObject, size: number, color: vec4, glowSize: number): any {
    const txt = obj.createComponent('Component.Text') as any;
    txt.size = size;
    txt.horizontalAlignment = 1;   // 0=left, 1=center, 2=right
    txt.verticalAlignment = 1;     // 0=top, 1=center, 2=bottom
    txt.textFill.mode = 0;         // 0=solid color fill
    txt.textFill.color = color;
    try { txt.depthTest = false; } catch (e) {}
    try { txt.renderOrder = 10; } catch (e) {}
    // CRITICAL: suppress backgroundSettings completely on Spectacles' additive display.
    // Belt-and-suspenders: disable + make fill transparent + zero out margins.
    // enabled=false alone may not work on all LS versions.
    suppressTextBackground(txt);
    // Outline = glow halo around text. Essential for readability on transparent display.
    try {
        txt.outlineSettings.enabled = true;
        txt.outlineSettings.fill.color = color;
        txt.outlineSettings.size = glowSize;
    } catch (e) {}
    // Drop shadow at zero offset renders as a solid rectangle on additive display.
    try {
        txt.dropshadowSettings.enabled = false;
    } catch (e) {}
    return txt;
}

// Searches a UIKit RectangleButton's children for the "Label" text and forces it.
// UIKit buttons have a child SceneObject named "Label" containing a Text component.
// We must force text because UIKit's init overwrites label content asynchronously
// (up to 90 frames after creation — the "90-frame rule").
export function forceButtonLabel(btn: SceneObject, label: string): void {
    const findLabelText = (obj: SceneObject): any | null => {
        // First pass: look for child explicitly named "Label" (UIKit convention)
        for (let i = 0; i < obj.getChildrenCount(); i++) {
            const child = obj.getChild(i);
            if (child.name === 'Label') {
                try {
                    const txt = child.getComponent('Component.Text') as any;
                    if (txt) return txt;
                } catch (e) {}
            }
        }
        // Second pass: search all descendants for any Text component
        for (let i = 0; i < obj.getChildrenCount(); i++) {
            const child = obj.getChild(i);
            try {
                const txt = child.getComponent('Component.Text') as any;
                if (txt) return txt;
            } catch (e) {}
            const nested = findLabelText(child);
            if (nested) return nested;
        }
        return null;
    };
    const txt = findLabelText(btn);
    if (!txt) return;
    txt.enabled = true;
    txt.text = label;
    txt.size = 34;
    try { txt.textFill.mode = 0; } catch (e) {}
    try { txt.textFill.color = new vec4(1, 1, 1, 1); } catch (e) {}
    try { txt.depthTest = false; } catch (e) {}
    try { txt.renderOrder = 10; } catch (e) {}
    suppressTextBackground(txt);
}

// Sets button label text + icon styling (used for menu orb icons)
export function configureButtonLabel(btn: SceneObject, label: string, color: vec4, glowColor: vec4, fontSize: number): void {
    try {
        for (let i = 0; i < btn.getChildrenCount(); i++) {
            const child = btn.getChild(i);
            const txt = child.getComponent('Component.Text') as any;
            if (txt) {
                txt.text = label;
                txt.size = fontSize;
                txt.textFill.mode = 0;
                txt.textFill.color = color;
                try { txt.renderOrder = 10; } catch (e) {}
                try { txt.depthTest = false; } catch (e) {}
                suppressTextBackground(txt);
                break;
            }
        }
    } catch (e) {}
}

// Positions a UIKit RectangleButton (used as a readability plate) behind a text object.
// The plate sits at z+0.1 (slightly behind the text) to avoid z-fighting.
export function positionPlateBehind(plate: SceneObject, textObj: SceneObject): void {
    try {
        const pos = textObj.getTransform().getLocalPosition();
        plate.getTransform().setLocalPosition(new vec3(pos.x, pos.y, pos.z + 0.1));
        plate.getTransform().setLocalScale(new vec3(1, 1, 1));
    } catch (e) {}
}

// Hides the default label text inside a UIKit plate/button
export function hidePlateLabel(plate: SceneObject): void {
    try {
        for (let i = 0; i < plate.getChildrenCount(); i++) {
            const child = plate.getChild(i);
            const txt = child.getComponent('Component.Text') as any;
            if (txt) { txt.text = ''; txt.enabled = false; }
        }
    } catch (e) {}
}

// Forces UIKit RectangleButton visual properties (colors, border, corner radius).
// Must be called repeatedly for ~90 frames because UIKit overwrites these during init.
export function forcePlateColor(plate: SceneObject, borderColor: vec4, radius: number = 2.0): void {
    try {
        const comps = plate.getComponents('ScriptComponent') as any[];
        for (const sc of comps) {
            if (sc && typeof sc.visual !== 'undefined') {
                const v = sc.visual;
                if (!v) continue;
                try { v.shouldColorChange = false; } catch (e) {}
                try { v.borderDefaultColor = borderColor; } catch (e) {}
                try { v.borderHoveredColor = borderColor; } catch (e) {}
                try { v.baseDefaultColor = U.panel; } catch (e) {}
                try { v.baseHoveredColor = U.panel; } catch (e) {}
                try { v.defaultHasBorder = true; } catch (e) {}
                try { v.hoveredHasBorder = true; } catch (e) {}
                try { v.defaultBorderSize = 0.15; } catch (e) {}
                try { v.isBorderGradient = false; } catch (e) {}
                try { v.cornerRadius = radius; } catch (e) {}
            }
        }
    } catch (e) {}
}

// Disables UIKit's automatic color change on hover/press for a button.
// Called early (frame 3) so our forced colors don't get overwritten by UIKit hover logic.
export function disableColorChange(btn: SceneObject | null): void {
    if (!btn) return;
    try {
        const comps = btn.getComponents('ScriptComponent') as any[];
        for (const sc of comps) {
            if (sc && sc.visual) {
                sc.visual.shouldColorChange = false;
                return;
            }
        }
    } catch (e) {}
}

// Disables physics colliders and interactable components on plates.
// Plates are UIKit buttons repurposed as readability backgrounds — they shouldn't
// respond to hand pinch interactions (would steal input from actual buttons).
export function disablePlateInteraction(plates: (SceneObject | null)[]): void {
    for (const plate of plates) {
        if (!plate) continue;
        try {
            const col = plate.getComponent('Physics.ColliderComponent') as any;
            if (col) col.enabled = false;
        } catch (e) {}
        try {
            const comps = plate.getComponents('ScriptComponent') as any[];
            for (const sc of comps) {
                if (sc && typeof sc.interactable !== 'undefined' && sc.interactable) {
                    try { sc.interactable.enabled = false; } catch (e) {}
                }
                if (sc && typeof sc.collider !== 'undefined' && sc.collider) {
                    try { sc.collider.enabled = false; } catch (e) {}
                }
            }
        } catch (e) {}
    }
}

// Math helpers used by countdown and confetti animations
export function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}

export function lerp(from: number, to: number, t: number): number {
    return from + (to - from) * t;
}

// Elastic ease-out: overshoots then settles. Used for countdown number bounce.
// Creates a "springy" feel like the number is popping in and bouncing to rest.
export function easeOutElastic(t: number): number {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
}
