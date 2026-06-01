// RunnAR Scan Ring UI - Neon Capture Ring
// Pure head-locked scan visualization with no world mesh usage.

import {suppressTextBackground} from "./UIHelpers"

const SCAN_RING_SECTOR_COUNT = 36;
const SCAN_RING_POP_FRAMES = 5;
const SCAN_RING_MIN_SCAN_SECONDS = 3;
const SCAN_RING_MAX_SCAN_SECONDS = 15;
const SCAN_RING_COMPLETION_DELAY_SECONDS = 0.5;
const SCAN_RING_RX = 20;
const SCAN_RING_RY = 7;
const SCAN_RING_CENTER_Y = -2;
const SCAN_RING_Z = -80;
const SCAN_RING_SLAT_CHAR = "▮";

export class ScanRingUI {
    private cameraObject: SceneObject;
    private userHeight: number;
    private scriptComp: ScriptComponent;

    private overlayRoot: SceneObject | null = null;
    private titleText: any = null;
    private coverageText: any = null;
    private detailText: any = null;

    private slatObjects: SceneObject[] = [];
    private slatTexts: any[] = [];
    private slatPopFrames: number[] = new Array(SCAN_RING_SECTOR_COUNT).fill(0);

    private sectors: boolean[] = new Array(SCAN_RING_SECTOR_COUNT).fill(false);
    private coverage: number = 0;

    private startTime: number = 0;
    private completionStartTime: number = 0;
    private pulseTime: number = 0;
    private currentDegrees: number = 0;
    private currentSectorIndex: number = 0;

    private isActive: boolean = false;
    private isComplete: boolean = false;
    private onComplete: (() => void) | null = null;
    private updateEvt: any = null;
    private destroyDelayEvt: any = null;

    private readonly white = new vec4(1, 1, 1, 1);
    private readonly dimWhite = new vec4(1, 1, 1, 0.45);
    private readonly slatIdle = new vec4(1, 1, 1, 0.15);
    private readonly cyan = new vec4(0, 0.91, 1, 1);
    private readonly lime = new vec4(0.62, 1, 0.18, 1);
    private readonly green = new vec4(0.18, 1, 0.48, 1);

    constructor(scriptComp: ScriptComponent, cameraObject: SceneObject, userHeight: number = 170, worldMeshObj?: SceneObject) {
        this.scriptComp = scriptComp;
        this.cameraObject = cameraObject;
        this.userHeight = userHeight;

        // Backward-compatible constructor shape; world mesh is intentionally ignored.
        void worldMeshObj;
    }

    startScan(onComplete: () => void): void {
        if (this.overlayRoot || this.updateEvt || this.destroyDelayEvt) {
            this.destroy();
        }

        this.onComplete = onComplete;
        this.isActive = true;
        this.isComplete = false;
        this.startTime = getTime();
        this.completionStartTime = 0;
        this.pulseTime = 0;
        this.currentDegrees = 0;
        this.currentSectorIndex = 0;
        this.sectors.fill(false);
        this.slatPopFrames.fill(0);
        this.coverage = 0;

        this.createOverlay();
        this.refreshScanningVisuals(0);

        this.updateEvt = this.scriptComp.createEvent("UpdateEvent");
        this.updateEvt.bind(() => {
            if (!this.isActive) {
                return;
            }
            this.update();
        });

        print("ScanRingUI: scan started - neon capture ring active");
    }

    // Hide / show the entire dynamic overlay. Used when the new Scan Room Dots hint
    // prefab is providing the visual feedback — we still want ScanRingUI's coverage
    // tracking + 3s minimum timing logic to run, but its slats/text shouldn't render.
    setVisualsEnabled(visible: boolean): void {
        if (this.overlayRoot) {
            try { this.overlayRoot.enabled = visible; } catch (e) {}
        }
    }

    private createOverlay(): void {
        this.overlayRoot = global.scene.createSceneObject("ScanRingOverlay");
        this.overlayRoot.setParent(this.cameraObject);
        this.overlayRoot.getTransform().setLocalPosition(new vec3(0, 0, SCAN_RING_Z));

        const title = this.createTextObject(
            this.overlayRoot,
            "ScanRingTitle",
            new vec3(0, 12.5, 0),
            "SCAN AROUND TO REGISTER YOUR LOCATION",
            36,
            this.cyan,
            0.05,
            12
        );
        this.titleText = title.text;

        const coverage = this.createTextObject(
            this.overlayRoot,
            "ScanRingCoverage",
            new vec3(0, SCAN_RING_CENTER_Y, 0),
            "0%",
            72,
            this.white,
            0.065,
            12
        );
        this.coverageText = coverage.text;

        const detail = this.createTextObject(
            this.overlayRoot,
            "ScanRingDetail",
            new vec3(0, -15.5, 0),
            "0.0s · 0°",
            28,
            this.dimWhite,
            0.03,
            12
        );
        this.detailText = detail.text;

        this.slatObjects = [];
        this.slatTexts = [];
        for (let i = 0; i < SCAN_RING_SECTOR_COUNT; i++) {
            const angle = -(i / SCAN_RING_SECTOR_COUNT) * Math.PI * 2 + Math.PI / 2;
            const x = Math.cos(angle) * SCAN_RING_RX;
            const y = SCAN_RING_CENTER_Y + Math.sin(angle) * SCAN_RING_RY;
            const slat = this.createTextObject(
                this.overlayRoot,
                "ScanRingSlat_" + i,
                new vec3(x, y, 0),
                SCAN_RING_SLAT_CHAR,
                30,
                this.slatIdle,
                0.015,
                10
            );
            this.slatObjects.push(slat.obj);
            this.slatTexts.push(slat.text);
        }
    }

    private createTextObject(
        parent: SceneObject,
        name: string,
        position: vec3,
        textValue: string,
        size: number,
        color: vec4,
        glowSize: number,
        renderOrder: number
    ): any {
        const obj = global.scene.createSceneObject(name);
        obj.setParent(parent);
        obj.getTransform().setLocalPosition(position);

        const txt = obj.createComponent("Component.Text") as any;
        txt.text = textValue;
        txt.size = size;
        txt.horizontalAlignment = 1;
        txt.verticalAlignment = 1;
        txt.textFill.mode = 0;
        txt.textFill.color = color;
        try { txt.depthTest = false; } catch (e) {}
        try { txt.renderOrder = renderOrder; } catch (e) {}
        this.setGlow(txt, color, glowSize);
        suppressTextBackground(txt);

        return {
            obj: obj,
            text: txt
        };
    }

    private update(): void {
        this.pulseTime += getDeltaTime();

        const elapsed = getTime() - this.startTime;

        if (this.isComplete) {
            this.refreshCompletionVisuals(elapsed);
            return;
        }

        const camFwd = this.cameraObject.getTransform().forward;
        const currentAngle = Math.atan2(camFwd.x, -camFwd.z);
        const degrees = ((currentAngle * 180 / Math.PI) + 360) % 360;
        const sectorIndex = Math.floor(degrees / 10) % SCAN_RING_SECTOR_COUNT;

        this.currentDegrees = degrees;
        this.currentSectorIndex = sectorIndex;

        if (!this.sectors[sectorIndex]) {
            this.sectors[sectorIndex] = true;
            this.slatPopFrames[sectorIndex] = SCAN_RING_POP_FRAMES;
        }

        this.coverage = this.sectors.filter((s) => s).length / SCAN_RING_SECTOR_COUNT;

        if ((this.coverage >= 1.0 && elapsed >= SCAN_RING_MIN_SCAN_SECONDS) || elapsed >= SCAN_RING_MAX_SCAN_SECONDS) {
            this.completeScan();
            this.refreshCompletionVisuals(elapsed);
            return;
        }

        this.refreshScanningVisuals(elapsed);
    }

    private refreshScanningVisuals(elapsed: number): void {
        const coveragePct = Math.floor(this.coverage * 100);
        const coverageColor = this.getCoverageColor(this.coverage);
        const scannedColor = this.getScannedSlatColor(this.coverage);
        const sweepPulse = 0.5 + 0.5 * Math.sin(this.pulseTime * 14);

        if (this.titleText) {
            this.titleText.text = "SCAN AROUND TO REGISTER YOUR LOCATION";
            this.titleText.textFill.color = this.cyan;
            this.setGlow(this.titleText, this.cyan, 0.05);
        }

        if (this.coverageText) {
            this.coverageText.text = coveragePct + "%";
            this.coverageText.textFill.color = coverageColor;
            this.setGlow(this.coverageText, coverageColor, 0.065);
        }

        if (this.detailText) {
            this.detailText.text = this.formatSeconds(elapsed) + "s · " + Math.floor(this.currentDegrees) + "°";
            this.detailText.textFill.color = this.dimWhite;
            this.setGlow(this.detailText, this.dimWhite, 0.03);
        }

        for (let i = 0; i < this.slatTexts.length; i++) {
            let fillColor = this.slatIdle;
            let glowColor = new vec4(1, 1, 1, 0.08);
            let glowSize = 0.015;

            if (this.sectors[i]) {
                fillColor = scannedColor;
                glowColor = scannedColor;
                glowSize = 0.05;
            }

            let sweepScale = 1;
            if (i === this.currentSectorIndex) {
                const headColor = this.brightenColor(this.sectors[i] ? scannedColor : this.cyan, 0.22);
                fillColor = new vec4(headColor.x, headColor.y, headColor.z, 1);
                glowColor = headColor;
                glowSize = 0.08;
                sweepScale = 1.15 + sweepPulse * 0.25;
            }

            const popFrames = this.slatPopFrames[i];
            const popScale = popFrames > 0 ? 1 + (popFrames / SCAN_RING_POP_FRAMES) * 0.5 : 1;
            const scale = Math.max(popScale, sweepScale);

            this.applySlatVisual(i, fillColor, glowColor, glowSize, scale, i === this.currentSectorIndex ? 11 : 10);

            if (this.slatPopFrames[i] > 0) {
                this.slatPopFrames[i]--;
            }
        }
    }

    private refreshCompletionVisuals(elapsed: number): void {
        const flashPulse = 0.7 + 0.3 * (0.5 + 0.5 * Math.sin((getTime() - this.completionStartTime) * 30));
        const flashScale = 1.05 + 0.15 * (0.5 + 0.5 * Math.sin((getTime() - this.completionStartTime) * 24));
        const detailColor = new vec4(this.green.x, this.green.y, this.green.z, 0.7);
        const slatColor = new vec4(this.green.x, this.green.y, this.green.z, flashPulse);

        if (this.titleText) {
            this.titleText.text = "AREA CAPTURED";
            this.titleText.textFill.color = this.green;
            this.setGlow(this.titleText, this.green, 0.06);
        }

        if (this.coverageText) {
            this.coverageText.text = "100%";
            this.coverageText.textFill.color = this.green;
            this.setGlow(this.coverageText, this.green, 0.08);
        }

        if (this.detailText) {
            this.detailText.text = this.formatSeconds(elapsed) + "s · 360°";
            this.detailText.textFill.color = detailColor;
            this.setGlow(this.detailText, detailColor, 0.035);
        }

        for (let i = 0; i < this.slatTexts.length; i++) {
            this.applySlatVisual(i, slatColor, this.green, 0.08, flashScale, 11);
        }
    }

    private applySlatVisual(index: number, fillColor: vec4, glowColor: vec4, glowSize: number, scale: number, renderOrder: number): void {
        const slatObj = this.slatObjects[index];
        const slatText = this.slatTexts[index];
        if (!slatObj || !slatText) {
            return;
        }

        slatObj.getTransform().setLocalScale(new vec3(scale, scale, scale));
        slatText.textFill.color = fillColor;
        try { slatText.renderOrder = renderOrder; } catch (e) {}
        this.setGlow(slatText, glowColor, glowSize);
    }

    private completeScan(): void {
        if (this.isComplete) {
            return;
        }

        this.isComplete = true;
        this.completionStartTime = getTime();
        this.coverage = 1;
        this.sectors.fill(true);
        this.slatPopFrames.fill(0);

        print("ScanRingUI: scan complete! coverage=100%");

        if (this.destroyDelayEvt) {
            this.destroyDelayEvt.enabled = false;
            this.destroyDelayEvt = null;
        }

        this.destroyDelayEvt = this.scriptComp.createEvent("UpdateEvent");
        const destroyStart = getTime();
        this.destroyDelayEvt.bind(() => {
            if (getTime() - destroyStart < SCAN_RING_COMPLETION_DELAY_SECONDS) {
                return;
            }

            if (this.destroyDelayEvt) {
                this.destroyDelayEvt.enabled = false;
                this.destroyDelayEvt = null;
            }

            const callback = this.onComplete;
            this.onComplete = null;
            this.destroy();

            if (callback) {
                callback();
            }
        });
    }

    cancelScan(): void {
        this.onComplete = null;
        this.destroy();
        print("ScanRingUI: scan cancelled");
    }

    getCoverage(): number {
        return this.coverage;
    }

    isScanning(): boolean {
        return this.isActive && !this.isComplete;
    }

    private destroy(): void {
        this.isActive = false;
        this.isComplete = false;

        if (this.updateEvt) {
            this.updateEvt.enabled = false;
            this.updateEvt = null;
        }

        if (this.destroyDelayEvt) {
            this.destroyDelayEvt.enabled = false;
            this.destroyDelayEvt = null;
        }

        if (this.overlayRoot) {
            this.overlayRoot.destroy();
            this.overlayRoot = null;
        }

        this.titleText = null;
        this.coverageText = null;
        this.detailText = null;
        this.slatObjects = [];
        this.slatTexts = [];
        this.slatPopFrames = new Array(SCAN_RING_SECTOR_COUNT).fill(0);
    }

    private getCoverageColor(coverage: number): vec4 {
        if (coverage <= 0.5) {
            return this.mixColor(this.white, this.cyan, coverage / 0.5);
        }
        return this.mixColor(this.cyan, this.green, (coverage - 0.5) / 0.5);
    }

    private getScannedSlatColor(coverage: number): vec4 {
        if (coverage < 0.7) {
            return this.cyan;
        }
        return this.mixColor(this.cyan, this.lime, (coverage - 0.7) / 0.3);
    }

    private brightenColor(color: vec4, amount: number): vec4 {
        return this.mixColor(color, this.white, amount);
    }

    private mixColor(from: vec4, to: vec4, t: number): vec4 {
        const clamped = this.clamp01(t);
        return new vec4(
            from.x + (to.x - from.x) * clamped,
            from.y + (to.y - from.y) * clamped,
            from.z + (to.z - from.z) * clamped,
            from.w + (to.w - from.w) * clamped
        );
    }

    private clamp01(value: number): number {
        return Math.max(0, Math.min(1, value));
    }

    private setGlow(txt: any, color: vec4, size: number): void {
        try {
            txt.outlineSettings.enabled = true;
            txt.outlineSettings.fill.mode = 0;
            txt.outlineSettings.fill.color = color;
            txt.outlineSettings.size = size;
        } catch (e) {}

        try {
            txt.dropshadowSettings.enabled = false;
        } catch (e) {}
    }

    private formatSeconds(seconds: number): string {
        return (Math.floor(seconds * 10) / 10).toFixed(1);
    }
}
