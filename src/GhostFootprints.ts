/**
 * GhostFootprints owns the temporary footprint trail that appears behind the
 * ghost during race playback. Footprints can arrive from two sources:
 *
 * 1. Step-detected footprints from GhostPlayback foot tracking. These use the
 *    recorded left/right foot world positions and give the most realistic trail.
 * 2. Distance-based fallback footprints. These are placed at regular spacing
 *    behind the ghost when step data is unavailable or too sparse.
 *
 * Left and right footprint prefabs alternate in the distance fallback so the
 * trail reads like real running instead of repeated stamps from the same foot.
 *
 * The class keeps at most 200 active footprint scene objects. That cap prevents
 * long race replays from creating an unbounded number of render objects and
 * hurting Lens performance on-device.
 *
 * Cleanup intentionally sweeps the parent object's children by the generated
 * name prefix. That catches stale footprint objects left behind by resets,
 * script reloads, or partial bookkeeping failures before they accumulate.
 */
export class GhostFootprints {
    private static readonly footprintNamePrefix: string = "__GhostFootprint_";
    private readonly footprintSpacing: number = 75;
    private readonly maxFootprints: number = 200;
    private readonly fadeStartAge: number = 5.0;
    private readonly fadeDuration: number = 3.0;
    private readonly footprintLifetime: number = 8.0;
    private readonly scaleInDuration: number = 0.2;
    private readonly initialFootprintScale: number = 0.1;
    private readonly fullFootprintScale: number = 15;
    private footprints: SceneObject[] = [];
    private footprintSpawnTimes: number[] = [];
    private newFootprints: SceneObject[] = [];
    private lastFootprintPos: vec3 = vec3.zero();
    private footprintLeft: boolean = true;
    private nextFootprintId: number = 0;
    public groundYOffset: number = -155;

    /**
     * Stores the scene parent and the optional left/right prefabs used for all
     * footprint spawning. Prefabs are allowed to be null so callers can disable
     * the trail without branching around every spawn request.
     */
    constructor(
        private readonly parentObject: SceneObject,
        private readonly leftPrefab: ObjectPrefab | null,
        private readonly rightPrefab: ObjectPrefab | null
    ) {}

    /**
     * Spawns a footprint at a tracked foot position from GhostPlayback. This is
     * the high-fidelity path: the replay system already knows which foot hit the
     * ground, so this method preserves that side and orients the footprint along
     * the ghost's horizontal movement direction.
     */
    spawnStepFootprint(footWorldPos: vec3, moveDir: vec3, isLeft: boolean): void {
        const prefab = isLeft ? this.leftPrefab : this.rightPrefab;
        if (!prefab) { return; }

        let flatMove = new vec3(moveDir.x, 0, moveDir.z);
        if (flatMove.length <= 0.001) {
            flatMove = new vec3(0, 0, 1);
        } else {
            flatMove = flatMove.normalize();
        }

        const footprint = prefab.instantiate(this.parentObject);
        footprint.name = GhostFootprints.footprintNamePrefix + (isLeft ? "L_" : "R_") + this.nextFootprintId++;
        footprint.getTransform().setWorldPosition(new vec3(footWorldPos.x, footWorldPos.y, footWorldPos.z));
        footprint.getTransform().setWorldScale(new vec3(this.initialFootprintScale, this.initialFootprintScale, this.initialFootprintScale));
        footprint.getTransform().setWorldRotation(quat.lookAt(flatMove, vec3.up()));
        this.addFootprint(footprint, footWorldPos);
    }

    /**
     * Spawns a fallback footprint when explicit footstep data is not available.
     * The footprint is placed slightly behind the ghost and offset left/right
     * from the motion vector, then the side toggles so the fallback trail still
     * reads as a natural alternating run.
     */
    spawnDistanceFootprint(pos: vec3, moveDir: vec3): void {
        const prefab = this.footprintLeft ? this.leftPrefab : this.rightPrefab;
        if (!prefab) { return; }

        let flatMove = new vec3(moveDir.x, 0, moveDir.z);
        if (flatMove.length <= 0.001) {
            flatMove = new vec3(0, 0, 1);
        } else {
            flatMove = flatMove.normalize();
        }

        const footprint = prefab.instantiate(this.parentObject);
        footprint.name = GhostFootprints.footprintNamePrefix + (this.footprintLeft ? "L_" : "R_") + this.nextFootprintId++;
        const groundY = pos.y + this.groundYOffset;
        const behind = flatMove.uniformScale(-30);
        const right = new vec3(flatMove.z, 0, -flatMove.x).normalize();
        const offset = right.uniformScale(this.footprintLeft ? -10 : 10);
        const footprintPos = new vec3(pos.x + behind.x + offset.x, groundY, pos.z + behind.z + offset.z);
        footprint.getTransform().setWorldPosition(footprintPos);
        footprint.getTransform().setWorldScale(new vec3(this.initialFootprintScale, this.initialFootprintScale, this.initialFootprintScale));

        this.addFootprint(footprint, footprintPos);
        this.footprintLeft = !this.footprintLeft;
    }

    /**
     * Reports whether the ghost has moved far enough to place another fallback
     * footprint. Step-detected playback bypasses this because those frames are
     * driven by actual foot contacts instead of distance traveled.
     */
    shouldSpawnDistanceFootprint(currentPos: vec3): boolean {
        return currentPos.sub(this.lastFootprintPos).length >= this.footprintSpacing;
    }

    /**
     * Clears the current trail and seeds the distance fallback from the ghost's
     * current position. Resetting the alternating foot to left gives every new
     * replay a deterministic first fallback footprint.
     */
    reset(startPos: vec3): void {
        this.destroyAll();
        this.lastFootprintPos = new vec3(startPos.x, startPos.y, startPos.z);
        this.footprintLeft = true;
    }

    /**
     * Updates footprint presentation over time. New footprints scale in with a
     * quick eased pop, older footprints fade their material alpha after five
     * seconds, and fully expired footprints are destroyed to keep the active
     * scene-object count bounded during long playback sessions.
     */
    public updateFade(currentTime: number): void {
        for (let i = this.footprints.length - 1; i >= 0; i--) {
            const footprint = this.footprints[i];
            const age = currentTime - this.footprintSpawnTimes[i];

            if (this.newFootprints.indexOf(footprint) >= 0) {
                if (age < this.scaleInDuration) {
                    const scalePercent = this.clamp01(age / this.scaleInDuration);
                    const easedPercent = this.easeOutBack(scalePercent);
                    const scale = this.lerp(this.initialFootprintScale, this.fullFootprintScale, easedPercent);
                    footprint.getTransform().setWorldScale(new vec3(scale, scale, scale));
                } else {
                    footprint.getTransform().setWorldScale(new vec3(this.fullFootprintScale, this.fullFootprintScale, this.fullFootprintScale));
                    this.removeNewFootprint(footprint);
                }
            }

            if (age > this.fadeStartAge) {
                const fadePercent = this.clamp01((age - this.fadeStartAge) / this.fadeDuration);
                const alpha = 1 - fadePercent;
                this.trySetFootprintAlpha(footprint, alpha);
            }

            if (age > this.footprintLifetime) {
                this.removeFootprintAt(i);
            }
        }
    }

    /**
     * Destroys every known footprint and also scans direct children for stale
     * objects with the generated prefix. The child sweep is important after Lens
     * script reloads because scene objects can survive even when this class's
     * arrays have been rebuilt.
     */
    destroyAll(): void {
        const toDestroy = this.footprints.slice();
        this.collectFootprintChildren(toDestroy);
        for (let i = 0; i < toDestroy.length; i++) {
            this.safeDestroy(toDestroy[i]);
        }
        this.footprints = [];
        this.footprintSpawnTimes = [];
        this.newFootprints = [];
    }

    /**
     * Registers a newly spawned footprint in every tracking structure. This is
     * where lifetime, fade, and scale-in state begins, and it also enforces the
     * maximum footprint cap by removing the oldest tracked object first.
     */
    private addFootprint(footprint: SceneObject, pos: vec3): void {
        this.footprints.push(footprint);
        this.footprintSpawnTimes.push(getTime());
        this.newFootprints.push(footprint);
        this.lastFootprintPos = pos;
        if (this.footprints.length > this.maxFootprints) {
            this.removeFootprintAt(0);
        }
    }

    /**
     * Adds direct child scene objects with the footprint prefix to the provided
     * destruction list. The prefix keeps cleanup focused on objects this class
     * generated while still catching objects missing from the live arrays.
     */
    private collectFootprintChildren(out: SceneObject[]): void {
        for (let i = 0; i < this.parentObject.getChildrenCount(); i++) {
            const child = this.parentObject.getChild(i);
            if (this.isFootprintObject(child) && out.indexOf(child) < 0) {
                out.push(child);
            }
        }
    }

    /**
     * Identifies generated footprint scene objects by their reserved name prefix.
     * Using a prefix avoids accidentally destroying unrelated objects whose names
     * merely contain the word "footprint".
     */
    private isFootprintObject(obj: SceneObject): boolean {
        const name = obj.name || "";
        return name.indexOf(GhostFootprints.footprintNamePrefix) === 0;
    }

    /**
     * Removes a tracked footprint from the scene and every parallel bookkeeping
     * array. Centralizing this keeps spawn times, active objects, and scale-in
     * state aligned no matter whether removal comes from expiry or the max cap.
     */
    private removeFootprintAt(index: number): void {
        const footprint = this.footprints[index];
        this.footprints.splice(index, 1);
        this.footprintSpawnTimes.splice(index, 1);
        this.removeNewFootprint(footprint);
        if (footprint) { this.safeDestroy(footprint); }
    }

    /**
     * Removes a footprint from the scale-in list once it has reached full size
     * or has been destroyed. The list is small, so a simple index lookup keeps
     * the code clear and avoids extra per-object metadata.
     */
    private removeNewFootprint(footprint: SceneObject): void {
        const index = this.newFootprints.indexOf(footprint);
        if (index >= 0) {
            this.newFootprints.splice(index, 1);
        }
    }

    /**
     * Attempts to fade the footprint's material alpha without assuming every
     * prefab has the same visual component or material layout. MeshVisual is
     * checked first because that is the generic path; RenderMeshVisual is also
     * checked because the current disc prefabs use that concrete component.
     */
    private trySetFootprintAlpha(footprint: SceneObject, alpha: number): void {
        try {
            let visual = footprint.getComponent("Component.MeshVisual") as any;
            if (!visual) {
                visual = footprint.getComponent("Component.RenderMeshVisual") as any;
            }
            if (!visual || !visual.mainMaterial || !visual.mainMaterial.mainPass) { return; }

            const color = visual.mainMaterial.mainPass.baseColor;
            const red = color ? color.x : 1;
            const green = color ? color.y : 1;
            const blue = color ? color.z : 1;
            visual.mainMaterial.mainPass.baseColor = new vec4(red, green, blue, alpha);
        } catch (e) {
            // Missing or incompatible visuals should not stop trail cleanup.
        }
    }

    /**
     * Clamps animation percentages into the normalized 0..1 range. The fade and
     * scale calculations both depend on this to avoid overshooting at low frame
     * rates or after a paused preview resumes.
     */
    private clamp01(value: number): number {
        return Math.max(0, Math.min(1, value));
    }

    /**
     * Linearly interpolates between two scalar values. Footprint scale is uniform
     * on every axis, so a scalar helper keeps the vector construction readable.
     */
    private lerp(from: number, to: number, percent: number): number {
        return from + (to - from) * percent;
    }

    /**
     * Provides the quick overshooting "pop" used by newly spawned footprints.
     * The overshoot makes the trail feel responsive without needing a separate
     * animation asset on the footprint prefabs.
     */
    private easeOutBack(percent: number): number {
        const overshoot = 1.70158;
        const shifted = percent - 1;
        return 1 + (overshoot + 1) * shifted * shifted * shifted + overshoot * shifted * shifted;
    }

    /**
     * Destroys a scene object while protecting the replay loop from Lens runtime
     * exceptions. Destroy can fail during reloads or duplicate cleanup attempts,
     * so errors are logged instead of breaking playback.
     */
    private safeDestroy(obj: SceneObject): void {
        try {
            obj.destroy();
        } catch (e) {
            print("GhostFootprints: destroy failed for " + obj.name + ": " + e);
        }
    }
}
