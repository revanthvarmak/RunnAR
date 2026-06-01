import {GhostPose} from "./GhostTypes"

export class GhostRecorder {
    private readonly sampleInterval: number = 0.1;
    private readonly minSampleInterval: number = 0.033;

    private poses: GhostPose[] = [];
    private recordStartTime: number = 0;
    private sampleAccumulator: number = 0;
    private lastSampleTime: number = 0;
    private lastSampleRotation: quat = quat.quatIdentity();
    private totalRouteDistance: number = 0;
    private smoothSpeed: number = 0;
    private paceSpeed: number = 0;
    private prevPos: vec3 = vec3.zero();

    constructor(
        private readonly cameraObject: SceneObject,
        private readonly leftHand: any,
        private readonly rightHand: any
    ) {}

    startRecording(): void {
        this.poses = [];
        this.totalRouteDistance = 0;
        this.smoothSpeed = 0;
        this.paceSpeed = 0;
        this.prevPos = this.cameraObject.getTransform().getWorldPosition();
        this.recordStartTime = getTime();
        this.sampleAccumulator = 0;
        this.lastSampleTime = 0;
        this.lastSampleRotation = this.cameraObject.getTransform().getWorldRotation();
        this.samplePose();
    }

    updateRecording(dt: number): void {
        const curPos = this.cameraObject.getTransform().getWorldPosition();
        const moved = new vec3(curPos.x - this.prevPos.x, 0, curPos.z - this.prevPos.z).length;
        const instantSpeed = dt > 0 ? moved / dt : 0;
        this.smoothSpeed = this.smoothSpeed * 0.8 + instantSpeed * 0.2;
        // Pace-specific speed uses a longer smoothing window (~1 second) for stable display.
        // Research shows GPS running apps use 3-30 second windows, but VIO data at 30fps
        // is much smoother than GPS at 1Hz, so 1 second is sufficient.
        // EMA alpha = dt / tau where tau = 1.0 second (target time constant).
        const paceAlpha = Math.min(1.0, dt / 1.0);
        this.paceSpeed = this.paceSpeed * (1.0 - paceAlpha) + instantSpeed * paceAlpha;
        this.prevPos = curPos;

        this.sampleAccumulator += dt;
        const currentTime = getTime() - this.recordStartTime;
        const timeSinceLast = currentTime - this.lastSampleTime;
        const currentRotation = this.cameraObject.getTransform().getWorldRotation();
        const rotationDelta = quat.angleBetween(this.lastSampleRotation, currentRotation) * (180 / Math.PI);

        if (this.sampleAccumulator >= this.sampleInterval || (timeSinceLast >= this.minSampleInterval && rotationDelta > 15)) {
            this.samplePose();
            this.lastSampleTime = currentTime;
            this.lastSampleRotation = currentRotation;
            this.sampleAccumulator = 0;
        }
    }

    stopRecording(): { poses: GhostPose[]; distance: number; duration: number } | null {
        if (this.poses.length < 5 || this.totalRouteDistance < 50) {
            return null;
        }

        return {
            poses: this.poses.slice(),
            distance: this.totalRouteDistance,
            duration: this.poses.length > 0 ? this.poses[this.poses.length - 1].t : 0,
        };
    }

    getElapsedTime(): number {
        return Math.max(0, getTime() - this.recordStartTime);
    }

    getSpeed(): number {
        return this.smoothSpeed;
    }

    // Returns pace-optimized speed (1-second EMA window).
    // Use this for pace display instead of getSpeed() which is too jittery.
    getPaceSpeed(): number {
        return this.paceSpeed;
    }

    getTotalDistance(): number {
        return this.totalRouteDistance;
    }

    getPoseCount(): number {
        return this.poses.length;
    }

    private samplePose(): void {
        const cameraTransform = this.cameraObject.getTransform();
        const position = cameraTransform.getWorldPosition();
        const rotation = cameraTransform.getWorldRotation();

        if (this.poses.length > 0) {
            const prev = this.poses[this.poses.length - 1].p;
            // Running distance should be horizontal-only (like GPS running apps).
            // Including vertical movement (Y) inflates distance on hills/stairs.
            // Spectacles head tracking has Y noise too, so horizontal is more accurate.
            const dx = position.x - prev.x;
            const dz = position.z - prev.z;
            this.totalRouteDistance += Math.sqrt(dx * dx + dz * dz);
        }

        // lh/rh intentionally omitted — hand joints were sampled in earlier
        // builds but never read downstream (the only call sites for
        // setHandSpheresVisible pass false). Dropping them cuts per-pose
        // serialized size ~75% (250B → ~65B), which is the difference between
        // ~7.5 MB and ~2 MB of race-attempt storage per route at full caps.
        this.poses.push({
            t: getTime() - this.recordStartTime,
            p: { x: position.x, y: position.y, z: position.z },
            r: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
        });
    }
}
