import {GhostAudioCues} from "./GhostAudioCues"
import {GhostBreakBurst} from "./GhostBreakBurst"

type FinishWinner = "player" | "ghost";

export class GhostFinishLine {
    private static readonly maxStrideCm: number = 150;
    private poleA: vec3 = vec3.zero();
    private poleB: vec3 = vec3.zero();
    private poleAxis: vec3 = vec3.right();
    private poleAxisLengthSq: number = 1;
    private planePoint: vec3 = vec3.zero();
    private planeNormal: vec3 = vec3.forward();
    private ribbonObj: SceneObject | null = null;
    private particleObj: SceneObject | null = null;
    private onBreak: ((winner: FinishWinner, crossPos: vec3) => void) | null = null;
    private burst: GhostBreakBurst | null = null;
    private armed: boolean = false;
    // Per-side crossed state. Ghost crossing fires the callback (so the runner
    // sees "GHOST WINS") but does NOT physically break the tape — the player
    // can still keep running and cross themselves. The tape physically breaks
    // (ribbon disabled + particle burst + audio) only on the PLAYER cross.
    // Until either side crosses, both are false. Disarm marks both true.
    private playerCrossed: boolean = true;
    private ghostCrossed: boolean = true;

    constructor(private readonly audioCues: GhostAudioCues) {}

    setBurst(burst: GhostBreakBurst | null): void {
        this.burst = burst;
    }

    arm(
        poleAPos: vec3,
        poleBPos: vec3,
        raceStartPos: vec3,
        ribbonObj: SceneObject | null,
        particleObj: SceneObject | null,
        onBreak: (winner: FinishWinner, crossPos: vec3) => void
    ): void {
        const axis = poleBPos.sub(poleAPos);
        if (axis.length <= 0.001) {
            print("GhostFinishLine: cannot arm; PoleA/PoleB overlap");
            this.disarm();
            return;
        }

        let normal = axis.cross(vec3.up());
        if (normal.length <= 0.001) {
            print("GhostFinishLine: cannot arm; pole axis has no horizontal span");
            this.disarm();
            return;
        }

        normal = normal.normalize();
        this.poleA = poleAPos;
        this.poleB = poleBPos;
        this.poleAxis = axis;
        this.poleAxisLengthSq = axis.dot(axis);
        this.planePoint = poleAPos.add(poleBPos).uniformScale(0.5);
        if (this.signedDistanceWithNormal(raceStartPos, normal) < 0) {
            normal = normal.uniformScale(-1);
        }
        this.planeNormal = normal;
        this.ribbonObj = ribbonObj;
        this.particleObj = particleObj;
        if (this.particleObj) { this.particleObj.enabled = false; }
        this.onBreak = onBreak;
        this.armed = true;
        this.playerCrossed = false;
        this.ghostCrossed = false;
    }

    update(
        playerPos: vec3 | null,
        prevPlayerPos: vec3 | null,
        ghostPos: vec3 | null,
        prevGhostPos: vec3 | null
    ): void {
        if (!this.armed) { return; }
        // Check both sides independently — either can still cross even after
        // the OTHER side has crossed. We continue listening for the player
        // even after the ghost wins, so the player can finish and save their
        // real time. Player gets the FIRST shot each frame; if their crossing
        // disarms the line (player branch in breakTape sets armed=false), the
        // ghost branch is skipped via the second `armed` check. This prevents
        // a same-frame tie from also firing the ghost-win callback after the
        // player already won.
        if (!this.playerCrossed) { this.crossed("player", playerPos, prevPlayerPos); }
        if (this.armed && !this.ghostCrossed) { this.crossed("ghost", ghostPos, prevGhostPos); }
    }

    disarm(): void {
        this.armed = false;
        this.playerCrossed = true;
        this.ghostCrossed = true;
        this.ribbonObj = null;
        this.particleObj = null;
        this.onBreak = null;
    }

    private crossed(winner: FinishWinner, current: vec3 | null, previous: vec3 | null): boolean {
        if (!current || !previous) { return false; }

        const prevDistance = this.signedDistance(previous);
        const currDistance = this.signedDistance(current);
        if (prevDistance <= 0 || currDistance > 0) { return false; }

        const stride = current.sub(previous).length;
        // The stride gate rejects anchor re-localize teleports, which can flip the plane sign without a runner actually crossing.
        if (stride >= GhostFinishLine.maxStrideCm) { return false; }

        const denom = prevDistance - currDistance;
        const t = Math.abs(denom) > 0.0001 ? prevDistance / denom : 1;
        const crossPos = vec3.lerp(previous, current, Math.max(0, Math.min(1, t)));
        // The lateral gate keeps someone walking past the side of the finish structure from snapping the tape.
        if (!this.isWithinPoleSpan(crossPos)) { return false; }

        this.breakTape(winner, crossPos);
        return true;
    }

    private breakTape(winner: FinishWinner, crossPos: vec3): void {
        if (winner === "ghost") {
            if (this.ghostCrossed) { return; }
            this.ghostCrossed = true;
            // Ghost crossing alone does NOT physically break the ribbon — the
            // player can still run through and finish. We only fire the
            // callback so the runner can show a "GHOST WINS · KEEP GOING"
            // banner and play the loss announcer. The ribbon stays visible,
            // armed stays true, the line keeps listening for the player.
            if (this.onBreak) { this.onBreak("ghost", crossPos); }
            return;
        }
        if (this.playerCrossed) { return; }
        this.playerCrossed = true;
        // Player crossing IS the physical finish — break the tape, fire
        // particles + audio, disarm.
        this.armed = false;
        if (this.ribbonObj) { this.ribbonObj.enabled = false; }
        // Finish-line particle burst intentionally disabled — the Results-screen
        // confetti overlay (UIManager.buildConfetti) is the single celebration
        // moment. Keeps the tape-break beat clean and avoids double-celebration.
        this.audioCues.playTapeSnap();
        this.audioCues.playTapeCheer();
        if (this.onBreak) { this.onBreak("player", crossPos); }
    }

    private signedDistance(pos: vec3): number {
        return this.signedDistanceWithNormal(pos, this.planeNormal);
    }

    private signedDistanceWithNormal(pos: vec3, normal: vec3): number {
        return pos.sub(this.planePoint).dot(normal);
    }

    private isWithinPoleSpan(pos: vec3): boolean {
        if (this.poleAxisLengthSq <= 0.001) { return false; }
        const t = pos.sub(this.poleA).dot(this.poleAxis) / this.poleAxisLengthSq;
        return t >= 0 && t <= 1;
    }
}
