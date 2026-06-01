// Race Selection Screen — fifth screen in the RunnAR flow.
// Spec: design/race-select/screen-select.html (CSS variables map 1:1 to U.* tokens).
// Built dynamically under a SceneObject root passed at construction time.
//
// Lifecycle:
//   build(parent, attempts, callbacks)  — create scene graph, attach update events
//   show()                              — root.enabled = true
//   hide()                              — root.enabled = false
//   setSort(mode)                       — re-sort + re-render rows
//   destroy()                           — tear down events + scene objects
import {makeText, suppressTextBackground, forcePlateColor, hidePlateLabel, disableColorChange, disablePlateInteraction} from "./UIHelpers";
import {U} from "./UIColors";
import {RaceAttempt, relativeAge} from "./RaceAttempt";

export type SelectionSortMode = "recent" | "best";

export interface SelectionCallbacks {
    onSelect: (attempt: RaceAttempt) => void;
    onBack: () => void;
    onSortChange?: (mode: SelectionSortMode) => void;
    onDelete?: (attempt: RaceAttempt) => void;
}

// Kept for back-compat with UIManager / GhostRunner call sites that pass the
// pre-built button pool. CURRENTLY UNUSED — the dynamic-creation path below
// renders the visually-approved design but does NOT receive pinch (no
// Interactable on the dynamic SceneObjects). Re-enabling tappability is a
// follow-up: hybrid path overlays invisible UIKit buttons on top of each
// dynamic row for hit detection while keeping this layout intact.
export interface SelectionExternalButtons {
    tabRecent: SceneObject | null;
    tabBest: SceneObject | null;
    backBtn: SceneObject | null;
    rowSlots: (SceneObject | null)[];
    deleteSlots?: (SceneObject | null)[];
}

// All sizing values trace back to design/race-select/screen-select.html.
// Mockup scale: 1 cm world = 10 px CSS. Frame is 60 x 40 cm at z = -80.
// Scene units used here match the rest of UIManager — 1 unit ~= 1 cm at z=-80.
const SCREEN_Z_OFFSET: number = -0.01;             // tiny depth offset so text doesn't z-fight the plate

// Vertical layout. Sized for the bumped font scale below — 3 rows at 6.5 cm
// spacing keeps the larger 34pt name + 26pt dist from overlapping. Back link
// stays at -15 so the row stack doesn't crowd it.
const TITLE_Y: number = 14;
const SUBTITLE_Y: number = 10;
const TABS_Y: number = 7;
const ROWS_TOP_Y: number = 2;                       // row centers: 2, -4.5, -11 with ROW_HEIGHT 6.5
const ROW_HEIGHT_CM: number = 6.5;
const BACK_LINK_Y: number = -15;

// Per-column anchor positions for row children.
// Component.Text.horizontalAlignment is NOT a layout-edge attribute on
// dynamically-created scene objects with no fixed text box — setting it to 0/2
// only affects glyph alignment inside the auto-sized bounds, NOT the world
// position of the text. So every row element must be positioned at its visual
// center. Anchor spacing here is sized for the proven ±13 cm safe zone.
// (Codex consult 2026-05-23 confirmed the alignment puzzle.)
const ROW_CHEVRON_X: number = -11.5;
const ROW_NAME_X: number = -4.75;
const ROW_TIME_X: number = 4.0;
const ROW_STAR_X: number = 7.5;
const ROW_AGE_X: number = 10.0;
// Far-right delete-X column. Sits past the age stamp; hit-target overlay
// covers a ~2.5 cm region centered here so a pinch lands on delete, not
// the row-select beneath it (which extends to roughly ±10 cm).
const ROW_DELETE_X: number = 13.25;
// Names truncate at 18 chars (was 26 — that was sized for the 60 cm desktop
// mockup, not our 26 cm safe field).
const NAME_MAX_CHARS: number = 18;

// Font sizes. All bumped ~25% from the initial pass — user feedback was
// "everything looks small" at the prior values. Footer stays subordinate to
// row content. FONT_TROPHY drives the new 🏆 win indicator (replaces the
// old ▲/▼ chevron that wasn't self-explanatory).
const FONT_TITLE: number = 64;
const FONT_SUBTITLE: number = 30;
const FONT_PILL_LABEL: number = 34;
const FONT_ROW_NAME: number = 34;
const FONT_ROW_DIST: number = 26;
const FONT_ROW_TIME: number = 42;
const FONT_ROW_AGE: number = 26;
const FONT_TROPHY: number = 38;                     // win indicator (loss rows render no symbol)
const FONT_STAR: number = 32;
const FONT_BACK_LINK: number = 28;
const FONT_DELETE_X: number = 36;                   // small ✕ at the far right edge of each row

const OUTLINE_TITLE: number = 0.05;
const OUTLINE_SUBTITLE: number = 0.03;
const OUTLINE_ROW_TEXT: number = 0.04;
const OUTLINE_ROW_NAME_PB: number = 0.08;           // boosted for BEST TIME #1
const OUTLINE_ROW_DIST: number = 0.02;
const OUTLINE_CHEVRON: number = 0.04;
const OUTLINE_STAR: number = 0.03;

export class RaceSelectionScreen {
    private parent: SceneObject | null = null;
    private root: SceneObject | null = null;
    private scriptComp: ScriptComponent;
    private attempts: RaceAttempt[] = [];
    private callbacks: SelectionCallbacks | null = null;
    private sortMode: SelectionSortMode = "recent";
    private rowObjects: SceneObject[] = [];
    private titlePlate: SceneObject | null = null;
    private tabRecent: SceneObject | null = null;
    private tabBest: SceneObject | null = null;
    private managedEvents: any[] = [];

    constructor(scriptComp: ScriptComponent) {
        this.scriptComp = scriptComp;
    }

    // ext (optional) carries invisible UIKit hit-target buttons layered under
    // the dynamic-text rows/tabs/back-link. The dynamic SceneObjects below
    // produce the visually-approved layout; ext provides pinch detection.
    // When ext is omitted, the screen renders but has no pinch.
    private extButtons: SelectionExternalButtons = { tabRecent: null, tabBest: null, backBtn: null, rowSlots: [] };

    build(parent: SceneObject, attempts: RaceAttempt[], callbacks: SelectionCallbacks, ext?: SelectionExternalButtons): void {
        this.destroy();
        this.parent = parent;
        this.attempts = attempts.slice();
        this.callbacks = callbacks;
        this.sortMode = "recent";
        if (ext) {
            this.extButtons = {
                tabRecent: ext.tabRecent || null,
                tabBest: ext.tabBest || null,
                backBtn: ext.backBtn || null,
                rowSlots: (ext.rowSlots || []).slice(0, 3),
                // deleteSlots MUST be carried through — every consumer of the
                // delete-X feature reads from this.extButtons.deleteSlots
                // (setupHitTargets, setSort re-tag, getDeleteRowObjects).
                // Omitting it here silently disables every pinch / hover
                // handler downstream because the slot list is left undefined
                // and the iterators skip it.
                deleteSlots: (ext.deleteSlots || []).slice(0, 3),
            };
        }

        this.root = global.scene.createSceneObject("RaceSelectionRoot");
        this.root.setParent(parent);
        this.root.getTransform().setLocalPosition(new vec3(0, 0, 0));

        this.buildTitle();
        this.buildTabs();
        this.buildRows();
        this.buildBackLink();
        // Configure the invisible hit-targets: zero out fill+border alpha so
        // nothing renders, position to match the dynamic rows/tabs/back-link,
        // enable them so they catch pinch.
        this.setupHitTargets();
        // UIKit re-initializes a button's RectangleVisual a few frames after
        // it's enabled, which clobbers our zero-alpha colors and the buttons
        // render as visible grey rectangles. Same fix NameRaceScreen uses for
        // its persistent pills: re-apply the invisible styling for 90 frames
        // so we win every UIKit re-init pass.
        this.startInvisibilityRestyle();
        print("RaceSelectionScreen: built with " + attempts.length + " attempts (hitTargets=" + this.hitTargetCount() + ")");
    }

    private startInvisibilityRestyle(): void {
        let frame = 0;
        const evt = this.scriptComp.createEvent("UpdateEvent");
        this.managedEvents.push(evt);
        evt.bind(() => {
            if (!this.root) { try { evt.enabled = false; } catch (e) {} return; }
            this.invisibleStyleAll();
            if (frame >= 90) { try { evt.enabled = false; } catch (e) {} return; }
            frame++;
        });
    }

    // Re-runs the recursive renderable-disable each frame for 90 frames.
    // UIKit's RoundedRectangleVisual.setState() re-enables its child mesh on
    // hover/triggered transitions, so a one-shot disable in setupHitTargets
    // can flip back on once the user hovers. Repeating defeats that.
    private invisibleStyleAll(): void {
        const all = [
            this.extButtons.tabRecent, this.extButtons.tabBest, this.extButtons.backBtn,
            ...this.extButtons.rowSlots,
        ];
        for (const b of all) {
            if (!b) { continue; }
            this.disableRenderablesRecursive(b);
        }
    }

    private hitTargetCount(): number {
        let n = 0;
        if (this.extButtons.tabRecent) n++;
        if (this.extButtons.tabBest) n++;
        if (this.extButtons.backBtn) n++;
        n += this.extButtons.rowSlots.filter((r) => !!r).length;
        return n;
    }

    // Apply transparent styling + correct position to each hit-target. Tag the
    // row hit-targets with __attempt so wireSelectionInteractables (already in
    // GhostRunner) can wire pinch → onSelect(attempt). Tag the tab hit-targets
    // with __sortMode (used by setSort wiring).
    private setupHitTargets(): void {
        if (this.extButtons.tabRecent) {
            this.makeInvisibleAndPosition(this.extButtons.tabRecent, -8, TABS_Y);
            (this.extButtons.tabRecent as any).__sortMode = "recent";
        }
        if (this.extButtons.tabBest) {
            this.makeInvisibleAndPosition(this.extButtons.tabBest, 8, TABS_Y);
            (this.extButtons.tabBest as any).__sortMode = "best";
        }
        if (this.extButtons.backBtn) {
            this.makeInvisibleAndPosition(this.extButtons.backBtn, 0, BACK_LINK_Y);
            (this.extButtons.backBtn as any).__back = true;
        }
        const sorted = this.sortedAttempts();
        for (let i = 0; i < this.extButtons.rowSlots.length; i++) {
            const slot = this.extButtons.rowSlots[i];
            if (!slot) { continue; }
            if (i >= sorted.length) {
                try { slot.enabled = false; } catch (e) {}
                continue;
            }
            const rowY = ROWS_TOP_Y - (i * ROW_HEIGHT_CM);
            this.makeInvisibleAndPosition(slot, 0, rowY);
            (slot as any).__attempt = sorted[i];
        }
        // Position the parallel delete-X hit-targets. Each one is anchored at
        // ROW_DELETE_X over its corresponding row. The BASE PATH row is
        // synthetic and cannot be deleted, so its delete slot stays disabled
        // (the synthetic row is always sorted[0]).
        const deleteSlots = this.extButtons.deleteSlots || [];
        for (let i = 0; i < deleteSlots.length; i++) {
            const dslot = deleteSlots[i];
            if (!dslot) { continue; }
            const att = sorted[i];
            const isBase = !!(att && (att as any).__isBase);
            if (i >= sorted.length || isBase) {
                try { dslot.enabled = false; } catch (e) {}
                continue;
            }
            const rowY = ROWS_TOP_Y - (i * ROW_HEIGHT_CM);
            this.makeInvisibleAndPosition(dslot, ROW_DELETE_X, rowY);
            (dslot as any).__deleteAttempt = att;
        }
    }

    // Make a UIKit RectangleButton fully invisible by disabling its renderable
    // components (RenderMeshVisual, Text, Image) recursively. The button's
    // ScriptComponent — which owns the Interactable + onTriggerDown hit-test —
    // stays enabled, so pinch still fires. This is the SIK-source-confirmed
    // pattern: Interactable.ts only reads ColliderComponent for hit-testing
    // (~line 282), never RenderMeshVisual. Verified across UIKit Frame.ts and
    // SIK ContainerFrame.ts production code (research 2026-05-24).
    //
    // Why this beats the previous zero-alpha approach: UIKit re-applies its
    // _style preset's colors on every state change, clobbering any alpha
    // override. Disabling RenderMeshVisual.enabled stops the draw call at a
    // lower layer that the style system can't undo.
    private makeInvisibleAndPosition(btn: SceneObject, xCm: number, yCm: number): void {
        try { btn.getTransform().setLocalPosition(new vec3(xCm, yCm, SCREEN_Z_OFFSET + 0.001)); } catch (e) {}
        try { btn.enabled = true; } catch (e) {}
        this.disableRenderablesRecursive(btn);
    }

    private disableRenderablesRecursive(obj: SceneObject): void {
        // Disable every rendering component on this SceneObject. Script
        // components (which include UIKit's RectangleButton + SIK's
        // Interactable) are left enabled so pinch still fires.
        const types = ["Component.RenderMeshVisual", "Component.Text", "Component.Image", "Component.Sprite", "Component.MaterialMeshVisual"];
        for (const t of types) {
            try {
                const c = (obj as any).getComponent(t) as any;
                if (c) { c.enabled = false; }
            } catch (e) {}
        }
        try {
            for (let i = 0; i < obj.getChildrenCount(); i++) {
                this.disableRenderablesRecursive(obj.getChild(i));
            }
        } catch (e) {}
    }

    show(): void { if (this.root) { this.root.enabled = true; } }
    hide(): void { if (this.root) { this.root.enabled = false; } }

    setSort(mode: SelectionSortMode): void {
        if (mode === this.sortMode) { return; }
        this.sortMode = mode;
        this.refreshTabVisuals();
        this.rebuildRows();
        // Re-tag the hit-target row buttons with the freshly-sorted attempts so
        // a pinch fires onSelect with the correct (newly visible) attempt.
        const sorted = this.sortedAttempts();
        for (let i = 0; i < this.extButtons.rowSlots.length; i++) {
            const slot = this.extButtons.rowSlots[i];
            if (!slot) { continue; }
            if (i < sorted.length) { (slot as any).__attempt = sorted[i]; try { slot.enabled = true; } catch (e) {} }
            else { try { slot.enabled = false; } catch (e) {} }
        }
        // Mirror for delete hit-targets, with BASE PATH gating.
        const deleteSlots = this.extButtons.deleteSlots || [];
        for (let i = 0; i < deleteSlots.length; i++) {
            const dslot = deleteSlots[i];
            if (!dslot) { continue; }
            const att = sorted[i];
            const isBase = !!(att && (att as any).__isBase);
            if (i < sorted.length && !isBase) { (dslot as any).__deleteAttempt = att; try { dslot.enabled = true; } catch (e) {} }
            else { try { dslot.enabled = false; } catch (e) {} }
        }
        if (this.callbacks?.onSortChange) { this.callbacks.onSortChange(mode); }
    }

    destroy(): void {
        while (this.managedEvents.length > 0) {
            const evt = this.managedEvents.pop();
            try { evt.enabled = false; } catch (e) {}
        }
        for (const r of this.rowObjects) { try { r.destroy(); } catch (e) {} }
        this.rowObjects = [];
        if (this.root) {
            try { this.root.destroy(); } catch (e) {}
            this.root = null;
        }
        this.titlePlate = null;
        this.tabRecent = null;
        this.tabBest = null;
        // Hide hit-targets (scene-owned, don't destroy).
        const allExt = [
            this.extButtons.tabRecent, this.extButtons.tabBest, this.extButtons.backBtn,
            ...this.extButtons.rowSlots,
        ];
        for (const o of allExt) {
            if (o) { try { o.enabled = false; } catch (e) {} }
        }
    }

    // -- private builders ---------------------------------------------------

    private buildTitle(): void {
        if (!this.root) { return; }
        // Title plate (UIKit RectangleButton repurposed as a readability plate).
        // Plate behavior reuses the existing pattern from UIManager.buildMenuScreen,
        // forced cyan for "race-flow entry point" coloring.
        const plateObj = global.scene.createSceneObject("Selection_TitlePlate");
        plateObj.setParent(this.root);
        plateObj.getTransform().setLocalPosition(new vec3(0, TITLE_Y, SCREEN_Z_OFFSET + 0.1));
        // Plate text
        const titleObj = global.scene.createSceneObject("Selection_Title");
        titleObj.setParent(this.root);
        titleObj.getTransform().setLocalPosition(new vec3(0, TITLE_Y, SCREEN_Z_OFFSET));
        const titleTxt = makeText(titleObj, FONT_TITLE, U.white, OUTLINE_TITLE);
        titleTxt.text = "SELECT A RACE";
        try { titleTxt.outlineSettings.fill.color = U.cyan; } catch (e) {}
        suppressTextBackground(titleTxt);

        // Subtitle (count of attempts)
        const subObj = global.scene.createSceneObject("Selection_Subtitle");
        subObj.setParent(this.root);
        subObj.getTransform().setLocalPosition(new vec3(0, SUBTITLE_Y, SCREEN_Z_OFFSET));
        const subTxt = makeText(subObj, FONT_SUBTITLE, U.whiteSoft, OUTLINE_SUBTITLE);
        subTxt.text = this.attempts.length + " SAVED ON THIS ROUTE";
        suppressTextBackground(subTxt);
        // Plate is decorative — schedule color forcing for ~120 frames (same window
        // UIManager uses for its menu/title plate). NOTE: this plate is plain text,
        // not a UIKit-button-as-plate, because we don't have a UIKit prefab pre-wired
        // for this screen and creating one dynamically risks the "mainPass is null"
        // class of bugs (see CLAUDE.md). The cyan outline-glow on the title supplies
        // the boundary visually; the literal panel rectangle is omitted.
        this.titlePlate = plateObj;
    }

    private buildTabs(): void {
        if (!this.root) { return; }
        this.tabRecent = this.buildPill("Selection_TabRecent", -8, "RECENT", "recent");
        this.tabBest = this.buildPill("Selection_TabBest", 8, "BEST TIME", "best");
        this.refreshTabVisuals();
    }

    // Pills are built from a wrapper SceneObject + Text. We do NOT use a UIKit
    // button because (a) creating UIKit buttons dynamically requires the prefab
    // pipeline and (b) the pill aesthetic in the mockup is mostly text-with-border,
    // not a proper button surface. A child collider handles the tap.
    private buildPill(name: string, xCm: number, label: string, mode: SelectionSortMode): SceneObject {
        const pill = global.scene.createSceneObject(name);
        if (this.root) { pill.setParent(this.root); }
        pill.getTransform().setLocalPosition(new vec3(xCm, TABS_Y, SCREEN_Z_OFFSET));

        const txtObj = global.scene.createSceneObject(name + "_Text");
        txtObj.setParent(pill);
        txtObj.getTransform().setLocalPosition(new vec3(0, 0, 0));
        const txt = makeText(txtObj, FONT_PILL_LABEL, U.whiteSoft, OUTLINE_SUBTITLE);
        // Bare label is stored as a tag so paintPill can re-render with the
        // active "▼" caret without losing the base text.
        (txtObj as any).__baseLabel = label;
        txt.text = label;
        suppressTextBackground(txt);

        // Tag the pill SceneObject with its sort mode so the caller (GhostRunner)
        // can wire a SIK pinch handler that knows which sort to apply.
        (pill as any).__sortMode = mode;
        return pill;
    }

    private refreshTabVisuals(): void {
        this.paintPill(this.tabRecent, this.sortMode === "recent");
        this.paintPill(this.tabBest, this.sortMode === "best");
    }

    // Pills get an active/inactive treatment without using text.backgroundSettings
    // (suppressTextBackground exists project-wide because backgrounds were causing
    // outline bleed on additive display — re-enabling here would regress that fix).
    // Active = bright cyan text + cyan glow at 0.10 + " ▼" caret to suggest a
    // dropdown affordance. Inactive = soft white text + thin cyan-dim glow.
    private paintPill(pill: SceneObject | null, active: boolean): void {
        if (!pill) { return; }
        try {
            for (let i = 0; i < pill.getChildrenCount(); i++) {
                const child = pill.getChild(i);
                const txt = child.getComponent("Component.Text") as any;
                if (!txt) { continue; }
                const baseLabel = (child as any).__baseLabel as string;
                if (active) {
                    txt.text = baseLabel + " ▼";
                    txt.textFill.color = U.cyan;
                    try { txt.outlineSettings.fill.color = U.cyan; txt.outlineSettings.size = 0.10; } catch (e) {}
                } else {
                    txt.text = baseLabel;
                    txt.textFill.color = U.whiteSoft;
                    try { txt.outlineSettings.fill.color = U.cyanDim; txt.outlineSettings.size = 0.04; } catch (e) {}
                }
                suppressTextBackground(txt);
            }
        } catch (e) {}
    }

    private buildRows(): void {
        this.rebuildRows();
    }

    private rebuildRows(): void {
        if (!this.root) { return; }
        for (const r of this.rowObjects) { try { r.destroy(); } catch (e) {} }
        this.rowObjects = [];

        const sorted = this.sortedAttempts();
        const now = Date.now();
        for (let i = 0; i < sorted.length; i++) {
            const att = sorted[i];
            const isBestTimeWinner = (this.sortMode === "best" && i === 0);
            const rowObj = this.buildRow(att, i, isBestTimeWinner, now);
            this.rowObjects.push(rowObj);
        }
    }

    private sortedAttempts(): RaceAttempt[] {
        const list = this.attempts.slice();
        if (this.sortMode === "recent") {
            list.sort((a, b) => b.timestamp - a.timestamp);
        } else {
            list.sort((a, b) => a.raceTime - b.raceTime);
        }
        // Prepend a synthetic "BASE PATH" row representing the original
        // recording. Tagged via id="__base__" (also dispatchPostScan checks
        // (att as any).__isBase). Always at position 0 — base is the default
        // ghost everyone has access to before they've raced.
        const baseRow: RaceAttempt = {
            id: "__base__",
            runId: list.length > 0 ? list[0].runId : "",
            timestamp: 0,
            raceTime: 0,
            playerWon: false,
            isPB: false,
            distanceCm: list.length > 0 ? list[0].distanceCm : 0,
            name: "BASE PATH",
        };
        (baseRow as any).__isBase = true;
        return [baseRow, ...list];
    }

    private buildRow(att: RaceAttempt, rowIdx: number, isPbGlow: boolean, now: number): SceneObject {
        const rowY = ROWS_TOP_Y - (rowIdx * ROW_HEIGHT_CM);
        const row = global.scene.createSceneObject("Selection_Row_" + att.id);
        if (this.root) { row.setParent(this.root); }
        row.getTransform().setLocalPosition(new vec3(0, rowY, SCREEN_Z_OFFSET));

        // BASE PATH row — no race result data. Render as a simple "BASE PATH"
        // label + distance, no trophy / time / star / age. Cyan outline to
        // distinguish from real attempt rows. Tag with __attempt for the
        // wire callback; onSelect inspects (att as any).__isBase to route.
        if ((att as any).__isBase) {
            const baseObj = global.scene.createSceneObject("Selection_Row_BasePath");
            baseObj.setParent(row);
            baseObj.getTransform().setLocalPosition(new vec3(0, 0.5, 0));
            const baseTxt = makeText(baseObj, FONT_ROW_NAME, U.cyan, 0.06);
            baseTxt.text = "▶  BASE PATH";
            try { baseTxt.outlineSettings.fill.color = U.cyan; } catch (e) {}
            suppressTextBackground(baseTxt);

            const distObj2 = global.scene.createSceneObject("Selection_Row_BasePath_Dist");
            distObj2.setParent(row);
            distObj2.getTransform().setLocalPosition(new vec3(0, -1.2, 0));
            const distTxt2 = makeText(distObj2, FONT_ROW_DIST, U.whiteSoft, 0.03);
            const km2 = (att.distanceCm / 100000).toFixed(2);
            distTxt2.text = "ORIGINAL · " + km2 + " KM";
            suppressTextBackground(distTxt2);

            (row as any).__attempt = att;
            return row;
        }

        // Trophy 🏆 on win rows only — replaces the prior ▲/▼ chevron whose
        // meaning was opaque to first-time users. Loss rows leave the column
        // empty (which intentionally calls extra attention to wins). The
        // outline glow is dimmed slightly because the trophy glyph already
        // carries strong visual weight.
        if (att.playerWon) {
            const trophyObj = global.scene.createSceneObject("Selection_Row_Trophy_" + att.id);
            trophyObj.setParent(row);
            trophyObj.getTransform().setLocalPosition(new vec3(ROW_CHEVRON_X, 0, 0));
            const trophyTxt = makeText(trophyObj, FONT_TROPHY, U.yellow, 0.03);
            trophyTxt.text = "🏆";
            suppressTextBackground(trophyTxt);
        }

        // Name + distance stack centered at ROW_NAME_X. Both text components are
        // center-aligned (LS's default; horizontalAlignment overrides have no
        // effect on dynamically-created Text without fixed bounds — see anchor
        // constants block at top of file).
        const nameObj = global.scene.createSceneObject("Selection_Row_Name_" + att.id);
        nameObj.setParent(row);
        nameObj.getTransform().setLocalPosition(new vec3(ROW_NAME_X, 0.8, 0));
        const nameTxt = makeText(nameObj, FONT_ROW_NAME, U.white, isPbGlow ? OUTLINE_ROW_NAME_PB : OUTLINE_ROW_TEXT);
        nameTxt.text = att.name.length > NAME_MAX_CHARS ? att.name.substring(0, NAME_MAX_CHARS - 2) + "…" : att.name;
        if (isPbGlow) { try { nameTxt.outlineSettings.fill.color = U.cyan; } catch (e) {} }
        suppressTextBackground(nameTxt);

        const distObj = global.scene.createSceneObject("Selection_Row_Dist_" + att.id);
        distObj.setParent(row);
        distObj.getTransform().setLocalPosition(new vec3(ROW_NAME_X, -0.8, 0));
        const distTxt = makeText(distObj, FONT_ROW_DIST, U.whiteSoft, 0.03);
        const km = (att.distanceCm / 100000).toFixed(2);
        distTxt.text = km + " KM";
        if (isPbGlow) { try { distTxt.textFill.color = new vec4(0, 0.91, 1, 0.7); } catch (e) {} }
        suppressTextBackground(distTxt);

        // Time at the right-side anchor, centered. Star (if PB) sits 3.75 cm to
        // its right, before the age column at the far right.
        const timeObj = global.scene.createSceneObject("Selection_Row_Time_" + att.id);
        timeObj.setParent(row);
        timeObj.getTransform().setLocalPosition(new vec3(ROW_TIME_X, 0, 0));
        const timeTxt = makeText(timeObj, FONT_ROW_TIME, U.white, isPbGlow ? OUTLINE_ROW_NAME_PB : OUTLINE_ROW_TEXT);
        timeTxt.text = RaceSelectionScreen.formatTime(att.raceTime);
        if (isPbGlow) { try { timeTxt.outlineSettings.fill.color = U.cyan; } catch (e) {} }
        suppressTextBackground(timeTxt);

        if (att.isPB) {
            const starObj = global.scene.createSceneObject("Selection_Row_Star_" + att.id);
            starObj.setParent(row);
            starObj.getTransform().setLocalPosition(new vec3(ROW_STAR_X, 0, 0));
            const starTxt = makeText(starObj, FONT_STAR, U.yellow, OUTLINE_STAR);
            starTxt.text = "★";
            suppressTextBackground(starTxt);
        }

        const ageObj = global.scene.createSceneObject("Selection_Row_Age_" + att.id);
        ageObj.setParent(row);
        ageObj.getTransform().setLocalPosition(new vec3(ROW_AGE_X, 0, 0));
        const ageTxt = makeText(ageObj, FONT_ROW_AGE, U.whiteSoft, 0.03);
        ageTxt.text = relativeAge(att.timestamp, now);
        if (isPbGlow) { try { ageTxt.textFill.color = new vec4(0, 0.91, 1, 0.55); } catch (e) {} }
        suppressTextBackground(ageTxt);

        // Delete-X glyph at the far right of the row. The tappable region is
        // a separate invisible UIKit hit-target (deleteSlots[i] in
        // setupHitTargets) overlaid on top — this text is purely visual.
        // Renders in muted red so it reads as a destructive affordance without
        // hijacking attention from the row name/time.
        const delObj = global.scene.createSceneObject("Selection_Row_Delete_" + att.id);
        delObj.setParent(row);
        delObj.getTransform().setLocalPosition(new vec3(ROW_DELETE_X, 0, 0));
        const delTxt = makeText(delObj, FONT_DELETE_X, new vec4(0.95, 0.35, 0.35, 0.85), 0.03);
        delTxt.text = "✕";
        suppressTextBackground(delTxt);

        // Tap target: tag the row object with the attempt for the caller to wire.
        // Same pattern as the pills (see buildPill) — caller attaches SIK
        // InteractableComponent and hooks onTriggerEnd → callbacks.onSelect(attempt).
        (row as any).__attempt = att;
        return row;
    }

    private buildBackLink(): void {
        if (!this.root) { return; }
        const obj = global.scene.createSceneObject("Selection_BackLink");
        obj.setParent(this.root);
        obj.getTransform().setLocalPosition(new vec3(0, BACK_LINK_Y, SCREEN_Z_OFFSET));
        const txt = makeText(obj, FONT_BACK_LINK, U.whiteSoft, OUTLINE_ROW_DIST);
        txt.text = "← BACK TO MENU"; // ←
        suppressTextBackground(txt);
        (obj as any).__back = true; // tag for the caller
    }

    // Public so GhostRunner.wireSelectionInteractables can attach pinch handlers
    // via wireButton. Returns the HIT-TARGET buttons (which carry the UIKit
    // Interactable for pinch), NOT the dynamic Text SceneObjects. The
    // hit-targets are tagged with __attempt / __sortMode / __back per role.
    getRowObjects(): SceneObject[] {
        return this.extButtons.rowSlots.filter((r): r is SceneObject => !!r);
    }
    getDeleteRowObjects(): SceneObject[] {
        return (this.extButtons.deleteSlots || []).filter((r): r is SceneObject => !!r);
    }
    // Look up the visual ✕ glyph SceneObject paired with a given attempt.
    // The visual lives as a child of the dynamic row at
    // `Selection_Row_Delete_<attempt.id>`. GhostRunner pulls this so it can
    // scale the glyph on hover-enter / hover-exit of the matching invisible
    // hit-target (`selDelRow0/1/2`). Returns null if the row hasn't been
    // built yet — caller no-ops in that case.
    getDeleteVisualForAttempt(att: RaceAttempt): SceneObject | null {
        const targetName = "Selection_Row_Delete_" + att.id;
        for (const row of this.rowObjects) {
            try {
                for (let i = 0; i < row.getChildrenCount(); i++) {
                    const ch = row.getChild(i);
                    if (ch && ch.name === targetName) { return ch; }
                }
            } catch (e) {}
        }
        return null;
    }
    getTabObjects(): { recent: SceneObject | null; best: SceneObject | null } {
        return { recent: this.extButtons.tabRecent, best: this.extButtons.tabBest };
    }
    getBackLinkObject(): SceneObject | null { return this.extButtons.backBtn; }

    private static formatTime(seconds: number): string {
        if (!isFinite(seconds) || seconds < 0) { return "--:--.-"; }
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        const tenths = Math.floor((seconds - Math.floor(seconds)) * 10);
        return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s + "." + tenths;
    }
}
