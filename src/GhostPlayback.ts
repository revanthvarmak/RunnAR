import {GhostPose, RouteProjection, toV3} from "./GhostTypes"

export interface PlaybackFrame {
    position: vec3;
    moveDir: vec3;
    speed: number;
    prevSpeed: number;
    finished: boolean;
    leftStepDetected: boolean;
    rightStepDetected: boolean;
    leftFootWorldPos: vec3 | null;
    rightFootWorldPos: vec3 | null;
}

export class GhostPlayback {
    private poses: GhostPose[] = [];
    private playbackIndex: number = 0;
    private playbackStartTime: number = -1;
    private playbackElapsed: number = 0;
    private prevGhostPos: vec3 = vec3.zero();
    private currentGhostPos: vec3 = vec3.zero();
    private smoothSpeed: number = 0;
    private prevSpeed: number = 0;
    private cumulativeRouteDistances: number[] = [];
    private totalRouteDistance: number = 0;
    private cachedUserProj: RouteProjection | null = null;
    private cachedGhostProj: RouteProjection | null = null;
    // Index of the segment the user last projected onto. -1 = no prior projection;
    // first call does a global search to seed the cache. After that, projection is
    // restricted to a window around lastUserSegmentIndex to keep the ahead/behind
    // readout monotonic on routes that double back or loop.
    private lastUserSegmentIndex: number = -1;
    // Window MUST be wide enough to cover an out-and-back route's apex: when the user
    // turns around, projection moves backward through segments. A narrow window (e.g. 2)
    // would lock the projection at the apex while the user runs back to start, giving
    // a permanently wrong gap. 12 segments back ≈ 3-6 m at 10Hz / 5 m/s sampling — enough
    // to track a turnaround without inviting random teleports across the route.
    private static readonly searchBackSegments: number = 12;
    private static readonly searchForwardSegments: number = 12;
    private prevLeftFootY: number = 0;
    private prevRightFootY: number = 0;
    private prevLeftFootVelY: number = 0;
    private prevRightFootVelY: number = 0;
    private inverseRouteTransform: mat4 | null = null;

    constructor(
        private readonly ghostRoot: SceneObject,
        private readonly cameraObject: SceneObject
    ) {}

    setRouteTransform(transform: mat4 | null): void {
        if (transform) {
            this.inverseRouteTransform = transform.inverse();
            print("GhostPlayback: route transform set (inverse computed)");
        } else {
            this.inverseRouteTransform = null;
        }
    }

    startPlayback(poses: GhostPose[]): void {
        this.poses = poses.slice();
        this.rebuildRouteCache();
        this.playbackIndex = 0;
        this.playbackStartTime = -1;
        this.playbackElapsed = 0;
        this.smoothSpeed = 0;
        this.prevSpeed = 0;
        this.cachedUserProj = null;
        this.cachedGhostProj = null;
        this.lastUserSegmentIndex = -1;
        this.prevLeftFootY = 0;
        this.prevRightFootY = 0;
        this.prevLeftFootVelY = 0;
        this.prevRightFootVelY = 0;

        if (this.poses.length > 0) {
            this.currentGhostPos = toV3(this.poses[0].p);
            this.prevGhostPos = toV3(this.poses[0].p);
        } else {
            this.currentGhostPos = this.ghostRoot.getTransform().getWorldPosition();
            this.prevGhostPos = this.currentGhostPos;
        }
    }

    updatePlayback(dt: number, leftFootPos?: vec3 | null, rightFootPos?: vec3 | null): PlaybackFrame | null {
        if (this.poses.length < 2) {
            return null;
        }

        const elapsed = this.advance(dt);
        while (this.playbackIndex < this.poses.length - 2 && this.poses[this.playbackIndex + 1].t < elapsed) {
            this.playbackIndex++;
        }

        if (elapsed >= this.poses[this.poses.length - 1].t) {
            this.currentGhostPos = toV3(this.poses[this.poses.length - 1].p);
            this.cacheProjections();
            return null;
        }

        const fromPose = this.poses[this.playbackIndex];
        const toPose = this.poses[this.playbackIndex + 1];
        const segmentDuration = toPose.t - fromPose.t;
        let alpha = segmentDuration > 0 ? (elapsed - fromPose.t) / segmentDuration : 0;
        alpha = Math.max(0, Math.min(1, alpha));

        const newPos = vec3.lerp(toV3(fromPose.p), toV3(toPose.p), alpha);
        this.currentGhostPos = newPos;
        this.cacheProjections();

        const moveVector = newPos.sub(this.prevGhostPos);
        const horizontalMove = new vec3(moveVector.x, 0, moveVector.z);
        const distance = horizontalMove.length;
        const instantSpeed = dt > 0 ? distance / dt : 0;
        const previousSmoothedSpeed = this.prevSpeed;
        this.smoothSpeed = this.smoothSpeed * 0.85 + instantSpeed * 0.15;
        this.prevSpeed = this.smoothSpeed;
        this.prevGhostPos = newPos;

        let leftStep = false;
        let rightStep = false;
        if (leftFootPos && rightFootPos && this.smoothSpeed > 10) {
            const leftVelY = leftFootPos.y - this.prevLeftFootY;
            const rightVelY = rightFootPos.y - this.prevRightFootY;
            if (leftVelY <= 0 && this.prevLeftFootVelY > 0 && this.prevLeftFootY !== 0) { leftStep = true; }
            if (rightVelY <= 0 && this.prevRightFootVelY > 0 && this.prevRightFootY !== 0) { rightStep = true; }
            this.prevLeftFootY = leftFootPos.y;
            this.prevRightFootY = rightFootPos.y;
            this.prevLeftFootVelY = leftVelY;
            this.prevRightFootVelY = rightVelY;
        }

        return {
            position: newPos,
            moveDir: horizontalMove,
            speed: this.smoothSpeed,
            prevSpeed: previousSmoothedSpeed,
            finished: false,
            leftStepDetected: leftStep,
            rightStepDetected: rightStep,
            leftFootWorldPos: leftFootPos || null,
            rightFootWorldPos: rightFootPos || null,
        };
    }

    cacheProjections(): void {
        let userPos = this.cameraObject.getTransform().getWorldPosition();
        if (this.inverseRouteTransform) {
            userPos = this.inverseRouteTransform.multiplyPoint(userPos);
        }
        // User: bounded search around the last known segment. Prevents the projection
        // from teleporting between outbound/inbound legs on a doubled-back or looping
        // route — which was the root cause of the "random ahead/behind" readout.
        this.cachedUserProj = this.projectOntoRouteBounded(userPos, this.lastUserSegmentIndex);
        this.lastUserSegmentIndex = this.cachedUserProj.segmentIndex;
        // Ghost: global search is fine — it moves deterministically along the route
        // by playback time, never off-route, so non-monotonic snapping isn't possible.
        this.cachedGhostProj = this.projectOntoRoute(this.currentGhostPos);
    }

    getUserProjection(): RouteProjection | null {
        return this.cachedUserProj;
    }

    getGhostProjection(): RouteProjection | null {
        return this.cachedGhostProj;
    }

    getPlaybackElapsed(): number {
        const total = this.getTotalTime();
        if (this.playbackStartTime < 0) {
            return 0;
        }
        return Math.min(this.playbackElapsed, total);
    }

    private advance(dt: number): number {
        if (this.playbackStartTime < 0) {
            this.playbackStartTime = getTime();
            this.playbackElapsed = 0;
        } else {
            this.playbackElapsed = Math.min(this.playbackElapsed + Math.max(0, dt), this.getTotalTime());
        }
        return this.getPlaybackElapsed();
    }

    // Fast-forward playback to the very last pose. Called when the race outcome is
    // decided early (ribbon broken) so the playback loop terminates promptly instead
    // of dragging on for seconds with a stale HUD.
    forceEnd(): void {
        if (this.poses.length === 0) { return; }
        this.playbackElapsed = this.poses[this.poses.length - 1].t;
        this.playbackIndex = Math.max(0, this.poses.length - 2);
        this.currentGhostPos = toV3(this.poses[this.poses.length - 1].p);
    }

    getTotalRouteDistance(): number {
        return this.totalRouteDistance;
    }

    getTotalTime(): number {
        return this.poses.length > 0 ? this.poses[this.poses.length - 1].t : 0;
    }

    getPoses(): GhostPose[] {
        return this.poses;
    }

    getSmoothSpeed(): number {
        return this.smoothSpeed;
    }

    projectOntoRoute(point: vec3): RouteProjection {
        if (this.poses.length === 0) {
            return { segmentIndex: 0, alpha: 0, closestPoint: point, distanceAlongRoute: 0, timestamp: 0 };
        }
        if (this.poses.length === 1) {
            return { segmentIndex: 0, alpha: 0, closestPoint: toV3(this.poses[0].p), distanceAlongRoute: 0, timestamp: this.poses[0].t };
        }
        if (this.cumulativeRouteDistances.length !== this.poses.length) { this.rebuildRouteCache(); }

        let bestProjection: RouteProjection = {
            segmentIndex: 0,
            alpha: 0,
            closestPoint: toV3(this.poses[0].p),
            distanceAlongRoute: 0,
            timestamp: this.poses[0].t,
        };
        let bestDistanceSq = Number.MAX_VALUE;

        for (let i = 0; i < this.poses.length - 1; i++) {
            const start = toV3(this.poses[i].p);
            const end = toV3(this.poses[i + 1].p);
            const segment = end.sub(start);
            const segmentLengthSq = segment.dot(segment);

            let a = 0;
            if (segmentLengthSq > 0) {
                a = point.sub(start).dot(segment) / segmentLengthSq;
                a = Math.max(0, Math.min(1, a));
            }

            const closestPoint = start.add(segment.uniformScale(a));
            const delta = point.sub(closestPoint);
            const distanceSq = delta.dot(delta);

            if (distanceSq < bestDistanceSq) {
                const segmentLength = Math.sqrt(segmentLengthSq);
                bestDistanceSq = distanceSq;
                bestProjection = {
                    segmentIndex: i,
                    alpha: a,
                    closestPoint: closestPoint,
                    distanceAlongRoute: this.cumulativeRouteDistances[i] + segmentLength * a,
                    timestamp: this.poses[i].t + (this.poses[i + 1].t - this.poses[i].t) * a,
                };
            }
        }
        return bestProjection;
    }

    // Monotonic-friendly projection: only searches segments near the user's last known
    // segment. This prevents the projection from teleporting across the route on an
    // out-and-back or looping recording, which is what was making the AHEAD/BEHIND
    // readout flip randomly. Falls back to a global search on the very first frame
    // (lastIdx < 0) to seed the cache.
    //
    // Window: lastIdx-2 .. lastIdx+10. The back tolerance lets the projection nudge
    // backward by a couple of segments when the user momentarily over-shoots a
    // boundary, but blocks teleports to far-away segments. The forward window is large
    // enough to keep up with a fast runner at ~10 Hz route sampling.
    private projectOntoRouteBounded(point: vec3, lastIdx: number): RouteProjection {
        if (this.poses.length === 0) {
            return { segmentIndex: 0, alpha: 0, closestPoint: point, distanceAlongRoute: 0, timestamp: 0 };
        }
        if (this.poses.length === 1) {
            return { segmentIndex: 0, alpha: 0, closestPoint: toV3(this.poses[0].p), distanceAlongRoute: 0, timestamp: this.poses[0].t };
        }
        if (this.cumulativeRouteDistances.length !== this.poses.length) { this.rebuildRouteCache(); }
        // First frame of a race: no prior segment — global search to seed cache.
        if (lastIdx < 0) { return this.projectOntoRoute(point); }

        const start = Math.max(0, lastIdx - GhostPlayback.searchBackSegments);
        const end = Math.min(this.poses.length - 2, lastIdx + GhostPlayback.searchForwardSegments);

        let bestProjection: RouteProjection = {
            segmentIndex: start,
            alpha: 0,
            closestPoint: toV3(this.poses[start].p),
            distanceAlongRoute: this.cumulativeRouteDistances[start],
            timestamp: this.poses[start].t,
        };
        let bestDistanceSq = Number.MAX_VALUE;

        for (let i = start; i <= end; i++) {
            const segStart = toV3(this.poses[i].p);
            const segEnd = toV3(this.poses[i + 1].p);
            const segment = segEnd.sub(segStart);
            const segmentLengthSq = segment.dot(segment);
            let a = 0;
            if (segmentLengthSq > 0) {
                a = point.sub(segStart).dot(segment) / segmentLengthSq;
                a = Math.max(0, Math.min(1, a));
            }
            const closestPoint = segStart.add(segment.uniformScale(a));
            const delta = point.sub(closestPoint);
            const distanceSq = delta.dot(delta);
            if (distanceSq < bestDistanceSq) {
                const segmentLength = Math.sqrt(segmentLengthSq);
                bestDistanceSq = distanceSq;
                bestProjection = {
                    segmentIndex: i,
                    alpha: a,
                    closestPoint: closestPoint,
                    distanceAlongRoute: this.cumulativeRouteDistances[i] + segmentLength * a,
                    timestamp: this.poses[i].t + (this.poses[i + 1].t - this.poses[i].t) * a,
                };
            }
        }
        return bestProjection;
    }

    rebuildRouteCache(): void {
        this.cumulativeRouteDistances = [];
        this.totalRouteDistance = 0;
        if (this.poses.length === 0) { return; }
        this.cumulativeRouteDistances.push(0);
        for (let i = 1; i < this.poses.length; i++) {
            const prev = toV3(this.poses[i - 1].p);
            const curr = toV3(this.poses[i].p);
            // Horizontal-only distance matches GhostRecorder (no Y axis).
            // This keeps recorded route length, playback progress, and race HUD
            // metrics in the same "ground distance" coordinate space instead of
            // counting head bob, stairs, or vertical tracking jitter as running.
            const dx = curr.x - prev.x;
            const dz = curr.z - prev.z;
            this.totalRouteDistance += Math.sqrt(dx * dx + dz * dz);
            this.cumulativeRouteDistances.push(this.totalRouteDistance);
        }
    }
}
