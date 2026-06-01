// Name This Race Screen — sixth screen in the RunnAR flow.
// Spec: design/name-race/screen-name-this-race.html.
// 5 states: idle → listening → transcribing → confirm → saved (auto-fade to Menu).
//
// This module renders all states under a single root. The caller (UIManager /
// GhostRunner) is responsible for:
//   - Wiring SIK pinch handlers to the tagged SceneObjects (buttons / mic).
//   - Driving VoiceNameInput and calling setState() to swap the hero zone.
//   - Calling RaceAttemptStore.renameAttempt when the user saves.

import {makeText, suppressTextBackground} from "./UIHelpers";
import {U} from "./UIColors";

export type NameRaceVisualState = "idle" | "listening" | "transcribing" | "confirm" | "saved";

export interface NameRaceContext {
    // Win/loss context is intentionally NOT here — the preceding Results
    // screen (with confetti) already shows YOU WON/LOST + time + km for 5s
    // before this screen appears. This screen is JUST about naming.
    isPB: boolean;               // toggles Saved state's ✓ → ★ (yellow)
    autoName: string;            // shown in the "SAVE AS …" pill label
}

export interface NameRaceCallbacks {
    onRecord: () => void;        // Idle → Listening (was onTapToSpeak)
    onUseDate: () => void;       // Idle → commit auto-name, exit to Menu (was onSaveAsDate)
    onStop: () => void;          // Listening/Transcribing → Confirm
    onCancel: () => void;        // Listening/Transcribing → Idle
    onSave: () => void;          // Confirm → Saved
    onRetry: () => void;         // Confirm → Listening (clear transcript)
}

// Pre-built UIKit RectangleButtons handed in from the caller. The screen
// positions / styles / labels / shows them; the caller wires pinch handlers.
// Other states' buttons (stop/cancel/save/retry) will use dynamic text pills
// for now — they're transient and we can upgrade them later.
export interface NameRaceExternalButtons {
    recordBtn: SceneObject | null;
    useDateBtn: SceneObject | null;
}

// All sizing values trace back to design/name-race/screen-name-this-race.html.
// Mockup scale: 1 cm world = 10 px CSS. Frame is 60 x 40 cm at z=-80.
// Per visual-check 2026-05-23 the LS preview's safe horizontal zone is ±13 cm.
const SCREEN_Z_OFFSET: number = -0.01;
// Vertical layout. Win/loss subtitle removed — the preceding Results screen
// (with confetti, plays for 5s) covers that. This screen is minimal: title
// + two stacked pill buttons (no hint). Title pulled down + pills pulled up
// so the trio reads as one coherent group instead of three stranded rows.
// (Codex consult 2026-05-24: title-to-primary distance was 13 cm — way too
// loose. New gap is 8 cm with 5.5 cm between pill centers = 1 cm visible gap.)
const TITLE_Y: number = 8.5;
const HERO_TOP_Y: number = 3;            // for non-Idle hero zones
const PILL_ROW_Y: number = -6;           // Listening/Transcribing/Confirm horizontal row
const STACKED_PILL_Y_PRIMARY: number = 0.5;
const STACKED_PILL_Y_GHOST: number = -5.0;
// Staging Y for external UIKit pills before they're styled — keep them
// far off-screen so UIKit's default white-border render is never visible.
// After PILL_REVEAL_FRAME passes of re-applied styling, move to the real Y.
// (Codex consult 2026-05-24 — fixes white-flash-before-first-hover.)
const PILL_STAGING_Y: number = 999;
const PILL_REVEAL_FRAME: number = 6;

// Font sizes.
const FONT_TITLE: number = 64;           // "SAVE THIS RUN"
const FONT_HERO_PROMPT: number = 56;     // "Listening…" / "Hearing you…"
const FONT_HINT: number = 30;
const FONT_TRANSCRIPT: number = 48;
const FONT_CONFIRM_CARD: number = 44;
const FONT_PILL_LABEL: number = 30;      // 2.13:1 ratio vs FONT_TITLE 64 (was 1.6:1 at 40)
const FONT_SAVED_CAPTION: number = 40;
const FONT_RETURNING: number = 28;
const FONT_SUCCESS: number = 132;

const OUTLINE_TITLE: number = 0.06;
const OUTLINE_HERO: number = 0.06;
const OUTLINE_HINT: number = 0.02;
const OUTLINE_TRANSCRIPT: number = 0.05;
const OUTLINE_SUCCESS: number = 0.10;

// 6 waveform bars, x-positions distributed across ±2.5 cm of center.
const WAVE_BAR_XS: number[] = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5];

export class NameRaceScreen {
    private parent: SceneObject | null = null;
    private root: SceneObject | null = null;
    private scriptComp: ScriptComponent;
    private context: NameRaceContext | null = null;
    private callbacks: NameRaceCallbacks | null = null;
    private state: NameRaceVisualState = "idle";
    private heroObjects: SceneObject[] = [];
    // Subtitle (YOU WON + time + km) built once at build() time, persists
    // across state changes; only the hero zone is rebuilt per state.
    private subtitleObjects: SceneObject[] = [];
    private waveAnimEvt: any = null;
    private waveBars: SceneObject[] = [];

    // External UIKit pill buttons (passed in via build()). Positioned and
    // labeled per visual state; show()/hide() toggles their visibility.
    private extButtons: NameRaceExternalButtons = { recordBtn: null, useDateBtn: null };

    // Transient dynamic-text "pills" for the voice flow states (Listening /
    // Transcribing / Confirm). Real UIKit buttons for those can come later;
    // for now those states aren't reachable from Idle UI without a pinch.
    private stopBtn: SceneObject | null = null;
    private cancelBtn: SceneObject | null = null;
    private saveBtn: SceneObject | null = null;
    private retryBtn: SceneObject | null = null;

    constructor(scriptComp: ScriptComponent) {
        this.scriptComp = scriptComp;
    }

    build(parent: SceneObject, ctx: NameRaceContext, callbacks: NameRaceCallbacks, ext: NameRaceExternalButtons): void {
        this.destroy();
        this.parent = parent;
        this.context = ctx;
        this.callbacks = callbacks;
        this.extButtons = ext;
        this.state = "idle";

        this.root = global.scene.createSceneObject("NameRaceRoot_Inner");
        this.root.setParent(parent);
        this.root.getTransform().setLocalPosition(new vec3(0, 0, 0));

        this.buildTitle();
        this.styleExternalPills();
        this.setVisualState("idle");
        print("NameRaceScreen: built (pb=" + ctx.isPB + ")");
    }

    show(): void { if (this.root) { this.root.enabled = true; } }
    hide(): void { if (this.root) { this.root.enabled = false; } }

    setVisualState(s: NameRaceVisualState): void {
        // Debounce re-entry: VoiceNameInput.reset() → setState("idle") followed
        // immediately by startListening() → setState("listening") (RETRY path)
        // can fire two onState callbacks back-to-back. Without this guard the
        // user sees a brief TAP TO SPEAK / SAVE AS DATE relabel flash before
        // it snaps to STOP / CANCEL.
        if (s === this.state) { return; }
        this.state = s;
        this.clearHero();
        if (s === "idle") { this.buildIdle(); }
        else if (s === "listening") { this.buildListening(); }
        else if (s === "transcribing") { this.buildTranscribing(""); }
        else if (s === "confirm") { this.buildConfirm(""); }
        else if (s === "saved") { this.buildSaved("", false); }
    }

    // Specialized setters that need extra payload — separate from setVisualState
    // because the visual state itself doesn't change; only the inner text does.
    updateTranscribing(partialText: string): void {
        if (this.state !== "transcribing") { this.state = "transcribing"; this.clearHero(); }
        this.buildTranscribing(partialText);
    }
    updateConfirm(finalText: string): void {
        this.state = "confirm";
        this.clearHero();
        this.buildConfirm(finalText);
    }
    updateSaved(savedName: string, isPb: boolean): void {
        this.state = "saved";
        this.clearHero();
        this.buildSaved(savedName, isPb);
    }

    destroy(): void {
        this.stopWaveAnim();
        for (const obj of this.heroObjects) { try { obj.destroy(); } catch (e) {} }
        this.heroObjects = [];
        for (const obj of this.subtitleObjects) { try { obj.destroy(); } catch (e) {} }
        this.subtitleObjects = [];
        // External pills aren't ours to destroy — just hide them.
        this.hideExternalPills();
        if (this.root) { try { this.root.destroy(); } catch (e) {} this.root = null; }
        this.stopBtn = null;
        this.cancelBtn = null;
        this.saveBtn = null;
        this.retryBtn = null;
    }

    // ---- Tagged interactable getters (caller wires SIK to these) ---------

    getRecordBtn(): SceneObject | null { return this.extButtons.recordBtn; }
    getUseDateBtn(): SceneObject | null { return this.extButtons.useDateBtn; }
    getStopBtn(): SceneObject | null { return this.stopBtn; }
    getCancelBtn(): SceneObject | null { return this.cancelBtn; }
    getSaveBtn(): SceneObject | null { return this.saveBtn; }
    getRetryBtn(): SceneObject | null { return this.retryBtn; }

    // ---- Builders -------------------------------------------------------

    private buildTitle(): void {
        if (!this.root) { return; }
        // Single screen title — "SAVE THIS RUN". Win/loss + time live on the
        // preceding Results screen (which plays for 5s before this appears).
        const titleObj = global.scene.createSceneObject("NameRace_Title");
        titleObj.setParent(this.root);
        titleObj.getTransform().setLocalPosition(new vec3(0, TITLE_Y, SCREEN_Z_OFFSET));
        const titleTxt = makeText(titleObj, FONT_TITLE, U.white, OUTLINE_TITLE);
        titleTxt.text = "SAVE THIS RUN";
        try { titleTxt.outlineSettings.fill.color = U.cyan; } catch (e) {}
        suppressTextBackground(titleTxt);
        // Stored in subtitleObjects for destroy() — naming is historical;
        // the field holds any persistent chrome built once at build() time.
        this.subtitleObjects.push(titleObj);
    }

    // Position the two external UIKit pills.
    private positionExternalPills(primaryY: number, ghostY: number): void {
        if (this.extButtons.recordBtn) {
            this.extButtons.recordBtn.getTransform().setLocalPosition(new vec3(0, primaryY, SCREEN_Z_OFFSET));
        }
        if (this.extButtons.useDateBtn) {
            this.extButtons.useDateBtn.getTransform().setLocalPosition(new vec3(0, ghostY, SCREEN_Z_OFFSET));
        }
    }

    // Stage UIKit pills offscreen, style them, then reveal after PILL_REVEAL_FRAME.
    // Buttons stay ENABLED permanently — disabling/re-enabling is what triggered
    // UIKit's white-border re-init flash. Visibility = position only.
    // (Codex consult 2026-05-24.)
    private styleExternalPills(): void {
        // Always start offscreen — any white default UIKit renders happens here.
        this.positionExternalPills(PILL_STAGING_Y, PILL_STAGING_Y);

        // Ensure buttons stay enabled (edit-time default is now true offscreen).
        try { if (this.extButtons.recordBtn) { this.extButtons.recordBtn.enabled = true; } } catch (e) {}
        try { if (this.extButtons.useDateBtn) { this.extButtons.useDateBtn.enabled = true; } } catch (e) {}

        // Synchronous styling pass — sets cyan colors before any visible frame.
        this.applyAllPillStyling();

        // Keep re-applying for 90 frames; reveal at frame PILL_REVEAL_FRAME.
        let frame = 0;
        const evt = this.scriptComp.createEvent("UpdateEvent");
        evt.bind(() => {
            if (!this.root || this.state !== "idle") {
                try { evt.enabled = false; } catch (e) {}
                return;
            }
            this.applyAllPillStyling();
            if (frame === PILL_REVEAL_FRAME) {
                this.positionExternalPills(STACKED_PILL_Y_PRIMARY, STACKED_PILL_Y_GHOST);
            }
            if (frame >= 90) {
                try { evt.enabled = false; } catch (e) {}
                return;
            }
            frame++;
        });
    }

    private applyAllPillStyling(): void {
        this.disableBtnColorChange(this.extButtons.recordBtn);
        this.disableBtnColorChange(this.extButtons.useDateBtn);
        if (this.extButtons.recordBtn) {
            this.applyPillColors(this.extButtons.recordBtn, "primary");
            this.labelExternalPill(this.extButtons.recordBtn, "TAP TO SPEAK", U.cyan);
            this.flushButtonRender(this.extButtons.recordBtn);
        }
        if (this.extButtons.useDateBtn && this.context) {
            this.applyPillColors(this.extButtons.useDateBtn, "ghost");
            const dateLabel = "SAVE AS \"" + this.context.autoName.toUpperCase() + "\"";
            this.labelExternalPill(this.extButtons.useDateBtn, dateLabel, U.whiteSoft);
            this.flushButtonRender(this.extButtons.useDateBtn);
        }
    }

    // Try to flush UIKit's render state after mutating visual.* properties.
    // Per the SpectaclesUIKit custom-visual docs, button.initialize() applies
    // any pending visual changes. Some script versions expose refresh() or
    // updateStyle() instead — try all of them safely.
    private flushButtonRender(btn: SceneObject | null): void {
        if (!btn) { return; }
        try {
            const comps = btn.getComponents("ScriptComponent") as any[];
            for (const sc of comps) {
                if (!sc) { continue; }
                try { if (typeof sc.initialize === "function") { sc.initialize(); } } catch (e) {}
                try { if (sc.visual && typeof sc.visual.refresh === "function") { sc.visual.refresh(); } } catch (e) {}
                try { if (sc.visual && typeof sc.visual.updateStyle === "function") { sc.visual.updateStyle(); } } catch (e) {}
                try { if (sc.visual && typeof sc.visual.applyStyle === "function") { sc.visual.applyStyle(); } } catch (e) {}
            }
        } catch (e) {}
    }

    private disableBtnColorChange(btn: SceneObject | null): void {
        if (!btn) { return; }
        try {
            const comps = btn.getComponents("ScriptComponent") as any[];
            for (const sc of comps) {
                if (sc && sc.visual) { sc.visual.shouldColorChange = false; return; }
            }
        } catch (e) {}
    }

    // Apply per-state Path-Pioneer-style border config. `sc.visual` may not
    // expose the RoundedRectangleVisual directly — some UIKit versions route
    // it through a wrapper. Try both `.visual` and `._visual` (private field).
    // Also try setting via every property the visual class is known to expose.
    // (Research 2026-05-24 — three parallel agents converged on this recipe.)
    private applyPillColors(btn: SceneObject | null, kind: "primary" | "ghost" | "cyan" | "orange"): void {
        if (!btn) { return; }
        try {
            const comps = btn.getComponents("ScriptComponent") as any[];
            for (const sc of comps) {
                if (!sc) { continue; }
                // Try the public .visual first, fall back to private ._visual.
                const v = sc.visual || sc._visual;
                if (!v) { continue; }
                try { v.shouldColorChange = false; } catch (e) {}
                try { v.defaultHasBorder = true; v.hoveredHasBorder = true; v.triggeredHasBorder = true; } catch (e) {}
                try { v.defaultBorderType = "Color"; v.hoveredBorderType = "Color"; v.triggeredBorderType = "Color"; } catch (e) {}
                try { v.isBorderGradient = false; } catch (e) {}
                const fill = U.panel;
                try { v.baseDefaultColor = fill; v.baseHoveredColor = fill; v.baseTriggeredColor = fill; } catch (e) {}
                try { v.defaultBaseType = "Color"; v.hoveredBaseType = "Color"; v.triggeredBaseType = "Color"; } catch (e) {}
                // Pick border color + thickness based on kind.
                // "primary"/"cyan" — high-emphasis cyan (matches TAP TO SPEAK / STOP / SAVE).
                // "orange" — warning/destructive accent (matches CANCEL / RETRY in transient states).
                // "ghost" — soft cyan (matches SAVE AS DATE secondary in Idle).
                let border: vec4 = U.cyan;
                let sz = 0.10, szTrig = 0.12;
                if (kind === "ghost") { border = U.cyanDim; sz = 0.08; szTrig = 0.10; }
                else if (kind === "orange") { border = U.orange; sz = 0.10; szTrig = 0.12; }
                try { v.borderDefaultColor = border; v.borderHoveredColor = border; v.borderTriggeredColor = border; } catch (e) {}
                try { v._borderDefaultColor = border; v._borderHoveredColor = border; v._borderTriggeredColor = border; } catch (e) {}
                try { v.defaultBorderSize = sz; v.hoveredBorderSize = sz; v.triggeredBorderSize = szTrig; } catch (e) {}
                // Force a re-render via the dirty flag the source uses.
                try { v.needsVisualStateUpdate = true; } catch (e) {}
                return;
            }
        } catch (e) {}
    }

    // Re-style a persistent UIKit pill on every VoiceState transition. Same
    // colors + flush sequence as styleExternalPills uses on Idle, but driven
    // from the transient-state builders (Listening/Transcribing/Confirm) so a
    // single tappable button can act as STOP / SAVE depending on context.
    private relabelPrimary(label: string, kind: "cyan" | "orange" | "ghost"): void {
        if (!this.extButtons.recordBtn) { return; }
        const tone = kind === "cyan" ? U.cyan : kind === "orange" ? U.orange : U.cyanDim;
        this.applyPillColors(this.extButtons.recordBtn, kind);
        this.labelExternalPill(this.extButtons.recordBtn, label, tone);
        this.flushButtonRender(this.extButtons.recordBtn);
    }

    private relabelSecondary(label: string, kind: "cyan" | "orange" | "ghost"): void {
        if (!this.extButtons.useDateBtn) { return; }
        const tone = kind === "cyan" ? U.cyan : kind === "orange" ? U.orange : U.cyanDim;
        this.applyPillColors(this.extButtons.useDateBtn, kind);
        this.labelExternalPill(this.extButtons.useDateBtn, label, tone);
        this.flushButtonRender(this.extButtons.useDateBtn);
    }

    // Hide pills by parking them offscreen — NEVER toggle enabled (that
    // triggers UIKit's white-border re-init flash on re-entry).
    private hideExternalPills(): void {
        this.positionExternalPills(PILL_STAGING_Y, PILL_STAGING_Y);
    }

    private buildIdle(): void {
        if (!this.root || !this.context) { return; }
        // Hint removed per user request — the title "SAVE THIS RUN" plus the
        // two clearly-labeled buttons are self-explanatory.
        // NOTE: do NOT enable the external pill buttons here. styleExternalPills
        // (called from build() before setVisualState) handles enable timing —
        // it keeps the buttons disabled until phase 1 styling is in place,
        // preventing UIKit's default white-border flash. Labels are applied
        // there too. (Codex + visual-check 2026-05-24.)
        //
        // BUT: if we're re-entering Idle from a transient state (e.g. user hit
        // Cancel in Listening), the persistent pills are still positioned at
        // PILL_ROW_Y side-by-side with STOP/CANCEL labels. Restore the stacked
        // TAP TO SPEAK / SAVE AS DATE layout. styleExternalPills's initial
        // PILL_REVEAL_FRAME staging only runs once on first build.
        this.positionExternalPills(STACKED_PILL_Y_PRIMARY, STACKED_PILL_Y_GHOST);
        this.relabelPrimary("TAP TO SPEAK", "cyan");
        const dateLabel = "SAVE AS \"" + this.context.autoName.toUpperCase() + "\"";
        this.relabelSecondary(dateLabel, "ghost");
    }

    // Force a UIKit button's child label text. Mirrors UIHelpers.forceButtonLabel
    // pattern but lets us customize size + color per pill. The original strict
    // child.name === "Label" check was wrong — UIKit RectangleButton's label
    // child can have other names depending on prefab version; we fall through
    // to first descendant with a Text component (same approach as
    // configureButtonLabel and forceButtonLabel in UIHelpers.ts).
    private labelExternalPill(btn: SceneObject | null, label: string, color: vec4): void {
        if (!btn) { return; }
        const styleTxt = (txt: any) => {
            txt.enabled = true;
            txt.text = label;
            txt.size = FONT_PILL_LABEL;
            try { txt.textFill.mode = 0; txt.textFill.color = color; } catch (e) {}
            try { txt.outlineSettings.enabled = true; txt.outlineSettings.fill.color = color; txt.outlineSettings.size = 0.04; } catch (e) {}
            try { txt.depthTest = false; txt.renderOrder = 12; } catch (e) {}
            suppressTextBackground(txt);
        };
        try {
            // Pass 1: any direct child with a Text component (UIKit usually
            // places Label as direct child).
            for (let i = 0; i < btn.getChildrenCount(); i++) {
                const child = btn.getChild(i);
                try {
                    const txt = child.getComponent("Component.Text") as any;
                    if (txt) { styleTxt(txt); return; }
                } catch (e) {}
            }
            // Pass 2: depth-first descendants.
            const recurse = (obj: SceneObject): boolean => {
                for (let i = 0; i < obj.getChildrenCount(); i++) {
                    const c = obj.getChild(i);
                    try {
                        const t = c.getComponent("Component.Text") as any;
                        if (t) { styleTxt(t); return true; }
                    } catch (e) {}
                    if (recurse(c)) { return true; }
                }
                return false;
            };
            recurse(btn);
        } catch (e) {}
    }

    private buildListening(): void {
        if (!this.root) { return; }
        // Waveform bars
        this.waveBars = [];
        for (let i = 0; i < WAVE_BAR_XS.length; i++) {
            const bar = global.scene.createSceneObject("NameRace_WaveBar_" + i);
            bar.setParent(this.root);
            bar.getTransform().setLocalPosition(new vec3(WAVE_BAR_XS[i], HERO_TOP_Y - 0.5, SCREEN_Z_OFFSET));
            // Each "bar" is a 60pt cyan █ glyph; we animate scale-Y via Text size pulse.
            const barTxt = makeText(bar, 60, U.cyan, 0.06);
            barTxt.text = "█";
            suppressTextBackground(barTxt);
            this.heroObjects.push(bar);
            this.waveBars.push(bar);
        }
        this.startWaveAnim();

        // "Listening…" prompt
        const prompt = global.scene.createSceneObject("NameRace_Prompt");
        prompt.setParent(this.root);
        prompt.getTransform().setLocalPosition(new vec3(0, 0, SCREEN_Z_OFFSET));
        const promptTxt = makeText(prompt, FONT_HERO_PROMPT, U.white, OUTLINE_HERO);
        promptTxt.text = "LISTENING…";
        suppressTextBackground(promptTxt);
        this.heroObjects.push(prompt);

        // Hint
        const hint = global.scene.createSceneObject("NameRace_ListenHint");
        hint.setParent(this.root);
        hint.getTransform().setLocalPosition(new vec3(0, -3, SCREEN_Z_OFFSET));
        const hintTxt = makeText(hint, FONT_HINT, U.dim, OUTLINE_HINT);
        hintTxt.text = "SPEAK NATURALLY · TAP STOP WHEN DONE";
        suppressTextBackground(hintTxt);
        this.heroObjects.push(hint);

        // Repurpose the two persistent UIKit buttons (TAP TO SPEAK / SAVE AS DATE)
        // as STOP (primary) and CANCEL (secondary). Dynamic `buildPill` SceneObjects
        // had no SIK Interactable so they were visually present but not tappable —
        // user reaching Listening could not exit. Persistent buttons ARE tappable;
        // GhostRunner's NR_Primary / NR_Secondary wires dispatch per current state.
        // Position the two persistent pills side-by-side on a single row (X=-12 / +12),
        // both at PILL_ROW_Y. positionExternalPills only varies Y at X=0 so we set
        // local positions inline here.
        try {
            if (this.extButtons.recordBtn) {
                this.extButtons.recordBtn.getTransform().setLocalPosition(new vec3(-12, PILL_ROW_Y, SCREEN_Z_OFFSET));
            }
            if (this.extButtons.useDateBtn) {
                this.extButtons.useDateBtn.getTransform().setLocalPosition(new vec3(12, PILL_ROW_Y, SCREEN_Z_OFFSET));
            }
        } catch (e) {}
        this.relabelPrimary("STOP", "cyan");
        this.relabelSecondary("CANCEL", "orange");
        // Expose the persistent buttons as the transient slots so wireNameRaceTransientButtons
        // (still called for back-compat) finds them and the tap actually fires.
        this.stopBtn = this.extButtons.recordBtn;
        this.cancelBtn = this.extButtons.useDateBtn;
    }

    private buildTranscribing(partialText: string): void {
        if (!this.root) { return; }
        // Transcript line + cursor
        const tx = global.scene.createSceneObject("NameRace_Transcript");
        tx.setParent(this.root);
        tx.getTransform().setLocalPosition(new vec3(0, 1, SCREEN_Z_OFFSET));
        const txTxt = makeText(tx, FONT_TRANSCRIPT, U.white, OUTLINE_TRANSCRIPT);
        // Empty partial → just a quoted cursor, no dots. Previously rendered
        // "…│" which looked like a stale loading state when an early empty
        // partial fired before the real text arrived.
        const shown = partialText.length > 0 ? "\"" + partialText + "│\"" : "\"│\"";
        txTxt.text = shown;
        suppressTextBackground(txTxt);
        this.heroObjects.push(tx);

        // Hint
        const hint = global.scene.createSceneObject("NameRace_TxHint");
        hint.setParent(this.root);
        hint.getTransform().setLocalPosition(new vec3(0, -3, SCREEN_Z_OFFSET));
        const hintTxt = makeText(hint, FONT_HINT, U.dim, OUTLINE_HINT);
        hintTxt.text = "HEARING YOU…";
        suppressTextBackground(hintTxt);
        this.heroObjects.push(hint);

        // Same persistent-button approach as buildListening — STOP/CANCEL.
        // Position the two persistent pills side-by-side on a single row (X=-12 / +12),
        // both at PILL_ROW_Y. positionExternalPills only varies Y at X=0 so we set
        // local positions inline here.
        try {
            if (this.extButtons.recordBtn) {
                this.extButtons.recordBtn.getTransform().setLocalPosition(new vec3(-12, PILL_ROW_Y, SCREEN_Z_OFFSET));
            }
            if (this.extButtons.useDateBtn) {
                this.extButtons.useDateBtn.getTransform().setLocalPosition(new vec3(12, PILL_ROW_Y, SCREEN_Z_OFFSET));
            }
        } catch (e) {}
        this.relabelPrimary("STOP", "cyan");
        this.relabelSecondary("CANCEL", "orange");
        this.stopBtn = this.extButtons.recordBtn;
        this.cancelBtn = this.extButtons.useDateBtn;
    }

    private buildConfirm(finalText: string): void {
        if (!this.root) { return; }
        // Confirm card — bordered cyan plate around the text
        const card = global.scene.createSceneObject("NameRace_ConfirmCard");
        card.setParent(this.root);
        card.getTransform().setLocalPosition(new vec3(0, 2, SCREEN_Z_OFFSET));
        const cardTxt = makeText(card, FONT_CONFIRM_CARD, U.white, OUTLINE_HERO);
        cardTxt.text = "\"" + (finalText || "…") + "\"";
        try { cardTxt.outlineSettings.fill.color = U.cyan; } catch (e) {}
        suppressTextBackground(cardTxt);
        this.heroObjects.push(card);

        // "Save this name?" hint
        const hint = global.scene.createSceneObject("NameRace_ConfirmHint");
        hint.setParent(this.root);
        hint.getTransform().setLocalPosition(new vec3(0, -2, SCREEN_Z_OFFSET));
        const hintTxt = makeText(hint, FONT_HINT, U.whiteSoft, OUTLINE_HINT);
        hintTxt.text = "SAVE THIS NAME?";
        suppressTextBackground(hintTxt);
        this.heroObjects.push(hint);

        // Repurpose persistent buttons as SAVE / RETRY for the Confirm step.
        // Position the two persistent pills side-by-side on a single row (X=-12 / +12),
        // both at PILL_ROW_Y. positionExternalPills only varies Y at X=0 so we set
        // local positions inline here.
        try {
            if (this.extButtons.recordBtn) {
                this.extButtons.recordBtn.getTransform().setLocalPosition(new vec3(-12, PILL_ROW_Y, SCREEN_Z_OFFSET));
            }
            if (this.extButtons.useDateBtn) {
                this.extButtons.useDateBtn.getTransform().setLocalPosition(new vec3(12, PILL_ROW_Y, SCREEN_Z_OFFSET));
            }
        } catch (e) {}
        this.relabelPrimary("SAVE", "cyan");
        this.relabelSecondary("RETRY", "orange");
        this.saveBtn = this.extButtons.recordBtn;
        this.retryBtn = this.extButtons.useDateBtn;
    }

    private buildSaved(savedName: string, isPb: boolean): void {
        if (!this.root) { return; }
        // Saved is a celebratory dead-end (auto-fades to Menu via commitName) —
        // hide the persistent pills so they don't compete with the ✓ / ★ glyph.
        this.hideExternalPills();
        // Success glyph — ✓ green or ★ yellow for PB
        const glyph = global.scene.createSceneObject("NameRace_SuccessGlyph");
        glyph.setParent(this.root);
        glyph.getTransform().setLocalPosition(new vec3(0, 3, SCREEN_Z_OFFSET));
        const glyphTxt = makeText(glyph, FONT_SUCCESS, isPb ? U.yellow : U.green, OUTLINE_SUCCESS);
        glyphTxt.text = isPb ? "★" : "✓";
        suppressTextBackground(glyphTxt);
        this.heroObjects.push(glyph);

        // Caption
        const cap = global.scene.createSceneObject("NameRace_SavedCaption");
        cap.setParent(this.root);
        cap.getTransform().setLocalPosition(new vec3(0, -2, SCREEN_Z_OFFSET));
        const capTxt = makeText(cap, FONT_SAVED_CAPTION, U.white, 0.04);
        capTxt.text = "SAVED AS \"" + (savedName || "").toUpperCase() + "\"";
        suppressTextBackground(capTxt);
        this.heroObjects.push(cap);

        // Returning hint
        const ret = global.scene.createSceneObject("NameRace_Returning");
        ret.setParent(this.root);
        ret.getTransform().setLocalPosition(new vec3(0, -5, SCREEN_Z_OFFSET));
        const retTxt = makeText(ret, FONT_RETURNING, U.whiteSoft, 0.03);
        retTxt.text = "RETURNING TO MENU…";
        suppressTextBackground(retTxt);
        this.heroObjects.push(ret);
    }

    // Shared pill helper — same pattern as RaceSelectionScreen.buildPill.
    private buildPill(name: string, xCm: number, yCm: number, label: string, kind: "cyan" | "orange" | "ghost"): SceneObject {
        const pill = global.scene.createSceneObject("NameRace_Pill_" + name);
        if (this.root) { pill.setParent(this.root); }
        pill.getTransform().setLocalPosition(new vec3(xCm, yCm, SCREEN_Z_OFFSET));

        const txtObj = global.scene.createSceneObject("NameRace_Pill_" + name + "_Text");
        txtObj.setParent(pill);
        txtObj.getTransform().setLocalPosition(new vec3(0, 0, 0));
        const fill = kind === "cyan" ? U.cyan : kind === "orange" ? U.orange : U.whiteSoft;
        const txt = makeText(txtObj, FONT_PILL_LABEL, fill, 0.06);
        txt.text = label;
        try { txt.outlineSettings.fill.color = fill; } catch (e) {}
        suppressTextBackground(txt);
        (pill as any).__pillKind = kind;
        return pill;
    }

    private clearHero(): void {
        this.stopWaveAnim();
        for (const obj of this.heroObjects) { try { obj.destroy(); } catch (e) {} }
        this.heroObjects = [];
        // External pills (recordBtn/useDateBtn) are repurposed across ALL non-saved
        // states now — Idle shows them stacked as TAP TO SPEAK/SAVE AS DATE,
        // Listening/Transcribing as STOP/CANCEL, Confirm as SAVE/RETRY. Each
        // builder positions+relabels them, so we don't hide here. The "saved"
        // builder owns the hide.
        this.stopBtn = null;
        this.cancelBtn = null;
        this.saveBtn = null;
        this.retryBtn = null;
        this.waveBars = [];
    }

    // Animates the waveform bars by pulsing their font size between 40 and 80
    // on a staggered sine wave. Cheap visual — no real audio analysis.
    private startWaveAnim(): void {
        this.stopWaveAnim();
        const start = getTime();
        this.waveAnimEvt = this.scriptComp.createEvent("UpdateEvent");
        this.waveAnimEvt.bind(() => {
            const t = getTime() - start;
            for (let i = 0; i < this.waveBars.length; i++) {
                const bar = this.waveBars[i];
                if (!bar) { continue; }
                const phase = (t * 6) + (i * 0.6);
                const scale = 0.5 + 0.5 * Math.sin(phase); // 0..1
                try {
                    for (let c = 0; c < bar.getChildrenCount(); c++) {
                        const child = bar.getChild(c);
                        const txt = child.getComponent("Component.Text") as any;
                        if (txt) { txt.size = 30 + scale * 50; }
                    }
                    // Fallback: bar may have Text on itself
                    const t2 = bar.getComponent("Component.Text") as any;
                    if (t2) { t2.size = 30 + scale * 50; }
                } catch (e) {}
            }
        });
    }

    private stopWaveAnim(): void {
        if (this.waveAnimEvt) { try { this.waveAnimEvt.enabled = false; } catch (e) {} this.waveAnimEvt = null; }
    }
}
