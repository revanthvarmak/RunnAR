// RunnAR UIManager — Controls all 4 UI screens
// Screen 1: Menu (record/race/clear orbs + Bitmoji)
// Screen 2: Recording HUD (wrist-anchored timer + stats + stop)
// Screen 3: Race HUD (gap readout)
// Screen 4: Results (win/lose + confetti)

import {SIK} from "SpectaclesInteractionKit.lspkg/SIK"
import {GhostRunnerState} from "./GhostTypes"
import {U, CONFETTI_COLORS} from './UIColors'
import {makeText, forceButtonLabel, configureButtonLabel, positionPlateBehind, hidePlateLabel, forcePlateColor, disableColorChange, disablePlateInteraction, clamp01, lerp, easeOutElastic, suppressTextBackground, suppressSceneTextBackgrounds} from './UIHelpers'
import {RaceSelectionScreen, SelectionCallbacks, SelectionExternalButtons} from "./RaceSelectionScreen"
import {NameRaceScreen, NameRaceContext, NameRaceCallbacks, NameRaceExternalButtons, NameRaceVisualState} from "./NameRaceScreen"
import {RaceAttempt} from "./RaceAttempt"

export class UIManager {
    // Scene roots (created externally, passed in)
    private menuRoot: SceneObject;
    private recordingRoot: SceneObject;
    private raceRoot: SceneObject;
    private resultsRoot: SceneObject;
    private selectionRoot: SceneObject;
    private selectionScreen: RaceSelectionScreen | null = null;
    private nameRaceRoot: SceneObject;
    private nameRaceScreen: NameRaceScreen | null = null;

    // Buttons (passed in)
    private recordButton: SceneObject | null;
    private raceButton: SceneObject | null;
    private clearButton: SceneObject | null;
    private stopButton: SceneObject | null;
    private raceAgainButton: SceneObject | null;
    private menuButton: SceneObject | null;

    // Optional elements
    private bitmojiImage: SceneObject | null;
    private titlePlate: SceneObject | null;
    private pbPlate: SceneObject | null;

    // Internal text refs
    private timerText: any = null;
    private distText: any = null;
    private paceText: any = null;
    private recDot: any = null;
    private recLabel: any = null;
    private statsText: any = null;
    // SceneObjects for the wrist HUD's text content (timer, dist, pace, labels, etc).
    // Tracked separately from the Stop button so we can hide stats during Countdown
    // and Playing while keeping recordingRoot enabled — Stop must stay reachable
    // even when the race HUD on raceRoot is the active screen.
    private hudContentObjects: SceneObject[] = [];
    private toastObj: SceneObject | null = null;
    private toastEvt: any = null;
    private gapValueText: any = null;
    private gapStatusText: any = null;
    // Hysteresis state for the AHEAD/BEHIND status flip. Holds the last committed
    // ahead-ness so the text only changes when the user is unambiguously on one side
    // of the comparison — preventing flicker when the user's gap hovers near zero.
    private lastAheadState: boolean = false;
    // Once we've committed to a side at least once. Before this, the very first
    // update commits whatever side the user is on so the HUD doesn't lie at race start.
    private aheadStateInitialized: boolean = false;

    // Results
    private confettiObjects: SceneObject[] = [];
    private confettiSpeeds: number[] = [];
    private resultsStartTime: number = 0;
    private isWin: boolean = true;
    private resultsAnimEvt: any = null;
    private resultsDynamic: SceneObject[] = []; // dynamically created results elements

    // Wrist tracking
    private leftHand: any = null;
    private wristVisible: boolean = false;
    private defaultRecordingPos: vec3 = new vec3(0, 0, -30);

    // State
    private currentState: GhostRunnerState = "Menu";
    private bitmojiLoaded: boolean = false;
    private scriptComponent: ScriptComponent;
    private managedUpdateEvents: any[] = [];
    private countdownRoot: SceneObject | null = null;
    private countdownTimelineEvt: any = null;
    private countdownAnimEvts: any[] = [];
    private countdownObjects: SceneObject[] = [];
    private textBackgroundScrubFrames: number = 0;

    constructor(
        scriptComp: ScriptComponent,
        menuRoot: SceneObject,
        recordingRoot: SceneObject,
        raceRoot: SceneObject,
        resultsRoot: SceneObject,
        selectionRoot: SceneObject,
        nameRaceRoot: SceneObject,
        opts: {
            recordButton?: SceneObject;
            raceButton?: SceneObject;
            clearButton?: SceneObject;
            stopButton?: SceneObject;
            raceAgainButton?: SceneObject;
            menuButton?: SceneObject;
            bitmojiImage?: SceneObject;
            titlePlate?: SceneObject;
            pbPlate?: SceneObject;
        }
    ) {
        this.scriptComponent = scriptComp;
        this.menuRoot = menuRoot;
        this.recordingRoot = recordingRoot;
        this.raceRoot = raceRoot;
        this.resultsRoot = resultsRoot;
        this.selectionRoot = selectionRoot;
        this.nameRaceRoot = nameRaceRoot;

        this.recordButton = opts.recordButton || null;
        this.raceButton = opts.raceButton || null;
        this.clearButton = opts.clearButton || null;
        this.stopButton = opts.stopButton || null;
        this.raceAgainButton = opts.raceAgainButton || null;
        this.menuButton = opts.menuButton || null;
        this.bitmojiImage = opts.bitmojiImage || null;

        // Force enable all three menu orb buttons IMMEDIATELY at construction.
        // UIKit's RectangleButton script needs its SceneObject enabled before
        // it instantiates the `.visual` property. If raceButton starts disabled
        // (e.g. scene-tree default or GhostRunner's pre-uiManager gating on
        // hasSavedRuns), styleOrb silently no-ops for the first 90 frames
        // because sc.visual is undefined, and the orb renders nothing —
        // observed as "race orb invisible until I tap Clear." Forcing here
        // ensures UIKit boots up the visual before the per-frame styleOrb pass.
        try {
            if (this.recordButton) { this.recordButton.enabled = true; }
            if (this.raceButton) { this.raceButton.enabled = true; }
            if (this.clearButton) { this.clearButton.enabled = true; }
        } catch (e) {}
        this.titlePlate = opts.titlePlate || null;
        this.pbPlate = opts.pbPlate || null;

        // Setup hand tracking for wrist anchor
        try {
            this.leftHand = SIK.HandInputData.getHand("left");
            print("UIManager: left hand tracking ready");
        } catch (e) {
            print("UIManager: hand tracking not available");
        }
    }

    // ═══ INITIALIZATION ═══
    setup(): void {
        print("UIManager: setup...");
        // Store default recording HUD position for wrist tracking fallback
        try {
            this.defaultRecordingPos = this.recordingRoot.getTransform().getLocalPosition();
        } catch (e) {}
        this.buildMenuScreen();
        this.buildRecordingHud();
        this.buildRaceHud();
        // Selection screen is constructed eagerly so the module's events bind to
        // the script lifecycle. The actual scene-graph build happens lazily inside
        // buildSelectionScreen() — show/hide just toggles its root.
        this.selectionScreen = new RaceSelectionScreen(this.scriptComponent);
        this.nameRaceScreen = new NameRaceScreen(this.scriptComponent);
        this.requestTextBackgroundScrub(180);
        // Results screen built on demand (needs win/lose state)
        this.loadBitmoji2D();
        this.showScreen("Menu");

        // Per-frame update for wrist tracking + animations + button label forcing
        let frame = 0;
        this.createManagedUpdateEvent(() => {
            frame++;
            this.updateWristAnchor();
            if (this.textBackgroundScrubFrames > 0) {
                this.scrubAllTextBackgrounds();
                this.textBackgroundScrubFrames--;
            }
            if (this.currentState === "Recording" || this.currentState === "Playing") {
                this.pulseRecDot(frame);
            }
            // Force button labels for first 60 frames (UIKit overwrites them)
            if (frame <= 60) {
                if (this.stopButton) forceButtonLabel(this.stopButton, "STOP");
            }
            // Results buttons need continuous forcing — UIKit can overwrite labels long after init
            if (this.resultsRoot.enabled) {
                if (this.raceAgainButton) forceButtonLabel(this.raceAgainButton, "RACE AGAIN");
                if (this.menuButton) forceButtonLabel(this.menuButton, "MENU");
            }
        });
        this.scriptComponent.createEvent("OnDestroyEvent").bind(() => {
            this.destroy();
        });

        print("UIManager: setup complete — BUILD v10 (ALL screens z=-80 scaled)");
    }

    // ═══ STATE SWITCHING ═══
    private wristHudStartFrame: number = 0;
    showScreen(state: GhostRunnerState): void {
        const wasWristHudState = this.currentState === "Recording" || this.currentState === "Countdown" || this.currentState === "Playing";
        const isWristHudState = state === "Recording" || state === "Countdown" || state === "Playing";
        if (!wasWristHudState && isWristHudState) {
            this.wristVisible = false;
            this.wristHudStartFrame = 0; // reset frame counter for fallback
        }
        this.currentState = state;
        if (state !== "Countdown" && state !== "Playing") {
            this.clearCountdownOverlay();
        }

        // Hide all roots — buttons are children of roots, so they hide too
        this.menuRoot.enabled = false;
        this.recordingRoot.enabled = false;
        this.raceRoot.enabled = false;
        this.resultsRoot.enabled = false;
        if (this.selectionRoot) { this.selectionRoot.enabled = false; }
        if (this.nameRaceRoot) { this.nameRaceRoot.enabled = false; }
        this.setRunControlButtonsVisible(false);

        switch (state) {
            case "Menu":
                this.menuRoot.enabled = true;
                // Retry Bitmoji fetch if a prior attempt failed silently (offline,
                // Snap servers down, etc.). loadBitmoji2D is idempotent — once
                // bitmojiLoaded flips true, it won't fire again.
                if (!this.bitmojiLoaded) {
                    this.loadBitmoji2D();
                }
                // Force-enable the bitmojiImage child on every Menu entry so a
                // parent-disable cycle (Recording → Menu) can't leave the icon
                // hidden. Only runs when the texture has actually loaded.
                if (this.bitmojiLoaded && this.bitmojiImage) {
                    try { this.bitmojiImage.enabled = true; } catch (e) {}
                }
                break;
            case "Selection":
                if (this.selectionRoot) { this.selectionRoot.enabled = true; }
                if (this.selectionScreen) { this.selectionScreen.show(); }
                break;
            case "NameRace":
                if (this.nameRaceRoot) { this.nameRaceRoot.enabled = true; }
                if (this.nameRaceScreen) { this.nameRaceScreen.show(); }
                break;
            case "ScanForRecord":
            case "ScanForRace":
                // Scan — hide all graphical UI, let old scan guidance show
                break;
            case "Recording":
                // recordingRoot starts disabled; updateWristAnchor enables it the moment
                // the left wrist locks (intent: HUD reads off the wrist). Stop button
                // visibility follows the same gate via setRunControlButtonsVisible.
                this.recordingRoot.enabled = false;
                this.setHudContentVisible(true);
                this.setRunControlButtonsVisible(true);
                if (this.recDot) { this.recDot.text = "● RECORDING"; this.recDot.textFill.color = U.red; }
                break;
            case "Paused":
                // Offline-stop parking state. Stop button is a CHILD of recordingRoot,
                // so recordingRoot.enabled MUST be true here for the button to render —
                // otherwise the user can't retry the save. We can't rely on
                // updateWristAnchor to enable it because that path's gate only covers
                // Recording/Playing. Force it true directly here.
                this.recordingRoot.enabled = true;
                this.setHudContentVisible(true);
                this.setRunControlButtonsVisible(true);
                if (this.recDot) { this.recDot.text = "● PAUSED — connect to internet"; this.recDot.textFill.color = U.orange; }
                break;
            case "Countdown":
                // Same wrist-only HUD as Recording — the brief 3 s countdown overlay
                // sits at z=-80; the wrist HUD doesn't compete with it. Stop button
                // reaches user only if wrist is tracked (matches Recording behavior).
                this.recordingRoot.enabled = false;
                this.setHudContentVisible(true);
                this.setRunControlButtonsVisible(true);
                if (this.recDot) { this.recDot.text = "● GET READY"; this.recDot.textFill.color = U.cyan; }
                break;
            case "Playing":
                // Wrist HUD now matches Recording (device-test feedback: stats vanished
                // and Stop button appeared in front of head). Race-specific gap UI
                // still lives on raceRoot. recordingRoot stays disabled — updateWristAnchor
                // enables and wrist-anchors it when the user's left wrist is visible.
                this.raceRoot.enabled = true;
                this.recordingRoot.enabled = false;
                this.setHudContentVisible(true);
                this.setRunControlButtonsVisible(true);
                if (this.recDot) { this.recDot.text = "● RACING"; this.recDot.textFill.color = U.cyan; }
                break;
        }

        print("UIManager: showScreen -> " + state);
        this.requestTextBackgroundScrub(120);
    }

    // isNewPB gates the "★ NEW PERSONAL BEST ★" banner. Previously the banner
    // showed on every win, falsely labeling slower wins as PBs (Codex round 2
    // bug #C4). GhostRunner.finishRace passes the result from updateRaceTime.
    showResults(isWin: boolean, yourTime: number, ghostTime: number, isNewPB: boolean = false): void {
        this.isWin = isWin;
        this.currentState = "Menu"; // will switch to menu after
        this.clearCountdownOverlay();
        this.menuRoot.enabled = false;
        this.recordingRoot.enabled = false;
        this.raceRoot.enabled = false;
        this.resultsRoot.enabled = true;
        this.setRunControlButtonsVisible(false);

        // Build results dynamically (depends on win/lose)
        this.buildResultsScreen(isWin, yourTime, ghostTime, isNewPB);
    }

    hideResults(): void {
        this.resultsRoot.enabled = false;
        // Disable animation event
        if (this.resultsAnimEvt) {
            this.disableManagedEvent(this.resultsAnimEvt);
            this.resultsAnimEvt = null;
        }
        // Clean up all dynamically created results elements
        for (const obj of this.resultsDynamic) {
            try { obj.destroy(); } catch (e) {}
        }
        this.resultsDynamic = [];
        for (const obj of this.confettiObjects) { try { obj.destroy(); } catch (e) {} }
        this.confettiObjects = [];
        this.confettiSpeeds = [];
        this.confettiBaseSizes = [];
    }

    // Build & dispatch the new Race Selection screen. Caller (GhostRunner) supplies
    // the attempt list (already filtered to this anchor's runId) and three callbacks.
    // After build, the caller is responsible for showScreen("Selection") so the
    // root becomes visible and other roots hide.
    //
    // Tap wiring: this module attaches tags onto the row / pill / back-link
    // SceneObjects. The caller iterates getRowObjects() / getTabObjects() /
    // getBackLinkObject() and binds SIK InteractableComponent onTriggerEnd to the
    // callbacks. We keep the wiring outside RaceSelectionScreen so the screen
    // module itself has zero SIK dependency.
    buildSelectionScreen(attempts: RaceAttempt[], callbacks: SelectionCallbacks, ext?: SelectionExternalButtons): void {
        if (!this.selectionScreen || !this.selectionRoot) {
            print("UIManager: buildSelectionScreen — selection scene wiring missing; skipping");
            return;
        }
        // Auto-discover the delete-row hit-targets by name as a fallback if the
        // caller didn't pass them via SelectionExternalButtons.deleteSlots.
        // This unblocks the delete-X feature even when the @input slots on
        // GhostRunner haven't been wired manually in Lens Studio — we just walk
        // selectionRoot's children for "selDelRow0/1/2" and use whichever we
        // find. Idempotent: if ext already provides non-null slots, those win.
        const ensureDeleteSlots = (e: SelectionExternalButtons | undefined): SelectionExternalButtons => {
            const out: SelectionExternalButtons = e
                ? {
                    tabRecent: e.tabRecent,
                    tabBest: e.tabBest,
                    backBtn: e.backBtn,
                    rowSlots: e.rowSlots,
                    deleteSlots: e.deleteSlots ? e.deleteSlots.slice() : [null, null, null],
                }
                : { tabRecent: null, tabBest: null, backBtn: null, rowSlots: [null, null, null], deleteSlots: [null, null, null] };
            try {
                const root = this.selectionRoot;
                const findChild = (name: string): SceneObject | null => {
                    for (let i = 0; i < root.getChildrenCount(); i++) {
                        const c = root.getChild(i);
                        if (c && c.name === name) { return c; }
                    }
                    return null;
                };
                const names = ["selDelRow0", "selDelRow1", "selDelRow2"];
                for (let i = 0; i < names.length; i++) {
                    if (!out.deleteSlots![i]) {
                        const fallback = findChild(names[i]);
                        if (fallback) { out.deleteSlots![i] = fallback; }
                    }
                }
            } catch (e) {}
            return out;
        };
        const extFinal = ensureDeleteSlots(ext);
        const wiredCount = (extFinal.deleteSlots || []).filter((s) => !!s).length;
        print("UIManager: buildSelectionScreen — delete-slot wiredCount=" + wiredCount + " (0 = neither @input nor auto-discover found the SceneObjects)");
        this.selectionScreen.build(this.selectionRoot, attempts, callbacks, extFinal);
    }

    hideSelectionScreen(): void {
        if (this.selectionScreen) { this.selectionScreen.destroy(); }
        if (this.selectionRoot) { this.selectionRoot.enabled = false; }
    }

    // Exposed so GhostRunner can wire SIK pinch handlers to the screen's parts.
    getSelectionScreen(): RaceSelectionScreen | null { return this.selectionScreen; }

    buildNameRaceScreen(ctx: NameRaceContext, callbacks: NameRaceCallbacks, ext: NameRaceExternalButtons): void {
        if (!this.nameRaceScreen || !this.nameRaceRoot) {
            print("UIManager: buildNameRaceScreen — name-race scene wiring missing; skipping");
            return;
        }
        this.nameRaceScreen.build(this.nameRaceRoot, ctx, callbacks, ext);
    }

    hideNameRaceScreen(): void {
        if (this.nameRaceScreen) { this.nameRaceScreen.destroy(); }
        if (this.nameRaceRoot) { this.nameRaceRoot.enabled = false; }
    }

    getNameRaceScreen(): NameRaceScreen | null { return this.nameRaceScreen; }

    // ═══ TOAST MESSAGE ═══
    showToast(message: string, durationSec: number = 3): void {
        this.hideToast();
        const cam = this.menuRoot.getParent();
        if (!cam) return;
        this.toastObj = global.scene.createSceneObject("Toast");
        this.toastObj.setParent(cam);
        // Per-screen Y so the toast doesn't fight whatever's currently on
        // screen. Menu orbs are around y=-8 → toast at y=-14 sits cleanly
        // below. Recording panel is wrist-anchored (not camera-locked) so
        // y=-12 stays clear. Race HUD gap text is at y=+8 → toast goes
        // ABOVE the HUD at y=+13 during a race so it doesn't overlap the
        // gap readout the user is watching.
        const yByScreen: number = this.toastYForActiveScreen();
        // Multi-line messages need a slightly smaller font + tighter outline
        // so they don't crowd the layout. Single-line keeps full punch.
        const isMultiline = message.indexOf("\n") >= 0;
        const fontSize = isMultiline ? 30 : 36;
        this.toastObj.getTransform().setLocalPosition(new vec3(0, yByScreen, -80));
        const txt = this.toastObj.createComponent("Component.Text") as any;
        txt.text = message;
        txt.size = fontSize;
        txt.textFill.mode = 0;
        txt.textFill.color = new vec4(1, 1, 1, 0.9);
        txt.horizontalAlignment = 1;
        txt.verticalAlignment = 1;
        try { txt.depthTest = false; } catch (e) {}
        try { txt.renderOrder = 20; } catch (e) {}
        try { (txt as any).lineSpacing = 1.2; } catch (e) {}
        suppressTextBackground(txt);
        try { txt.outlineSettings.enabled = true; txt.outlineSettings.fill.color = new vec4(1, 1, 1, 0.5); txt.outlineSettings.size = 0.04; } catch (e) {}

        const start = getTime();
        this.toastEvt = this.scriptComponent.createEvent("UpdateEvent");
        this.toastEvt.bind(() => {
            if (getTime() - start > durationSec) { this.hideToast(); }
        });
    }

    // Pick the toast Y position based on which screen root is currently
    // enabled. Falls back to the Menu position if nothing matches.
    private toastYForActiveScreen(): number {
        try {
            if (this.raceRoot && this.raceRoot.enabled) { return 13; }   // above HUD gap (y=+8)
            if (this.recordingRoot && this.recordingRoot.enabled) { return -12; }
        } catch (e) {}
        return -14; // Menu / Idle / Selection / NameRace default
    }

    hideToast(): void {
        if (this.toastEvt) { this.toastEvt.enabled = false; this.toastEvt = null; }
        if (this.toastObj) { this.toastObj.destroy(); this.toastObj = null; }
    }

    // ═══ SCREEN 1: MENU ═══
    private buildMenuScreen(): void {
        // Menu uses existing RecordButton + RaceButton (already in scene)
        // Title text — positioned above buttons (which are at y=-8 relative to Camera)
        // MenuRoot is at z=-80, so use larger y values
        // EXACT same positions as MiniSandbox MenuPanel (which was at 0,-7,-80)
        // MenuRoot is now also at (0,-7,-80) — so use same local offsets
        const titleObj = global.scene.createSceneObject("UI_Title");
        titleObj.setParent(this.menuRoot);
        titleObj.getTransform().setLocalPosition(new vec3(0, 10, 0)); // same as MiniSandbox TitleText
        const titleTxt = makeText(titleObj, 64, U.white, 0.04);
        titleTxt.text = "RunnAR";
        try {
            titleTxt.outlineSettings.fill.color = U.cyan;
        } catch (e) {}

        // BEST KM stats text removed per user request 2026-05-24. Keep the
        // statsText field null so updateMenuStats() can no-op safely.
        this.statsText = null;

        // Title plate styling (PB plate also removed alongside the stats text).
        if (this.titlePlate) {
            positionPlateBehind(this.titlePlate, titleObj);
            hidePlateLabel(this.titlePlate);
        }
        // Hide the PB plate entirely — it framed the now-removed stats line.
        if (this.pbPlate) {
            try { this.pbPlate.enabled = false; } catch (e) {}
        }

        let plateFrame = 0;
        this.createManagedUpdateEvent(() => {
            plateFrame++;
            if (plateFrame > 120) return;
            if (this.titlePlate) forcePlateColor(this.titlePlate, U.cyan);
        });

        // Record button: white dot icon (concentric circle)
        if (this.recordButton) {
            configureButtonLabel(this.recordButton, "●", U.white, U.white, 36);
        }

        // Race button: ghost silhouette. In-orb text is white (was cyanDim)
        // for consistency with the other white in-orb glyphs.
        if (this.raceButton) {
            configureButtonLabel(this.raceButton, "...", U.white, U.white, 38);
        }

        // Clear button: compact X icon, styled separately in the color forcing pass below.
        if (this.clearButton) {
            configureButtonLabel(this.clearButton, "X", U.orange, U.orange, 34);
        }

        // "RECORD", "RACE", and "CLEAR" labels below the three menu orbs.
        // Expected button local X positions under MenuRoot are -12, 0, and 12.
        if (this.recordButton) {
            const recLbl = global.scene.createSceneObject("UI_RecordLabel");
            recLbl.setParent(this.menuRoot);
            recLbl.getTransform().setLocalPosition(new vec3(-12, -5.5, 0));
            const rlTxt = makeText(recLbl, 32, U.white, 0.03);
            rlTxt.text = "RECORD";
        }
        if (this.raceButton) {
            const raceLbl = global.scene.createSceneObject("UI_RaceLabel");
            raceLbl.setParent(this.menuRoot);
            raceLbl.getTransform().setLocalPosition(new vec3(0, -5.5, 0));
            // White for uniformity with RECORD / CLEAR bottom labels (was cyan).
            const rlTxt = makeText(raceLbl, 32, U.white, 0.03);
            rlTxt.text = "RACE";
        }
        if (this.clearButton) {
            const clearLbl = global.scene.createSceneObject("UI_ClearLabel");
            clearLbl.setParent(this.menuRoot);
            clearLbl.getTransform().setLocalPosition(new vec3(12, -5.5, 0));
            // White for uniformity with RECORD / RACE bottom labels (was orange).
            const clTxt = makeText(clearLbl, 32, U.white, 0.03);
            clTxt.text = "CLEAR ALL RUNS";
        }

        // ═══ FULL COLOR FORCING — exact copy from MenuPrototype.ts ═══
        let menuFrame = 0;
        let recAttempts = 0;
        let raceAttempts = 0;
        let clearAttempts = 0;
        let plateAttempts = 0;
        this.createManagedUpdateEvent(() => {
            menuFrame++;
            if (menuFrame === 3) {
                disableColorChange(this.recordButton);
                disableColorChange(this.raceButton);
                disableColorChange(this.clearButton);
                if (this.titlePlate) disableColorChange(this.titlePlate);
                if (this.pbPlate) disableColorChange(this.pbPlate);
            }
            // Per-state Path-Pioneer recipe applied to all three menu orbs.
            // Each state (default/hovered/triggered) gets identical color/size/type
            // so the orbs never flicker on gaze or pinch. borderType="Color" is
            // critical — the default "Gradient" type renders the preset color,
            // ignoring our override. (Research 2026-05-24.)
            // Per-orb style helper. Border config uses the per-state recipe
            // (default===hovered===triggered, borderType="Color") to prevent
            // hover flicker. Base color uses the original 2-state pattern that
            // historically rendered correctly — touching defaultBaseType broke
            // the Special preset and erased RecordButton's red fill.
            const styleOrb = (btn: SceneObject, baseDef: vec4, baseHover: vec4, borderCol: vec4, borderSize: number) => {
                try {
                    const comps = btn.getComponents("ScriptComponent") as any[];
                    for (const sc of comps) {
                        if (!sc || !sc.visual) { continue; }
                        const v = sc.visual;
                        v.cornerRadius = 3.5;
                        try { v.baseDefaultColor = baseDef; } catch (e) {}
                        try { v.baseHoveredColor = baseHover; } catch (e) {}
                        try { v.defaultHasBorder = true; v.hoveredHasBorder = true; v.triggeredHasBorder = true; } catch (e) {}
                        try { v.defaultBorderType = "Color"; v.hoveredBorderType = "Color"; v.triggeredBorderType = "Color"; } catch (e) {}
                        try { v.isBorderGradient = false; } catch (e) {}
                        try { v.borderDefaultColor = borderCol; v.borderHoveredColor = borderCol; v.borderTriggeredColor = borderCol; } catch (e) {}
                        try { v.defaultBorderSize = borderSize; v.hoveredBorderSize = borderSize; v.triggeredBorderSize = borderSize; } catch (e) {}
                        try { v.needsVisualStateUpdate = true; } catch (e) {}
                        break;
                    }
                } catch (e) {}
            };
            // RECORD: saturated red — the "record indicator" affordance.
            if (recAttempts < 90 && this.recordButton) {
                recAttempts++;
                styleOrb(this.recordButton, new vec4(0.7, 0.15, 0.2, 0.8), new vec4(1, 0.25, 0.32, 1), U.red, 0.12);
            }
            // CLEAR: nearly transparent dark fill, orange border.
            if (clearAttempts < 90 && this.clearButton) {
                clearAttempts++;
                styleOrb(this.clearButton, new vec4(0.08, 0.03, 0.01, 0.18), new vec4(0.9, 0.36, 0.08, 0.7), U.orange, 0.10);
            }
            // RACE: nearly transparent dark fill, cyan border.
            if (raceAttempts < 90 && this.raceButton) {
                raceAttempts++;
                styleOrb(this.raceButton, new vec4(0.02, 0.03, 0.04, 0.1), new vec4(0, 0.6, 0.7, 0.7), U.cyan, 0.10);
            }
            // Plate colors
            if (menuFrame >= 5 && plateAttempts < 120) {
                plateAttempts++;
                if (this.titlePlate) forcePlateColor(this.titlePlate, U.cyan, 2.0);
                if (this.pbPlate) forcePlateColor(this.pbPlate, U.yellow, 1.25);
            }
            // Race button label intentionally left blank while Bitmoji is loading.
            // Blank reads cleaner than animated dots when network is slow or the
            // user has no Bitmoji set up. Once Bitmoji loads, the texture appears
            // via loadBitmoji2D's async callback (UIManager.ts:1162 clears the
            // label to "" alongside applying the texture).

            // Per-frame force-enable of the BitmojiImage SceneObject AND the
            // race button itself. Without this, the async callback's one-shot
            // `enabled = true` at first-load can be lost when the parent
            // SceneObject's enabled cascade resets it. Also re-enables
            // raceButton every frame so that if some other code path disables
            // it (resetting UIKit's .visual), the orb visual returns by the
            // next frame instead of staying invisible until the user taps Clear.
            if (this.raceButton) {
                try { this.raceButton.enabled = true; } catch (e) {}
            }
            if (this.bitmojiLoaded && this.bitmojiImage) {
                try { this.bitmojiImage.enabled = true; } catch (e) {}
            }
            // Disable plate interaction
            if (menuFrame === 30) {
                disablePlateInteraction([this.titlePlate, this.pbPlate]);
            }
            // Record dot pulse
            if (menuFrame > 15 && this.recordButton) {
                try {
                    for (let i = 0; i < this.recordButton.getChildrenCount(); i++) {
                        const child = this.recordButton.getChild(i);
                        const txt = child.getComponent("Component.Text") as any;
                        if (txt && txt.text === "●") {
                            const pulse = Math.sin((menuFrame / 84) * Math.PI * 2) * 0.5 + 0.5;
                            txt.size = 24 + pulse * 11;
                            suppressTextBackground(txt);
                            break;
                        }
                    }
                } catch (e) {}
            }
        });

        print("UIManager: menu built with color forcing");
    }

    updateMenuStats(_hasSavedRuns: boolean, _bestTime: number, _bestDist: number): void {
        // No-op since the "★ BEST · KM" stats text was removed from the menu
        // (user request 2026-05-24). Kept as a no-op stub so GhostRunner's
        // existing calls don't break. Parameters underscored to silence lint.
    }

    // ═══ SCREEN 2: RECORDING HUD ═══
    // RecordingHudRoot is at z=-80 from Camera (same distance as menu)
    // All positions/sizes scaled for 80cm viewing distance
    private buildRecordingHud(): void {
        // ● RECORDING — single combined text (no gap issue)
        const recObj = global.scene.createSceneObject("UI_RecIndicator");
        recObj.setParent(this.recordingRoot);
        recObj.getTransform().setLocalPosition(new vec3(0, 7, -0.01));
        this.recDot = makeText(recObj, 64, U.red, 0.08);
        this.recDot.text = "● RECORDING";
        // Store separate ref for label changes
        this.recLabel = this.recDot;
        this.hudContentObjects.push(recObj);

        // Timer — large
        const timerObj = global.scene.createSceneObject("UI_RecTimer");
        timerObj.setParent(this.recordingRoot);
        timerObj.getTransform().setLocalPosition(new vec3(0, 3, -0.01));
        this.timerText = makeText(timerObj, 64, U.white, 0.05);
        this.timerText.text = "00:00";
        try { this.timerText.renderOrder = 5; } catch (e) {}
        this.hudContentObjects.push(timerObj);

        // ELAPSED TIME label
        const labelObj = global.scene.createSceneObject("UI_RecLabel");
        labelObj.setParent(this.recordingRoot);
        labelObj.getTransform().setLocalPosition(new vec3(0, 0, -0.01));
        const labelTxt = makeText(labelObj, 28, U.dim, 0.02);
        labelTxt.text = "ELAPSED TIME";
        this.hudContentObjects.push(labelObj);

        // DIST + PACE on same row
        const distObj = global.scene.createSceneObject("UI_RecDist");
        distObj.setParent(this.recordingRoot);
        distObj.getTransform().setLocalPosition(new vec3(-5, -3, -0.01));
        this.distText = makeText(distObj, 48, U.white, 0.04);
        this.distText.text = "0.00km";
        this.hudContentObjects.push(distObj);

        const distLbl = global.scene.createSceneObject("UI_RecDistLbl");
        distLbl.setParent(this.recordingRoot);
        distLbl.getTransform().setLocalPosition(new vec3(-5, -5, -0.01));
        const dlTxt = makeText(distLbl, 24, U.dim, 0.02);
        dlTxt.text = "DIST";
        this.hudContentObjects.push(distLbl);

        const paceObj = global.scene.createSceneObject("UI_RecPace");
        paceObj.setParent(this.recordingRoot);
        paceObj.getTransform().setLocalPosition(new vec3(5, -3, -0.01));
        this.paceText = makeText(paceObj, 48, U.white, 0.04);
        this.paceText.text = "--:--";
        this.hudContentObjects.push(paceObj);

        const paceLbl = global.scene.createSceneObject("UI_RecPaceLbl");
        paceLbl.setParent(this.recordingRoot);
        paceLbl.getTransform().setLocalPosition(new vec3(5, -5, -0.01));
        const plTxt = makeText(paceLbl, 24, U.dim, 0.02);
        plTxt.text = "SPEED";
        this.hudContentObjects.push(paceLbl);

        // Stop button. INTENTIONALLY not pushed into hudContentObjects — we want the
        // button reachable during Countdown/Playing even when the stats text is hidden.
        if (this.stopButton) {
            this.stopButton.setParent(this.recordingRoot);
            this.stopButton.enabled = true;
            this.stopButton.getTransform().setLocalPosition(new vec3(0, -9, -0.05));
        }
        print("UIManager: recording HUD built (z=-80)");
    }

    // Show/hide just the stats portion of the recording HUD without touching the
    // Stop button. Used by showScreen to keep Stop reachable during Countdown and
    // Playing while suppressing the recording stats (which would visually conflict
    // with the race HUD on raceRoot).
    private setHudContentVisible(visible: boolean): void {
        for (let i = 0; i < this.hudContentObjects.length; i++) {
            const obj = this.hudContentObjects[i];
            if (obj) { try { obj.enabled = visible; } catch (e) {} }
        }
    }

    updateRecordingHud(elapsed: number, distKm: number, speedStr: string): void {
        if (!this.timerText) return;
        const mins = Math.floor(elapsed / 60);
        const secs = Math.floor(elapsed % 60);
        this.timerText.text = (mins < 10 ? "0" : "") + mins + ":" + (secs < 10 ? "0" : "") + secs;

        if (this.distText) this.distText.text = distKm.toFixed(2) + "km";
        if (this.paceText) this.paceText.text = speedStr;
    }

    showCountdownNumber(text: string, color: vec4): void {
        const root = this.ensureCountdownRoot();
        if (!root) { return; }

        const countdownObj = global.scene.createSceneObject("UI_Countdown_" + text);
        countdownObj.setParent(root);
        countdownObj.getTransform().setLocalPosition(new vec3(0, 0, 0));

        const isGo = text === "GO!";
        const startScale = isGo ? 3.0 : 2.0;
        const settleScale = isGo ? 1.5 : 1.0;
        const maxScale = isGo ? 1.5 : 1.3;
        const bounceDuration = isGo ? 0.35 : 0.3;
        const totalDuration = 1.0;
        const fadeStart = isGo ? 0.5 : 0.82;

        const txt = makeText(countdownObj, 192, color, isGo ? 0.16 : 0.12);
        txt.text = text;
        try { txt.renderOrder = 30; } catch (e) {}
        try { txt.outlineSettings.fill.mode = 0; } catch (e) {}
        try { txt.outlineSettings.size = isGo ? 0.16 : 0.12; } catch (e) {}
        this.applyCountdownTextColor(txt, color, 1);

        countdownObj.getTransform().setLocalScale(new vec3(startScale, startScale, 1));
        root.enabled = true;
        this.countdownObjects.push(countdownObj);

        const startTime = getTime();
        let animEvt: any = null;
        animEvt = this.createManagedUpdateEvent(() => {
            const elapsed = getTime() - startTime;
            if (elapsed >= totalDuration) {
                this.finishCountdownNumber(animEvt, countdownObj);
                return;
            }

            let scale = settleScale;
            if (elapsed < bounceDuration) {
                const bounceT = clamp01(elapsed / bounceDuration);
                scale = lerp(startScale, settleScale, easeOutElastic(bounceT));
            } else if (!isGo) {
                const growT = clamp01((elapsed - bounceDuration) / Math.max(totalDuration - bounceDuration, 0.0001));
                scale = lerp(settleScale, maxScale, growT);
            }

            let alpha = 1;
            if (elapsed > fadeStart) {
                alpha = 1 - clamp01((elapsed - fadeStart) / Math.max(totalDuration - fadeStart, 0.0001));
            }

            countdownObj.getTransform().setLocalScale(new vec3(scale, scale, 1));
            this.applyCountdownTextColor(txt, color, alpha);
        });
        this.countdownAnimEvts.push(animEvt);
    }

    runCountdown(onComplete: () => void): void {
        this.clearCountdownOverlay();

        const root = this.ensureCountdownRoot();
        if (!root) {
            onComplete();
            return;
        }

        root.enabled = true;

        const red = new vec4(1, 0.2, 0.2, 1);
        const orange = new vec4(1, 0.6, 0.1, 1);
        const green = new vec4(0.18, 1, 0.48, 1);
        const white = new vec4(1, 1, 1, 1);

        this.showCountdownNumber("3", red);

        const startTime = getTime();
        let showedTwo = false;
        let showedOne = false;
        let showedGo = false;
        let completed = false;

        let timelineEvt: any = null;
        timelineEvt = this.createManagedUpdateEvent(() => {
            const elapsed = getTime() - startTime;

            if (!showedTwo && elapsed >= 1.0) {
                showedTwo = true;
                this.showCountdownNumber("2", orange);
            }
            if (!showedOne && elapsed >= 2.0) {
                showedOne = true;
                this.showCountdownNumber("1", green);
            }
            if (!showedGo && elapsed >= 3.0) {
                showedGo = true;
                this.showCountdownNumber("GO!", white);
            }
            if (!completed && elapsed >= 3.5) {
                completed = true;
                this.disableManagedEvent(timelineEvt);
                if (this.countdownTimelineEvt === timelineEvt) {
                    this.countdownTimelineEvt = null;
                }
                onComplete();
            }
        });
        this.countdownTimelineEvt = timelineEvt;
    }

    // ═══ SCREEN 3: RACE HUD ═══
    // RaceHudRoot is at z=-80 — all sizes scaled for 80cm viewing
    private buildRaceHud(): void {
        const gapGroup = global.scene.createSceneObject("UI_GapGroup");
        gapGroup.setParent(this.raceRoot);
        gapGroup.getTransform().setLocalPosition(new vec3(0, 8, 0));

        // Status text — "▲ AHEAD" or "▼ BEHIND"
        const statusObj = global.scene.createSceneObject("UI_GapStatus");
        statusObj.setParent(gapGroup);
        statusObj.getTransform().setLocalPosition(new vec3(0, 3, -0.01));
        // Default to neutral "— EVEN" instead of "BEHIND". At race start gap=0 for
        // both runners and the latch hasn't initialized — previously the user saw
        // "BEHIND" for the first second of every race regardless of who was leading.
        this.gapStatusText = makeText(statusObj, 32, U.whiteSoft, 0.03);
        this.gapStatusText.text = "— EVEN";

        // Gap value — large
        const valueObj = global.scene.createSceneObject("UI_GapValue");
        valueObj.setParent(gapGroup);
        valueObj.getTransform().setLocalPosition(new vec3(0, -1, -0.01));
        this.gapValueText = makeText(valueObj, 64, U.orange, 0.06);
        this.gapValueText.text = "0.0m";

        print("UIManager: race HUD built (z=-80)");
    }

    updateRaceHud(gapMeters: number, splitSec: number): void {
        // Hysteresis: only commit a side flip when the user is more than 0.5m past
        // the boundary. Combined with monotonic projection in GhostPlayback, this
        // eliminates the rapid AHEAD↔BEHIND oscillation the user reported as "random".
        const dead = 0.5;
        // True tie window — if |gap| is below this, show neutral "EVEN" instead of
        // picking a side. Prevents the race-start glitch where both runners are at
        // distanceAlongRoute=0 and the HUD historically read "BEHIND" by default.
        const tieDead = 0.05;
        // Initial commit threshold is smaller than the steady-state hysteresis so a
        // tight pacing race doesn't stay uninitialized the whole way.
        const initDead = 0.1;
        if (!this.aheadStateInitialized) {
            if (gapMeters > initDead) { this.lastAheadState = true; this.aheadStateInitialized = true; }
            else if (gapMeters < -initDead) { this.lastAheadState = false; this.aheadStateInitialized = true; }
            // else: leave uninitialized — will render "EVEN" below.
        } else if (this.lastAheadState && gapMeters < -dead) {
            this.lastAheadState = false;
        } else if (!this.lastAheadState && gapMeters > dead) {
            this.lastAheadState = true;
        }
        const isAhead = this.lastAheadState;
        const inTieZone = !this.aheadStateInitialized || Math.abs(gapMeters) < tieDead;
        // Color tracks the latched side normally, neutral white during tie.
        const color = inTieZone ? U.whiteSoft : (isAhead ? U.green : U.orange);
        const absGap = Math.abs(gapMeters);
        const sign = gapMeters >= 0 ? "+" : "-";

        if (this.gapValueText) {
            this.gapValueText.text = sign + absGap.toFixed(1) + "m";
            this.gapValueText.textFill.color = color;
            try { this.gapValueText.outlineSettings.fill.color = color; } catch (e) {}
            suppressTextBackground(this.gapValueText);
        }
        if (this.gapStatusText) {
            this.gapStatusText.text = inTieZone
                ? "— EVEN"
                : (isAhead ? "▲ YOU ARE AHEAD" : "▼ YOU ARE BEHIND");
            this.gapStatusText.textFill.color = color;
            try { this.gapStatusText.outlineSettings.fill.color = color; } catch (e) {}
            suppressTextBackground(this.gapStatusText);
        }
    }

    // Reset the AHEAD/BEHIND latch when starting a new race so the previous race's
    // final state doesn't bleed into the new countdown. Also reset the visible
    // text + color back to "— EVEN" so the user doesn't see a stale "▲ YOU ARE
    // AHEAD" / "▼ YOU ARE BEHIND" for the 1-2 frames before the first
    // updateRaceHud call.
    public resetRaceHudState(): void {
        this.aheadStateInitialized = false;
        this.lastAheadState = false;
        if (this.gapStatusText) {
            try {
                this.gapStatusText.text = "— EVEN";
                this.gapStatusText.textFill.color = U.whiteSoft;
                try { this.gapStatusText.outlineSettings.fill.color = U.whiteSoft; } catch (e) {}
            } catch (e) {}
        }
        if (this.gapValueText) {
            try {
                this.gapValueText.text = "0.0m";
                this.gapValueText.textFill.color = U.whiteSoft;
                try { this.gapValueText.outlineSettings.fill.color = U.whiteSoft; } catch (e) {}
            } catch (e) {}
        }
    }

    // ═══ SCREEN 4: RESULTS ═══
    private buildResultsScreen(isWin: boolean, yourTime: number, ghostTime: number, isNewPB: boolean = false): void {
        // Clean up previous results first
        this.hideResults();
        this.resultsRoot.enabled = true;
        this.resultsStartTime = getTime();
        const winColor = isWin ? U.green : U.orange;

        // PB Banner only when (a) the user won AND (b) GhostStorage confirmed this
        // was a new personal-best. Showing on every win mislabels slower wins.
        if (isWin && isNewPB) {
            const pbObj = global.scene.createSceneObject("UI_ResPB");
            pbObj.setParent(this.resultsRoot);
            this.resultsDynamic.push(pbObj);
            pbObj.getTransform().setLocalPosition(new vec3(0, 12, 0));
            const pbTxt = makeText(pbObj, 32, U.yellow, 0.05);
            pbTxt.text = "★ NEW PERSONAL BEST ★";
            try { pbTxt.outlineSettings.fill.color = U.yellow; pbTxt.outlineSettings.size = 0.04; } catch (e) {}
        }

        // WIN/LOSE Banner — scaled for z=-80
        const bannerGroup = global.scene.createSceneObject("UI_ResBanner");
        bannerGroup.setParent(this.resultsRoot);
        this.resultsDynamic.push(bannerGroup);
        bannerGroup.getTransform().setLocalPosition(new vec3(0, 5, 0));

        const bannerTextObj = global.scene.createSceneObject("UI_ResBannerText");
        bannerTextObj.setParent(bannerGroup);
        bannerTextObj.getTransform().setLocalPosition(new vec3(0, 0, -0.01));
        const bannerTxt = makeText(bannerTextObj, 72, winColor, 0.08);
        bannerTxt.text = isWin ? "YOU WIN!" : "YOU LOST";

        // Format times with tenths so close races (e.g. 12.2s vs 12.7s) show as distinct
        // values. The old MM:SS rounding made every race within a second look like a tie
        // on the results screen.
        const formatTime = (t: number): string => {
            const m = Math.floor(t / 60);
            const s = Math.floor(t % 60);
            const tenths = Math.floor((t - Math.floor(t)) * 10);
            return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s + "." + tenths;
        };

        // YOU card — scaled for z=-80
        const youGroup = global.scene.createSceneObject("UI_ResYou");
        youGroup.setParent(this.resultsRoot);
        this.resultsDynamic.push(youGroup);
        youGroup.getTransform().setLocalPosition(new vec3(-8, -4, 0));
        const youLbl = global.scene.createSceneObject("UI_ResYouLbl");
        youLbl.setParent(youGroup);
        youLbl.getTransform().setLocalPosition(new vec3(0, 3, -0.01));
        const ylTxt = makeText(youLbl, 28, U.white, 0.03);
        ylTxt.text = "YOU";
        const youTime = global.scene.createSceneObject("UI_ResYouTime");
        youTime.setParent(youGroup);
        youTime.getTransform().setLocalPosition(new vec3(0, -0.5, -0.01));
        const ytTxt = makeText(youTime, 48, U.white, 0.05);
        ytTxt.text = formatTime(yourTime);

        // VS
        const vsObj = global.scene.createSceneObject("UI_ResVs");
        vsObj.setParent(this.resultsRoot);
        this.resultsDynamic.push(vsObj);
        vsObj.getTransform().setLocalPosition(new vec3(0, -4, -0.01));
        const vsTxt = makeText(vsObj, 36, U.whiteSoft, 0.03);
        vsTxt.text = "vs";

        // GHOST card — scaled for z=-80
        const ghostGroup = global.scene.createSceneObject("UI_ResGhost");
        ghostGroup.setParent(this.resultsRoot);
        this.resultsDynamic.push(ghostGroup);
        ghostGroup.getTransform().setLocalPosition(new vec3(8, -4, 0));
        const ghostLbl = global.scene.createSceneObject("UI_ResGhostLbl");
        ghostLbl.setParent(ghostGroup);
        ghostLbl.getTransform().setLocalPosition(new vec3(0, 3, -0.01));
        const glTxt = makeText(ghostLbl, 28, U.white, 0.03);
        glTxt.text = "GHOST";
        const ghostTime2 = global.scene.createSceneObject("UI_ResGhostTime");
        ghostTime2.setParent(ghostGroup);
        ghostTime2.getTransform().setLocalPosition(new vec3(0, -0.5, -0.01));
        const gtTxt = makeText(ghostTime2, 48, U.white, 0.04);
        gtTxt.text = formatTime(ghostTime);

        // Buttons — scaled for z=-80
        if (this.raceAgainButton) {
            this.raceAgainButton.getTransform().setLocalPosition(new vec3(-8, -12, -0.05));
        }
        if (this.menuButton) {
            this.menuButton.getTransform().setLocalPosition(new vec3(8, -12, -0.05));
        }

        // Confetti (win only)
        if (isWin) {
            this.buildConfetti();
            this.resultsAnimEvt = this.createManagedUpdateEvent(() => {
                const elapsed = (getTime() - this.resultsStartTime);
                this.updateConfetti(elapsed);

                // Banner scale-in
                const elapsedMs = elapsed * 1000;
                if (elapsedMs < 500) {
                    const t = Math.min(elapsedMs / 320, 1);
                    const spring = 1 + (0.6 - 1) * Math.exp(-t * 6) * Math.cos(t * 10);
                    bannerGroup.getTransform().setLocalScale(new vec3(spring, spring, 1));
                }
            });
        }

        print("UIManager: results built (win=" + isWin + ")");
        this.requestTextBackgroundScrub(180);
    }

    // ═══ CONFETTI ═══
    // Sparks are 2D Text glyphs parented to resultsRoot (z=-80). Stored per-spark base
    // size + speed lets the per-frame updater do a subtle twinkle without shrinking the
    // glyph below readable size. Prior code overrode size to 5-15 every frame, which
    // made the sparks look like dust on Spectacles' additive display — hence the user
    // reporting "confetti not there." Now base size is 40-60 with ±20% twinkle.
    private confettiBaseSizes: number[] = [];
    private buildConfetti(): void {
        // 200 sparks fill the entire results screen — user explicitly asked for "huge"
        // confetti. At z=-80 the visible field is ~60x40cm, so we spread spawn across
        // -32..+32 X and -16..+30 Y for full-screen coverage. Base size 55-95 keeps
        // glyphs clearly readable on Spectacles' additive display from arm's-length.
        for (let i = 0; i < 200; i++) {
            const sparkObj = global.scene.createSceneObject("UI_Spark_" + i);
            sparkObj.setParent(this.resultsRoot);
            const startX = -32 + Math.random() * 64;
            const startY = 10 + Math.random() * 28;
            sparkObj.getTransform().setLocalPosition(new vec3(startX, startY, -0.01));
            const color = CONFETTI_COLORS[i % 8];
            const base = 55 + Math.floor(Math.random() * 40);
            const sparkTxt = makeText(sparkObj, base, color, 0.10);
            sparkTxt.text = "✦";
            this.confettiObjects.push(sparkObj);
            this.confettiBaseSizes.push(base);
            // Mixed fall speeds — slow stragglers linger, fast ones blast through. Keeps
            // the screen continuously full for the entire 4-6s results display.
            this.confettiSpeeds.push(3.0 + Math.random() * 6.0);
        }
    }

    private updateConfetti(elapsed: number): void {
        const dt = getDeltaTime();
        for (let i = 0; i < this.confettiObjects.length; i++) {
            const obj = this.confettiObjects[i];
            const speed = this.confettiSpeeds[i];
            const tr = obj.getTransform();
            const pos = tr.getLocalPosition();
            let newY = pos.y - speed * dt;
            const drift = Math.sin(elapsed * 2 + i * 1.3) * 2.5;
            const newX = pos.x + drift * dt;
            if (newY < -26) {
                newY = 28 + Math.random() * 8;
                tr.setLocalPosition(new vec3(-32 + Math.random() * 64, newY, pos.z));
            } else {
                tr.setLocalPosition(new vec3(newX, newY, pos.z));
            }
            const txt = obj.getComponent("Component.Text") as any;
            if (txt) {
                const color = CONFETTI_COLORS[i % 8];
                let alpha = 1;
                if (newY > 26) alpha = Math.min((32 - newY) / 6, 1);
                else if (newY < -16) alpha = Math.max((newY + 26) / 10, 0);
                txt.textFill.color = new vec4(color.x, color.y, color.z, alpha);
                try { txt.outlineSettings.fill.color = new vec4(color.x, color.y, color.z, alpha * 0.6); } catch (e) {}
                // Twinkle ±20% around the spark's authored base size — keeps glyphs
                // readable while still pulsing.
                const base = this.confettiBaseSizes[i] || 70;
                txt.size = base * (0.85 + Math.sin(elapsed * 3 + i * 0.7) * 0.15);
                suppressTextBackground(txt);
            }
        }
    }

    // ═══ WRIST ANCHOR ═══
    private wristTrackCount = 0;
    private wristPrompt: SceneObject | null = null;
    private wristPromptText: any = null;
    private updateWristAnchor(): void {
        // Bail in states where Stop / recording HUD must not be visible at all.
        // Previously this method disabled recordingRoot every frame in Countdown,
        // which clobbered showScreen("Countdown")'s recordingRoot.enabled = true and
        // made Stop unreachable for the entire 3-second countdown. (Codex round 5
        // bug #R4-B4 — first patch fixed showScreen but not this per-frame override.)
        if (this.currentState !== "Recording" && this.currentState !== "Playing"
            && this.currentState !== "Countdown" && this.currentState !== "Paused") {
            this.destroyWristPrompt();
            return;
        }

        // Show "Look at your wrist for stats" only during Recording (Countdown is
        // owned by the countdown overlay; Playing has the race HUD; Paused shows
        // its own warning string). Hint shows for the first ~3s after start
        // until the user actually raises the wrist.
        if (this.currentState === "Recording") {
            this.wristHudStartFrame++;
            if (!this.wristVisible && this.wristHudStartFrame < 180 && this.wristHudStartFrame > 5) {
                this.showWristPrompt();
            } else {
                this.destroyWristPrompt();
            }
        } else {
            this.destroyWristPrompt();
        }

        if (!this.leftHand) return;

        try {
            const isTracked = this.leftHand.isTracked();
            if (isTracked) {
                const wristPos = this.leftHand.wrist.position;
                const parent = this.recordingRoot.getParent();
                if (parent) {
                    const parentInverse = parent.getTransform().getWorldTransform().inverse();
                    const targetWorld = wristPos.add(new vec3(0, 8, 0));
                    const localPos = parentInverse.multiplyPoint(targetWorld);
                    this.recordingRoot.getTransform().setLocalPosition(localPos);
                    this.wristVisible = true;
                    this.recordingRoot.enabled = true;
                    this.destroyWristPrompt();
                }
                this.wristTrackCount++;
                if (this.wristTrackCount <= 5 || this.wristTrackCount % 300 === 0) {
                    print("UIManager: wrist pos=(" + wristPos.x.toFixed(0) + "," + wristPos.y.toFixed(0) + "," + wristPos.z.toFixed(0) + ")");
                }
            }
            // If wrist not tracked: HUD + Stop stay at last wrist position (or hidden if
            // never tracked). Same behavior across Recording / Countdown / Playing / Paused.
            // Device-test feedback (2026-05-17): putting Stop at defaultRecordingPos when
            // wrist was untracked floated it in front of the user's head and felt wrong.
        } catch (e) {}
    }

    private showWristPrompt(): void {
        if (this.wristPrompt) return;
        // Check parent BEFORE creating the SceneObject — otherwise the bail-out
        // leaves an orphan WristPrompt at the scene root with no destroy path
        // (the field stays non-null because we returned early), and subsequent
        // calls hit the guard above and never re-create the prompt.
        const cam = this.recordingRoot.getParent();
        if (!cam) return;
        this.wristPrompt = global.scene.createSceneObject("WristPrompt");
        this.wristPrompt.setParent(cam);
        // Move closer (z=-60 → 60cm in front) and lower in FOV (y=-8). Previous
        // z=-80 placed the text far enough that small alpha=0.7 glyphs read as
        // invisible on device — user reported they couldn't see it.
        this.wristPrompt.getTransform().setLocalPosition(new vec3(0, -8, -60));
        // Font 60, full alpha, with outline so it stays legible against any
        // background. Previous 42pt @ alpha 0.7 was unreadable on hardware.
        this.wristPromptText = makeText(this.wristPrompt, 60, new vec4(1, 1, 1, 1), 0.05);
        this.wristPromptText.text = "Look at your wrist for stats";
        try {
            (this.wristPromptText as any).renderOrder = 50;
            (this.wristPromptText as any).depthTest = false;
            (this.wristPromptText as any).twoSided = true;
        } catch (e) {}
    }

    private destroyWristPrompt(): void {
        if (this.wristPrompt) {
            this.wristPrompt.destroy();
            this.wristPrompt = null;
            this.wristPromptText = null;
        }
    }

    // ═══ REC DOT PULSE ═══
    private pulseRecDot(frame: number): void {
        if (!this.recDot) return;
        const pulse = Math.sin((frame / 84) * Math.PI * 2) * 0.5 + 0.5;
        this.recDot.size = 60 + pulse * 8;
    }

    // ═══ BITMOJI 2D ═══
    private loadBitmoji2D(): void {
        try {
            const bitmojiMod = require("LensStudio:BitmojiModule") as BitmojiModule;
            const remoteMod = require("LensStudio:RemoteMediaModule") as RemoteMediaModule;
            const opts = Bitmoji2DOptions.create();
            bitmojiMod.requestBitmoji2DResource(opts, (resource: Bitmoji2DResource) => {
                remoteMod.loadResourceAsImageTexture(resource, (texture: Texture) => {
                    this.bitmojiLoaded = true;
                    if (this.bitmojiImage) {
                        try {
                            const img = this.bitmojiImage.getComponent("Component.Image") as Image;
                            if (img) {
                                img.mainPass.baseTex = texture;
                                try { img.setRenderOrder(10); } catch (e) {}
                                this.bitmojiImage.enabled = true;
                                // Clear Ψ fallback text now that Bitmoji is showing
                                if (this.raceButton) {
                                    configureButtonLabel(this.raceButton, "", U.cyan, U.cyan, 1);
                                }
                                print("UIManager: Bitmoji2D applied");
                            }
                        } catch (e) {
                            print("UIManager: Bitmoji apply error: " + e);
                        }
                    }
                }, (error: string) => {
                    print("UIManager: Bitmoji texture error: " + error);
                });
            });
        } catch (e) {
            print("UIManager: Bitmoji module not available: " + e);
        }
    }

    private destroy(): void {
        this.clearCountdownOverlay();
        this.hideResults();
        this.destroyWristPrompt();

        while (this.managedUpdateEvents.length > 0) {
            const evt = this.managedUpdateEvents.pop();
            try { evt.enabled = false; } catch (e) {}
        }

        if (this.countdownRoot) {
            try { this.countdownRoot.destroy(); } catch (e) {}
            this.countdownRoot = null;
        }
    }

    private createManagedUpdateEvent(handler: () => void): any {
        const evt = this.scriptComponent.createEvent("UpdateEvent");
        evt.bind(handler);
        this.managedUpdateEvents.push(evt);
        return evt;
    }

    private disableManagedEvent(evt: any): void {
        if (!evt) { return; }
        try { evt.enabled = false; } catch (e) {}
        const idx = this.managedUpdateEvents.indexOf(evt);
        if (idx >= 0) {
            this.managedUpdateEvents.splice(idx, 1);
        }
    }

    private ensureCountdownRoot(): SceneObject | null {
        if (this.countdownRoot) {
            return this.countdownRoot;
        }

        const hudCamera = this.recordingRoot.getParent() || this.menuRoot.getParent() || this.raceRoot.getParent() || this.resultsRoot.getParent();
        if (!hudCamera) {
            print("UIManager: countdown root missing camera parent");
            return null;
        }

        this.countdownRoot = global.scene.createSceneObject("UI_CountdownRoot");
        this.countdownRoot.setParent(hudCamera);
        this.countdownRoot.getTransform().setLocalPosition(new vec3(0, 0, -80));
        this.countdownRoot.getTransform().setLocalScale(new vec3(1, 1, 1));
        this.countdownRoot.enabled = false;
        return this.countdownRoot;
    }

    private clearCountdownOverlay(): void {
        if (this.countdownTimelineEvt) {
            this.disableManagedEvent(this.countdownTimelineEvt);
            this.countdownTimelineEvt = null;
        }

        while (this.countdownAnimEvts.length > 0) {
            const evt = this.countdownAnimEvts.pop();
            this.disableManagedEvent(evt);
        }

        while (this.countdownObjects.length > 0) {
            const obj = this.countdownObjects.pop();
            if (!obj) { continue; }
            try { obj.destroy(); } catch (e) {}
        }

        if (this.countdownRoot) {
            this.countdownRoot.enabled = false;
        }
    }

    private finishCountdownNumber(evt: any, obj: SceneObject): void {
        this.disableManagedEvent(evt);
        const evtIdx = this.countdownAnimEvts.indexOf(evt);
        if (evtIdx >= 0) {
            this.countdownAnimEvts.splice(evtIdx, 1);
        }

        const objIdx = this.countdownObjects.indexOf(obj);
        if (objIdx >= 0) {
            this.countdownObjects.splice(objIdx, 1);
        }

        try { obj.destroy(); } catch (e) {}

        if (this.countdownRoot && this.countdownObjects.length === 0 && !this.countdownTimelineEvt && this.countdownAnimEvts.length === 0) {
            this.countdownRoot.enabled = false;
        }
    }

    private applyCountdownTextColor(txt: any, color: vec4, alpha: number): void {
        const tint = new vec4(color.x, color.y, color.z, alpha);
        txt.textFill.color = tint;
        try { txt.outlineSettings.fill.color = tint; } catch (e) {}
        suppressTextBackground(txt);
    }

    private requestTextBackgroundScrub(frames: number): void {
        if (frames > this.textBackgroundScrubFrames) {
            this.textBackgroundScrubFrames = frames;
        }
        this.scrubAllTextBackgrounds();
    }

    private scrubAllTextBackgrounds(): void {
        suppressSceneTextBackgrounds(this.menuRoot);
        suppressSceneTextBackgrounds(this.recordingRoot);
        suppressSceneTextBackgrounds(this.raceRoot);
        suppressSceneTextBackgrounds(this.resultsRoot);
        suppressSceneTextBackgrounds(this.recordButton);
        suppressSceneTextBackgrounds(this.raceButton);
        suppressSceneTextBackgrounds(this.clearButton);
        suppressSceneTextBackgrounds(this.stopButton);
        suppressSceneTextBackgrounds(this.raceAgainButton);
        suppressSceneTextBackgrounds(this.menuButton);
        suppressSceneTextBackgrounds(this.titlePlate);
        suppressSceneTextBackgrounds(this.pbPlate);
        suppressSceneTextBackgrounds(this.countdownRoot);
        suppressSceneTextBackgrounds(this.wristPrompt);
    }

    private setRunControlButtonsVisible(showStop: boolean): void {
        if (this.stopButton) { this.stopButton.enabled = showStop; }
    }

}
