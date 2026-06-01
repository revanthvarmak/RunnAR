export class GhostAvatar {
    private readonly runClipName: string = "run";
    private readonly walkClipName: string = "walk";
    private readonly victoryClipName: string = 'Victory';
    private readonly defeatClipName: string = 'Defeat';
    private readonly baseRunSpeed: number = 150;
    // Toggle from setRaceExpression when gapCm > 30 (ghost is losing). Causes the body
    // to play the slower 'walk' clip (if available) or — fallback — to play 'run' at
    // 0.55× speed so the ghost visually looks tired/defeated while still moving.
    // Combined with the Sad face, this sells "ghost is losing badly" without needing
    // a dedicated mixamo defeat-run clip.
    private bodyTired: boolean = false;
    // Tracks which clip name is currently playing so we only call swapBodyClip() on
    // actual state changes, not every frame.
    private activeBodyClipName: string = "";

    // --- Bitmoji Constants ---
    private readonly BITMOJI_DEFAULT_HEIGHT: number = 175;
    private userHeight: number = 170;
    public getUserHeight(): number { return this.userHeight; }
    private bitmojiScale: number = 1.0;
    private measuredScale: number = 1.0;
    private bitmojiBaseMinY: number = 0.0;
    private bitmojiBaseMaxY: number = 175.0;
    private hasMeasuredBitmojiBounds: boolean = false;
    private groundOffset: vec3 = new vec3(0, -170, 0);
    // Visible foot mesh extends ~5-8cm below the lowest foot bone in typical Bitmoji rigs.
    // findYBounds samples bones, not mesh vertices, so without this lift the toes sink
    // through the floor. Raising the avatar by this constant puts the visible sole on
    // the floor instead of the foot bone.
    private readonly visibleFootBelowBoneCm: number = 7;

    private animPlayer: AnimationPlayer | null = null;
    private hipsBone: SceneObject | null = null;
    private hipsRestX: number = 0;
    private hipsRestY: number = 0;
    private hipsRestZ: number = 0;
    private lockHipsThisFrame: boolean = false;
    private spineBone: SceneObject | null = null;
    private spineRestRot: quat = quat.quatIdentity();
    private leftFootBone: SceneObject | null = null;
    private rightFootBone: SceneObject | null = null;
    private smoothLeanForward: number = 0;
    private smoothLeanLateral: number = 0;
    private prevMoveDir: vec3 = new vec3(0, 0, 1);

    private bitmojiActive: boolean = false;
    private bitmojiChecked: boolean = false;
    private bitmojiLoader: SceneObject | null = null;
    private ghostRoot: SceneObject;
    private speedLogCount: number = 0;
    private groundingLogCount: number = 0;

    private pendingBitmojiAnim: boolean = false;
    private pendingFrameSkip: number = 0;
    private bitmojiJointNaming: string = "unknown";
    private resultAnimationActive: boolean = false;
    private resultLockedWorldPos: vec3 | null = null;
    private resultLockedWorldRot: quat | null = null;
    private resultGroundY: number = 0;
    private resultGroundingLogCount: number = 0;

    // Bitmoji 3D remaps native downloaded joint names to Mixamo-style names
    // when mixamoAnimation=true. The packaged run clip still targets native
    // names, while result clips target Mixamo names, so we switch before play.
    private readonly bitmojiToMixamoJointName: {[key: string]: string} = {
        "ROOT": "Hips",
        "C_spine0001_bind_JNT": "Spine",
        "C_spine0003_bind_JNT": "Spine1",
        "C_neck0001_bind_JNT": "Neck",
        "C_head_bind_JNT": "Head",
        "R_clavicle_bind_JNT": "RightShoulder",
        "R_armUpper0001_bind_JNT": "RightArm",
        "R_armLower0001_bind_JNT": "RightForeArm",
        "R_hand0001_bind_JNT": "RightHand",
        "L_clavicle_bind_JNT": "LeftShoulder",
        "L_armUpper0001_bind_JNT": "LeftArm",
        "L_armLower0001_bind_JNT": "LeftForeArm",
        "L_hand0001_bind_JNT": "LeftHand",
        "L_legUpper0001_bind_JNT": "LeftUpLeg",
        "L_legLower0001_bind_JNT": "LeftLeg",
        "L_foot0001_bind_JNT": "LeftFoot",
        "L_foot0002_bind_JNT": "LeftToeBase",
        "R_legUpper0001_bind_JNT": "RightUpLeg",
        "R_legLower0001_bind_JNT": "RightLeg",
        "R_foot0001_bind_JNT": "RightFoot",
        "R_foot0002_bind_JNT": "RightToeBase",
    };

    private readonly mixamoToBitmojiJointName: {[key: string]: string} = {
        "Hips": "ROOT",
        "Spine": "C_spine0001_bind_JNT",
        "Spine1": "C_spine0003_bind_JNT",
        "Neck": "C_neck0001_bind_JNT",
        "Head": "C_head_bind_JNT",
        "RightShoulder": "R_clavicle_bind_JNT",
        "RightArm": "R_armUpper0001_bind_JNT",
        "RightForeArm": "R_armLower0001_bind_JNT",
        "RightHand": "R_hand0001_bind_JNT",
        "LeftShoulder": "L_clavicle_bind_JNT",
        "LeftArm": "L_armUpper0001_bind_JNT",
        "LeftForeArm": "L_armLower0001_bind_JNT",
        "LeftHand": "L_hand0001_bind_JNT",
        "LeftUpLeg": "L_legUpper0001_bind_JNT",
        "LeftLeg": "L_legLower0001_bind_JNT",
        "LeftFoot": "L_foot0001_bind_JNT",
        "LeftToeBase": "L_foot0002_bind_JNT",
        "RightUpLeg": "R_legUpper0001_bind_JNT",
        "RightLeg": "R_legLower0001_bind_JNT",
        "RightFoot": "R_foot0001_bind_JNT",
        "RightToeBase": "R_foot0002_bind_JNT",
    };

    private cameraObject: SceneObject | null = null;
    private heightDetected: boolean = false;
    // Auto-detect requires the user to actually be standing with stable tracking.
    // We sample camY for `heightSampleFrames` frames and lock in the MAX value seen,
    // because (a) early tracking frames can return partial / low Y, and (b) the user
    // may glance down briefly. Taking the max over a short window picks up the true
    // standing eye height while ignoring transient dips.
    private heightSampleCount: number = 0;
    private heightSampleMax: number = 0;
    private readonly heightSampleFrames: number = 90; // ~3s at 30fps
    // Minimum eye height to even consider sampling (cm). Below this we treat the camera
    // as still calibrating or the user as crouched/seated and skip the sample.
    private readonly heightSampleMin: number = 130;

    // ═══ FACE EXPRESSION STATE ═══
    // BitmojiFaceAnimator is a @component that lives on the Bitmoji SceneObject.
    // It exposes setState(stateName, transitionDuration) for face-only animation blending.
    // Available states: Idle, Amused, Angry, Confused, Crying, Curious, Happy, Laughing, Sad, Scared.
    // The face animations are joint-masked to exclude body bones, so they layer cleanly on top
    // of the running body animation without interfering.
    private faceAnimator: any = null;
    private faceAnimatorSearched: boolean = false;
    // Track the current face state to avoid redundant setState calls every frame,
    // which would restart the blend transition and cause visual stuttering.
    private currentFaceState: string = "Idle";
    // Bitmoji face emotes are one-shot — they play once and return to neutral, so
    // a "Sad" or "Crying" state stops being visible after ~1.5s even though we still
    // want it. tickFaceLoop re-triggers these expressive states every N seconds.
    private faceStateAppliedTime: number = 0;
    private static readonly FACE_LOOP_INTERVAL_SECONDS: number = 1.5;

    // ═══ LOOK-BACK BEHAVIOR STATE ═══
    // When the ghost is far ahead of the user, the ghost periodically looks back over its shoulder
    // to taunt the user. This creates a fun competitive feel.
    // We use an intermittent pattern: 2 seconds looking back, 3 seconds facing forward.
    private lookBackEnabled: boolean = false;
    private lookBackTimer: number = 0;
    // true = currently looking back, false = facing forward in the cycle
    private lookBackActive: boolean = false;
    // Duration of the look-back phase (seconds)
    private readonly LOOK_BACK_ON_DURATION: number = 2.0;
    // Duration of the forward-facing phase between look-backs (seconds)
    private readonly LOOK_BACK_OFF_DURATION: number = 3.0;
    // Smooth interpolation factor for the neck/spine2 rotation (0 = no rotation, 1 = full look-back)
    private lookBackBlend: number = 0;
    // The bone we rotate for the look-back effect. We search for "Neck" or "Spine2" in the skeleton.
    private neckBone: SceneObject | null = null;
    private neckBoneParent: SceneObject | null = null;
    private neckRestRot: quat = quat.quatIdentity();
    // Maximum look-back yaw in degrees. 150 degrees gives a real over-shoulder glance.
    // Look-back angle: how far the ghost turns its head to look over its shoulder.
    // Mixamo neck bone local axes may differ from world axes.
    // We try Y-axis rotation (yaw) for a head turn. If this still looks wrong,
    // the neck bone's local Y might be along the spine, requiring Z-axis rotation instead.
    // 180 degrees is intentionally extreme for device testing.
    private readonly LOOK_BACK_ANGLE_DEG: number = 145; // TEST: full 180 for visual check, reduce later

    constructor(private readonly ghostAvatar: SceneObject, bitmojiLoaderRef?: SceneObject, cameraObj?: SceneObject) {
        this.ghostRoot = ghostAvatar.getParent()!;
        this.cameraObject = cameraObj || null;
        if (bitmojiLoaderRef) {
            this.bitmojiLoader = bitmojiLoaderRef;
            print("GhostAvatar: BitmojiLoader passed directly");
        }
    }

    setup(): void {
        // Calculate scale and offset
        this.bitmojiScale = this.userHeight / this.BITMOJI_DEFAULT_HEIGHT;
        this.measuredScale = this.bitmojiScale;
        this.applyFallbackGrounding("setup");
        print("GhostAvatar: scale=" + this.bitmojiScale.toFixed(2) + " offset=" + this.groundOffset.y.toFixed(1));

        try {
            this.animPlayer = this.ghostAvatar.getComponent("Component.AnimationPlayer") as AnimationPlayer;
            if (this.animPlayer) {
                print("GhostAvatar: AnimationPlayer found");
                try { this.animPlayer.removeClip("Take 001"); } catch (_e) {}
            }
        } catch (e) {}

        try {
            if (this.ghostAvatar.getChildrenCount() > 0) {
                this.hipsBone = this.ghostAvatar.getChild(0);
                const hp = this.hipsBone.getTransform().getLocalPosition();
                this.hipsRestX = hp.x;
                this.hipsRestY = hp.y;
                this.hipsRestZ = hp.z;
                this.spineBone = this.findBone(this.hipsBone, "Spine");
                if (this.spineBone) {
                    this.spineRestRot = this.spineBone.getTransform().getLocalRotation();
                }
                this.leftFootBone = this.findBone(this.hipsBone, "LeftFoot");
                this.rightFootBone = this.findBone(this.hipsBone, "RightFoot");
            }
        } catch (e) {}

        this.ghostAvatar.enabled = false;
        print("GhostAvatar: ready");
    }

    public setFaceAnimatorOverride(comp: any): void {
        const animator = this.resolveFaceAnimator(comp);
        if (animator) {
            this.faceAnimator = animator;
            this.faceAnimatorSearched = true;
            print("GhostAvatar: BitmojiFaceAnimator override wired");
        } else {
            print("GhostAvatar: face animator override did not expose setState/getState");
        }
    }

    private checkBitmoji(): void {
        if (this.bitmojiChecked || !this.bitmojiLoader) { return; }

        print("GhostAvatar: subscribing to BitmojiLoader onDownloaded...");
        const scripts = this.bitmojiLoader.getComponents("Component.ScriptComponent");
        for (let i = 0; i < scripts.length; i++) {
            const s = scripts[i] as any;
            if (s.onDownloaded) {
                s.onDownloaded.add(this.onBitmojiDownloaded.bind(this));
                print("GhostAvatar: subscribed to onDownloaded");

                // Check if already downloaded
                for (let j = 0; j < this.bitmojiLoader!.getChildrenCount(); j++) {
                    const ch = this.bitmojiLoader!.getChild(j);
                    if (ch.name !== "Loader" && ch.getChildrenCount() > 2) {
                        print("GhostAvatar: already downloaded, triggering now");
                        this.onBitmojiDownloaded(ch);
                        break;
                    }
                }
                this.bitmojiChecked = true;
                return;
            }
        }
    }

    private onBitmojiDownloaded(avatar: SceneObject): void {
        print("GhostAvatar: Bitmoji onDownloaded event fired!");
        this.bitmojiActive = true;
        this.bitmojiJointNaming = "mixamo";
        this.ghostAvatar.enabled = false;

        // Hide immediately — only show during playback via setVisible
        if (this.bitmojiLoader) {
            this.bitmojiLoader.enabled = false;
        }

        // Measure actual Bitmoji height then scale to user height
        this.measureAndScaleBitmoji();
        
        // Set flag to apply animation next frame in lateUpdate
        this.pendingBitmojiAnim = true;
        this.pendingFrameSkip = 0;
    }

    private measureAndScaleBitmoji(): void {
        if (!this.bitmojiLoader) { return; }
        if (this.resultAnimationActive) {
            // Result clips require Mixamo joint names. Renaming joints changes the
            // measured bounds on some LS versions, so keep the last racing groundOffset.
            return;
        }
        const loaderT = this.bitmojiLoader.getTransform();
        const currentScale = loaderT.getLocalScale().y;
        const rootWorldY = loaderT.getWorldPosition().y;

        // Find the bounding box by searching for the highest and lowest bone/mesh positions
        let minY = 999999;
        let maxY = -999999;
        this.findYBounds(this.bitmojiLoader, minY, maxY, (lo, hi) => { minY = lo; maxY = hi; });
        const renderedMinY = minY - rootWorldY;
        const renderedMaxY = maxY - rootWorldY;
        const renderedHeight = renderedMaxY - renderedMinY;
        if (renderedHeight > 1 && Math.abs(currentScale) > 0.0001) {
            const tentativeBaseMinY = renderedMinY / currentScale;
            const tentativeBaseMaxY = renderedMaxY / currentScale;
            const authoredHeight = tentativeBaseMaxY - tentativeBaseMinY;

            // Sanity-check the measurement. findYBounds walks every bone in the rig,
            // so hair / equipment / IK joints that extend beyond the visible mesh can
            // inflate authoredHeight and produce a tiny scale (e.g. a 350cm bone span
            // gives scale=0.49 = ghost half size). Real Bitmoji 3D models are 150-200cm
            // tall in authored space — anything outside [100, 300] is bone noise, not
            // mesh, so we keep the default scale instead of shrinking the avatar.
            if (authoredHeight < 100 || authoredHeight > 300) {
                this.measuredScale = this.userHeight / this.BITMOJI_DEFAULT_HEIGHT;
                this.applyBitmojiScale("measure-sanity-fallback");
                this.applyFallbackGrounding("measure-sanity-fallback");
                print(
                    "GhostAvatar: bone bounds out of range (authoredHeight=" +
                    authoredHeight.toFixed(1) + "cm), falling back to default scale=" +
                    this.measuredScale.toFixed(3)
                );
                return;
            }

            this.bitmojiBaseMinY = tentativeBaseMinY;
            this.bitmojiBaseMaxY = tentativeBaseMaxY;
            this.hasMeasuredBitmojiBounds = true;

            // Convert the measured rendered bounds back to authored space, then solve for the
            // absolute scale that makes the avatar match the user's height.
            const scale = this.userHeight / authoredHeight;
            this.measuredScale = scale;
            this.applyBitmojiScale("measure");
            this.applyMeasuredGrounding("measure");
            print(
                "GhostAvatar: Bitmoji authoredHeight=" + authoredHeight.toFixed(1) +
                "cm renderedHeight=" + renderedHeight.toFixed(1) +
                "cm target=" + this.userHeight.toFixed(1) +
                "cm scale=" + scale.toFixed(3)
            );
        } else {
            if (!this.hasMeasuredBitmojiBounds) {
                this.measuredScale = this.bitmojiScale;
                this.applyBitmojiScale("measure-fallback");
                this.applyFallbackGrounding("measure-fallback");
            } else {
                this.applyBitmojiScale("measure-reuse");
                this.applyMeasuredGrounding("measure-reuse");
            }
            print(
                "GhostAvatar: could not measure Bitmoji height (renderedHeight=" + renderedHeight.toFixed(1) +
                ", currentScale=" + currentScale.toFixed(3) + "), using cached grounding"
            );
        }
    }

    private applyFallbackGrounding(reason: string): void {
        this.groundOffset = new vec3(0, -this.userHeight + this.visibleFootBelowBoneCm, 0);
        print(
            "GhostAvatar: " + reason +
            " fallback groundOffset=" + this.groundOffset.y.toFixed(1) +
            " userHeight=" + this.userHeight.toFixed(1)
        );
    }

    private applyMeasuredGrounding(reason: string): void {
        if (!this.hasMeasuredBitmojiBounds) {
            this.applyFallbackGrounding(reason + "-no-bounds");
            return;
        }

        const topToRoot = this.bitmojiBaseMaxY * this.measuredScale;
        const bottomToRoot = this.bitmojiBaseMinY * this.measuredScale;
        this.groundOffset = new vec3(0, -topToRoot + this.visibleFootBelowBoneCm, 0);
        print(
            "GhostAvatar: " + reason +
            " groundOffset=" + this.groundOffset.y.toFixed(1) +
            " topToRoot=" + topToRoot.toFixed(1) +
            " bottomToRoot=" + bottomToRoot.toFixed(1)
        );
    }

    private findYBounds(obj: SceneObject, minY: number, maxY: number, callback: (lo: number, hi: number) => void): void {
        try {
            const y = obj.getTransform().getWorldPosition().y;
            if (y < minY) { minY = y; }
            if (y > maxY) { maxY = y; }
        } catch (e) {}
        for (let i = 0; i < obj.getChildrenCount(); i++) {
            this.findYBounds(obj.getChild(i), minY, maxY, (lo, hi) => { minY = lo; maxY = hi; });
        }
        callback(minY, maxY);
    }

    private applyBitmojiAnimation(): void {
        // Wait 3 frames for bone remapping and internal component updates to complete
        this.pendingFrameSkip++;
        if (this.pendingFrameSkip < 10) { return; }
        this.pendingBitmojiAnim = false;

        print("GhostAvatar: applying animation to Bitmoji (frame " + this.pendingFrameSkip + ")");
        try {
            const blAnim = this.bitmojiLoader!.getComponent("Component.AnimationPlayer") as AnimationPlayer;
            if (blAnim) {
                this.animPlayer = blAnim;

                // Cache components and bones while Bitmoji 3D's Mixamo names are intact.
                // The run clip targets native downloaded joint names, so we switch only
                // after grabbing references that need "Neck"/"Spine2" names.
                this.discoverFaceAnimator();
                this.discoverNeckBone();
                this.ensureNativeRunJointNames();

                // Reset the run clip after renaming so AnimationPlayer re-binds to
                // the native Bitmoji joint names used by run.animationAsset.
                if (blAnim.getClip(this.runClipName)) {
                    blAnim.stopClip(this.runClipName);
                    blAnim.playClip(this.runClipName);

                    const clip = blAnim.getClip(this.runClipName);
                    if (clip) {
                        clip.playbackSpeed = 1;
                        // clip looping handled by AnimationPlayer playbackMode
                        print("GhostAvatar: Bitmoji animation PLAYING, clip='" + this.runClipName + "' duration=" + clip.duration.toFixed(2));
                    }
                } else {
                    print("GhostAvatar: clip '" + this.runClipName + "' NOT FOUND in AnimationPlayer. Ensure it's added to the Clips list.");
                }
            } else {
                print("GhostAvatar: no AnimationPlayer found on bitmojiLoader object");
            }
        } catch (e) {
            print("GhostAvatar: Bitmoji play error: " + e);
        }
    }

    // ═══ FACE EXPRESSION METHODS ═══

    /**
     * Search the Bitmoji SceneObject hierarchy for a BitmojiFaceAnimator component.
     * This component is a Lens Studio @component that must be added in the scene panel.
     * It provides setState(stateName, transitionDuration) for smooth face expression transitions.
     * The search is done once and cached — if the component isn't found, face expressions
     * degrade gracefully to no-ops with a warning log.
     */
    private discoverFaceAnimator(): void {
        if (this.faceAnimatorSearched) { return; }
        this.faceAnimatorSearched = true;

        try {
            if (this.bitmojiLoader) {
                // The BitmojiFaceAnimator is typically on the bitmojiLoader SceneObject itself
                // or on one of its children (the downloaded avatar subtree).
                const localFound = this.findFaceAnimatorRecursive(this.bitmojiLoader);
                if (localFound) {
                    this.faceAnimator = localFound;
                    print("GhostAvatar: BitmojiFaceAnimator FOUND in bitmojiLoader hierarchy");
                    return;
                }
            }

            // Some scenes keep BitmojiFaceAnimator as a sibling SceneObject. If the
            // local search fails, walk to the scene root and scan the whole tree.
            const sceneRoot = this.getSceneRoot(this.bitmojiLoader || this.ghostAvatar);
            const sceneFound = sceneRoot ? this.findFaceAnimatorRecursive(sceneRoot) : null;
            if (sceneFound) {
                this.faceAnimator = sceneFound;
                print("GhostAvatar: BitmojiFaceAnimator FOUND in scene hierarchy");
                return;
            }

            print("GhostAvatar: WARNING — BitmojiFaceAnimator NOT found. Face expressions will be disabled. " +
                "To enable: add 'Bitmoji Face Animator' component to the Bitmoji SceneObject in Lens Studio.");
        } catch (e) {
            print("GhostAvatar: face animator search error: " + e);
        }
    }

    private resolveFaceAnimator(candidate: any): any | null {
        if (!candidate) { return null; }
        if (this.isFaceAnimator(candidate)) { return candidate; }

        try {
            if (typeof candidate.getComponents === "function") {
                return this.findFaceAnimatorRecursive(candidate as SceneObject);
            }
        } catch (_e) {}

        return null;
    }

    private isFaceAnimator(candidate: any): boolean {
        return !!candidate &&
            typeof candidate.setState === "function" &&
            typeof candidate.getState === "function";
    }

    /**
     * Recursively search a SceneObject and its children for a script component that looks like
     * BitmojiFaceAnimator (duck-typing: has setState and getState methods).
     */
    private findFaceAnimatorRecursive(obj: SceneObject): any | null {
        try {
            const scripts = obj.getComponents("Component.ScriptComponent");
            for (let i = 0; i < scripts.length; i++) {
                const s = scripts[i] as any;
                if (this.isFaceAnimator(s)) {
                    return s;
                }
            }
        } catch (_e) {}

        for (let i = 0; i < obj.getChildrenCount(); i++) {
            const child = obj.getChild(i);
            const found = this.findFaceAnimatorRecursive(child);
            if (found) { return found; }
        }
        return null;
    }

    private getSceneRoot(start: SceneObject): SceneObject | null {
        let root: SceneObject | null = start;
        try {
            while (root) {
                const rootAny = root as any;
                if (typeof rootAny.getParent !== "function") { break; }
                const parent = rootAny.getParent() as SceneObject | null;
                if (!parent) { break; }
                root = parent;
            }
        } catch (_e) {}
        return root;
    }

    /**
     * Set a face expression state on the Bitmoji Face Animator.
     * Available states: Idle, Amused, Angry, Confused, Crying, Curious, Happy, Laughing, Sad, Scared.
     *
     * This method is safe to call even if the Face Animator is not present — it will no-op gracefully.
     * It also tracks the current state to avoid redundant calls that would restart the blend transition.
     *
     * @param state - One of the BitmojiFaceAnimator.AnimationState values
     * @param transition - Blend transition duration in seconds (default 0.4)
     */
    setFaceState(state: string, transition: number = 0.4): void {
        // Skip if the requested state is already active — calling setState repeatedly
        // would restart the blend each frame, causing visual stuttering.
        if (state === this.currentFaceState) { return; }

        if (!this.faceAnimator) {
            // Face Animator not available — degrade silently.
            return;
        }

        try {
            this.faceAnimator.setState(state, transition);
            this.currentFaceState = state;
            this.faceStateAppliedTime = getTime();
            print("GhostAvatar: face state -> " + state);
            print("GhostAvatar: face expression -> " + state + " (transition=" + transition.toFixed(1) + "s)");
        } catch (e) {
            print("GhostAvatar: face setState error: " + e);
        }
    }

    // Re-apply long-running emotional states (Sad / Crying) periodically. Bitmoji face
    // emotes are one-shot animations — they play once and the face returns to neutral
    // after ~1.5s, even though logically we still want the character to look sad.
    // Called every frame from GhostRunner; cheap when no re-apply is due.
    tickFaceLoop(): void {
        if (!this.faceAnimator) { return; }
        // Only the persistent emotional states need re-triggering. Laughing has its
        // own re-trigger via the look-back cycle in setLookBack/tickLookBack.
        if (this.currentFaceState !== "Sad" && this.currentFaceState !== "Crying") { return; }
        if (getTime() - this.faceStateAppliedTime < GhostAvatar.FACE_LOOP_INTERVAL_SECONDS) { return; }
        try {
            // Use a short blend (0.15s) so the re-trigger is imperceptible. Full 0.4s
            // transition would over-blend and prevent the emote from reaching full
            // expression before the next re-trigger.
            this.faceAnimator.setState(this.currentFaceState, 0.15);
            this.faceStateAppliedTime = getTime();
        } catch (e) {}
    }

    /**
     * Set the appropriate face expression based on the race gap.
     * Called every frame from GhostRunner.updatePlaybackState().
     *
     * Gap logic (gapCm = user distance - ghost distance along route):
     *   - look-back turn active: Ghost laughs
     *   - gapCm > 30 (user is ahead): Ghost is losing -> Sad
     *   - Otherwise: Neutral race or ghost ahead -> Idle
     *
     * @param gapCm - Distance gap in centimeters (positive = user ahead, negative = ghost ahead)
     */
    setRaceExpression(gapCm: number): void {
        if (this.lookBackEnabled && this.lookBackActive) {
            this.setFaceState("Laughing");
            this.setBodyTired(false);
            return;
        }
        if (gapCm > 30) {
            this.setFaceState("Sad");
            this.setBodyTired(true);
        } else {
            this.setFaceState("Idle");
            this.setBodyTired(false);
        }
    }

    // Swap the active body clip when ghost transitions in/out of "losing badly" state.
    // Tries 'walk' first (slow, organic, looks tired); falls back to 'run' at 0.55×
    // speed if walk isn't in the AnimationPlayer. Idempotent — early returns when
    // already in the requested state.
    private setBodyTired(tired: boolean): void {
        if (this.bodyTired === tired) { return; }
        this.bodyTired = tired;
        this.swapBodyClip();
    }

    private swapBodyClip(): void {
        if (!this.animPlayer) { return; }
        // Pick target clip. When tired, prefer 'walk' for a different body posture.
        let target = this.runClipName;
        if (this.bodyTired) {
            try {
                if (this.animPlayer.getClip(this.walkClipName)) {
                    target = this.walkClipName;
                }
            } catch (e) {}
        }
        if (target === this.activeBodyClipName) { return; }
        try {
            if (this.activeBodyClipName && this.activeBodyClipName !== target) {
                try { this.animPlayer.stopClip(this.activeBodyClipName); } catch (_e) {}
            }
            this.animPlayer.playClip(target);
            this.activeBodyClipName = target;
            print("GhostAvatar: body clip -> " + target + (this.bodyTired ? " (tired)" : ""));
        } catch (e) {
            print("GhostAvatar: swapBodyClip failed: " + e);
        }
    }

    /**
     * Set the face expression for the race results screen.
     * Called once from GhostRunner.finishRace().
     *
     * @param isWin - true if the user won (ghost lost), false if user lost (ghost won)
     */
    setResultExpression(isWin: boolean): void {
        if (isWin) {
            // User won the race — ghost is defeated, show Crying face.
            // (From the ghost's perspective, it lost.)
            this.setFaceState("Crying", 0.3);
        } else {
            // User lost the race — ghost won, show Happy/triumphant face.
            this.setFaceState("Happy", 0.3);
        }
    }

    /**
     * Reset face expression to Idle. Called when stopping playback or transitioning states.
     */
    resetFaceExpression(): void {
        this.setFaceState("Idle", 0.2);
    }

    // ═══ LOOK-BACK BEHAVIOR ═══

    /**
     * Search the Bitmoji skeleton for the Neck bone (or Spine2 as fallback) for look-back rotation.
     * On a Mixamo-rigged Bitmoji, the bone hierarchy is:
     *   Hips > Spine > Spine1 > Spine2 > Neck > Head
     * We prefer Neck because rotating it gives a natural head-turn without moving the whole torso.
     */
    private discoverNeckBone(): void {
        if (!this.bitmojiLoader) { return; }

        try {
            // Search from the bitmojiLoader's children for the skeleton root
            for (let i = 0; i < this.bitmojiLoader.getChildrenCount(); i++) {
                const child = this.bitmojiLoader.getChild(i);
                // First try to find "Neck" — most natural for a head look-back
                const neck = this.findBone(child, "Neck");
                if (neck) {
                    this.neckBone = neck;
                    this.neckBoneParent = neck.getParent();
                    this.neckRestRot = neck.getTransform().getLocalRotation();
                    print("GhostAvatar: Neck bone found for look-back: '" + neck.name + "'");
                    return;
                }
                // Fallback to Spine2 if Neck is not found (less ideal but still works)
                const spine2 = this.findBone(child, "Spine2");
                if (spine2) {
                    this.neckBone = spine2;
                    this.neckBoneParent = spine2.getParent();
                    this.neckRestRot = spine2.getTransform().getLocalRotation();
                    print("GhostAvatar: Spine2 bone found for look-back (Neck not found): '" + spine2.name + "'");
                    return;
                }
            }
            print("GhostAvatar: no Neck or Spine2 bone found — look-back disabled");
        } catch (e) {
            print("GhostAvatar: neck bone search error: " + e);
        }
    }

    /**
     * Enable or disable the look-back behavior.
     * When enabled, the ghost intermittently turns its head to look back over its shoulder.
     * Pattern: 2 seconds looking back, 3 seconds facing forward, repeating.
     *
     * Called from GhostRunner.updatePlaybackState() based on the race gap.
     * The ghost only looks back when it is significantly ahead (gapCm > 100).
     *
     * @param enabled - true to start the look-back cycle, false to smoothly return to forward
     */
    setLookBack(enabled: boolean): void {
        if (enabled === this.lookBackEnabled) { return; }
        this.lookBackEnabled = enabled;

        if (enabled) {
            // Starting look-back cycle — begin with the "on" phase so the player sees it immediately
            this.lookBackActive = true;
            this.lookBackTimer = this.LOOK_BACK_ON_DURATION;
            print("GhostAvatar: look-back ENABLED");
        } else {
            // Stopping look-back — the blend will smoothly lerp back to 0 in lateUpdate
            this.lookBackActive = false;
            print("GhostAvatar: look-back DISABLED");
        }
    }

    /**
     * Update the look-back timer and blend factor. Called every frame from lateUpdate().
     * This handles the intermittent on/off cycle and smooth rotation interpolation.
     */
    private updateLookBack(dt: number): void {
        if (this.lookBackEnabled) {
            // Decrement the cycle timer
            this.lookBackTimer -= dt;
            if (this.lookBackTimer <= 0) {
                // Toggle between looking back and facing forward
                this.lookBackActive = !this.lookBackActive;
                this.lookBackTimer = this.lookBackActive
                    ? this.LOOK_BACK_ON_DURATION
                    : this.LOOK_BACK_OFF_DURATION;
            }
        }

        // Smoothly interpolate the blend factor toward the target (0 or 1).
        // Using a lerp rate of 0.08 per frame gives a ~0.4 second transition at 30fps,
        // which feels natural for a head turn — not snappy, not sluggish.
        const targetBlend = (this.lookBackEnabled && this.lookBackActive) ? 1.0 : 0.0;
        this.lookBackBlend += (targetBlend - this.lookBackBlend) * 0.08;

        if (this.neckBone && Math.abs(this.lookBackBlend) > 0.01) {
            const angleRad = this.LOOK_BACK_ANGLE_DEG * Math.PI / 180 * this.lookBackBlend;

            // WORLD-SPACE approach: compute a yaw rotation around WORLD Y axis,
            // then use setWorldRotation so the engine handles all parent transforms
            // (including the Hips_SSC_Mixamo 0.01-scale compensation node).
            // LEFT-multiply applies rotation in world space (not local).

            // Step 1: Reset to rest pose to get clean world rotation baseline
            this.neckBone.getTransform().setLocalRotation(this.neckRestRot);

            // Step 2: Read the rest-pose world rotation
            const restWorldRot = this.neckBone.getTransform().getWorldRotation();

            // Step 3: Compute desired world rotation = worldYaw * restWorldRot
            // LEFT multiply = world space. This produces a horizontal head turn
            // regardless of the bone's local axis orientation.
            const worldYaw = quat.angleAxis(angleRad, vec3.up());
            const desiredWorldRot = worldYaw.multiply(restWorldRot);

            // Step 4: Set world rotation - engine converts to correct local rotation
            this.neckBone.getTransform().setWorldRotation(desiredWorldRot);
        } else if (this.neckBone && Math.abs(this.lookBackBlend) <= 0.01 && this.lookBackBlend !== 0) {
            this.lookBackBlend = 0;
            this.neckBone.getTransform().setLocalRotation(this.neckRestRot);
        }
    }

    // ═══ VICTORY / DEFEAT BODY ANIMATIONS ═══
    // The race-end animations are authored as real Mixamo FBX clips and are expected
    // to be wired manually in Lens Studio's Inspector on the BitmojiLoader
    // AnimationPlayer:
    //   - "Victory Idle.fbx" as clip name "Victory"
    //   - "Defeat Idle.fbx" currently imported as clip name "Layer0"
    //
    // Runtime clip switching stays intentionally simple: we stop the looping run
    // clip, play the one-shot result clip, and layer the appropriate face state on
    // top. If a result clip has not been added in the Inspector yet, we keep the
    // experience usable by falling back to the face-only expression.

    /**
     * Play a victory/cheering body animation on the ghost.
     *
     * The ghost uses this when it wins the race. The body and face are controlled by
     * separate systems: AnimationPlayer handles the Mixamo skeleton clip, while
     * BitmojiFaceAnimator handles the face. That separation lets the Happy face
     * layer over the victory body motion without disturbing the clip.
     */
    playVictoryAnimation(): void {
        if (!this.animPlayer) {
            print("GhostAvatar: victory clip unavailable because AnimationPlayer is missing; using Happy face only.");
            this.setFaceState("Happy", 0.3);
            return;
        }

        let selectedVictoryClipName = this.victoryClipName;
        let victoryClip = this.animPlayer.getClip(selectedVictoryClipName);
        if (!victoryClip) {
            selectedVictoryClipName = 'victory';
            victoryClip = this.animPlayer.getClip(selectedVictoryClipName);
        }
        if (!victoryClip) {
            selectedVictoryClipName = 'Victory Idle';
            victoryClip = this.animPlayer.getClip(selectedVictoryClipName);
        }
        if (!victoryClip) {
            print("GhostAvatar: victory clip NOT FOUND in AnimationPlayer. Tried '" + this.victoryClipName + "', 'victory', and 'Victory Idle'. Using Happy face only.");
            this.setFaceState("Happy", 0.3);
            return;
        }

        try {
            this.lockResultGrounding("victory");
            this.resultAnimationActive = true;
            this.ensureMixamoResultJointNames();

            // Transition out of racing before playing the result pose. The run clip is
            // normally looping and speed-controlled by setAnimationSpeed(), so leaving
            // it active would keep driving the legs underneath the victory animation.
            try { this.animPlayer.stopClip(this.runClipName); } catch (_e) {}

            // Stop the opposite result clip as defensive cleanup. This keeps repeated
            // race-end transitions deterministic even if a previous state changed
            // quickly or Lens Studio left the one-shot clip active internally.
            try { this.animPlayer.stopClip(this.defeatClipName); } catch (_e) {}
            try { this.animPlayer.stopClip('defeat'); } catch (_e) {}
            try { this.animPlayer.stopClip('Defeat Idle'); } catch (_e) {}

            // Result animations are authored as idle celebration/defeat clips, so they
            // should play once at normal speed with full influence over the body.
            victoryClip.playbackMode = 0;
            victoryClip.weight = 1;
            victoryClip.playbackSpeed = 1;

            this.animPlayer.playClip(selectedVictoryClipName);
            this.setFaceState("Happy", 0.3);
        } catch (e) {
            print("GhostAvatar: playVictoryAnimation error: " + e);
            this.resultAnimationActive = false;
            this.clearResultGroundingLock();
            this.setFaceState("Happy", 0.3);
        }
    }

    /**
     * Play a defeated body animation on the ghost.
     *
     * The ghost uses this when the user wins the race. As with victory, we treat the
     * body clip and face expression as two coordinated layers: the Mixamo defeat
     * animation provides the body language, and the Crying face makes the result
     * read clearly on the Bitmoji.
     */
    playDefeatAnimation(): void {
        if (!this.animPlayer) {
            print("GhostAvatar: defeat clip unavailable because AnimationPlayer is missing; using Crying face only.");
            this.setFaceState("Crying", 0.3);
            return;
        }

        let selectedDefeatClipName = this.defeatClipName;
        let defeatClip = this.animPlayer.getClip(selectedDefeatClipName);
        if (!defeatClip) {
            selectedDefeatClipName = 'defeat';
            defeatClip = this.animPlayer.getClip(selectedDefeatClipName);
        }
        if (!defeatClip) {
            selectedDefeatClipName = 'Defeat Idle';
            defeatClip = this.animPlayer.getClip(selectedDefeatClipName);
        }
        if (!defeatClip) {
            selectedDefeatClipName = 'Layer0';
            defeatClip = this.animPlayer.getClip(selectedDefeatClipName);
        }
        if (!defeatClip) {
            print("GhostAvatar: defeat clip NOT FOUND in AnimationPlayer. Tried '" + this.defeatClipName + "', 'defeat', 'Defeat Idle', and 'Layer0'. Using Crying face only.");
            this.setFaceState("Crying", 0.3);
            try { this.animPlayer.stopClip(this.runClipName); } catch (_e) {}
            try { this.animPlayer.stopClip(this.victoryClipName); } catch (_e) {}
            try { this.animPlayer.stopClip('victory'); } catch (_e) {}
            try { this.animPlayer.stopClip('Victory Idle'); } catch (_e) {}
            return;
        }

        try {
            this.lockResultGrounding("defeat");
            this.resultAnimationActive = true;
            this.ensureMixamoResultJointNames();

            // Stop the looping racing animation before entering the loss pose. This
            // prevents the speed-controlled run clip from continuing to affect the
            // Bitmoji skeleton while the defeat clip is trying to pose it.
            try { this.animPlayer.stopClip(this.runClipName); } catch (_e) {}

            // Clear the opposite result clip for the same reason as victory: only one
            // result body animation should own the avatar at a time.
            try { this.animPlayer.stopClip(this.victoryClipName); } catch (_e) {}
            try { this.animPlayer.stopClip('victory'); } catch (_e) {}
            try { this.animPlayer.stopClip('Victory Idle'); } catch (_e) {}

            // The imported Mixamo defeat clip is a result animation, not a locomotion
            // loop. Force once/normal/full-weight playback so Inspector defaults do
            // not accidentally make it loop or blend weakly.
            defeatClip.playbackMode = 0;
            defeatClip.weight = 1;
            defeatClip.playbackSpeed = 1;

            this.animPlayer.playClip(selectedDefeatClipName);
            this.setFaceState("Crying", 0.3);
        } catch (e) {
            print("GhostAvatar: playDefeatAnimation error: " + e);
            this.resultAnimationActive = false;
            this.clearResultGroundingLock();
            this.setFaceState("Crying", 0.3);
        }
    }

    /**
     * Return the avatar to its normal racing animation state.
     *
     * Call this when leaving a race-end result state, such as moving back to the
     * menu or starting another race. It only touches body clips and the face state,
     * so look-back, lean, grounding, and speed control can continue to be managed by
     * their existing update paths.
     */
    restoreRunAnimation(): void {
        this.resultAnimationActive = false;
        this.clearResultGroundingLock();
        this.resetFaceExpression();

        if (!this.animPlayer) {
            print("GhostAvatar: cannot restore run animation because AnimationPlayer is missing.");
            return;
        }

        try {
            this.ensureNativeRunJointNames();

            // Stop any one-shot result animations first. stopClip() is safe even when
            // the clip is not currently playing, and using explicit names documents
            // the full set of clips this class owns.
            try { this.animPlayer.stopClip(this.victoryClipName); } catch (_e) {}
            try { this.animPlayer.stopClip('victory'); } catch (_e) {}
            try { this.animPlayer.stopClip('Victory Idle'); } catch (_e) {}
            try { this.animPlayer.stopClip(this.defeatClipName); } catch (_e) {}
            try { this.animPlayer.stopClip('defeat'); } catch (_e) {}
            try { this.animPlayer.stopClip('Defeat Idle'); } catch (_e) {}

            const runClip = this.animPlayer.getClip(this.runClipName);
            if (!runClip) {
                print("GhostAvatar: clip '" + this.runClipName + "' NOT FOUND in AnimationPlayer; cannot restore running body animation.");
                return;
            }

            // Keep the existing run behavior intact: playAnimation()/setAnimationSpeed()
            // own the run speed, so restoring just restarts the clip and leaves speed
            // updates to the normal racing loop.
            this.animPlayer.playClip(this.runClipName);
        } catch (e) {
            print("GhostAvatar: restoreRunAnimation error: " + e);
        }
    }

    setVisible(visible: boolean): void {
        this.checkBitmoji();
        if (this.bitmojiActive && this.bitmojiLoader) {
            this.ghostAvatar.enabled = false;
            this.bitmojiLoader.enabled = visible;
            // Re-apply scale in case Bitmoji3D reset the transform on re-enable
            if (visible) {
                if (!this.hasMeasuredBitmojiBounds) {
                    this.measureAndScaleBitmoji();
                } else {
                    this.applyBitmojiScale("setVisible-cached");
                    this.applyMeasuredGrounding("setVisible-cached");
                }
            }
        } else {
            this.ghostAvatar.enabled = visible;
            if (this.bitmojiLoader) { this.bitmojiLoader.enabled = false; }
        }
    }

    setAnimationSpeed(smoothSpeed: number): void {
        if (!this.animPlayer) { return; }
        let s = 0;
        if (smoothSpeed < 5) { s = 0; }
        else if (smoothSpeed < 80) { s = Math.max(0.3, smoothSpeed / this.baseRunSpeed); }
        else { s = Math.min(2.0, smoothSpeed / this.baseRunSpeed); }
        // When ghost is losing badly (bodyTired) AND we fell back to the run clip
        // (no walk clip available), drop animation speed to 0.55× of normal so the
        // run looks labored/tired. If a true walk clip is active, the slower base
        // tempo already sells the mood — no additional scaling needed.
        if (this.bodyTired && this.activeBodyClipName === this.runClipName) {
            s = s * 0.55;
        }
        try {
            // Apply playback speed to whichever clip is currently driving the body
            // (could be run or walk). Falls back to runClipName if no swap happened.
            const clipName = this.activeBodyClipName || this.runClipName;
            const clip = this.animPlayer.getClip(clipName);
            if (clip) {
                clip.playbackSpeed = s;
                this.speedLogCount++;
                if (this.speedLogCount <= 3 || this.speedLogCount % 60 === 0) {
                    print("GhostAvatar: speed=" + s.toFixed(2) + " ghost=" + smoothSpeed.toFixed(0) + " clip=" + clipName + " bitmoji=" + this.bitmojiActive);
                }
            }
        } catch (e) {}
    }

    playAnimation(): void {
        this.resultAnimationActive = false;
        this.clearResultGroundingLock();
        this.smoothLeanForward = 0;
        this.smoothLeanLateral = 0;
        this.lockHipsThisFrame = false;
        // Reset body-tired state at the start of each race — ghost should always start
        // in the energetic run clip; sad transition only fires once gap exceeds 30cm.
        this.bodyTired = false;
        this.activeBodyClipName = this.runClipName;
        this.checkBitmoji();
        if (!this.animPlayer) { return; }

        try {
            this.ensureNativeRunJointNames();
            this.animPlayer.playClip(this.runClipName);
            const clip = this.animPlayer.getClip(this.runClipName);
            if (clip) { clip.playbackSpeed = 0; }
        } catch (e) {
            print("GhostAvatar: playAnimation error: " + e);
        }
    }

    stopAnimation(): void {
        this.resultAnimationActive = false;
        this.clearResultGroundingLock();
        this.smoothLeanForward = 0;
        this.smoothLeanLateral = 0;
        this.lockHipsThisFrame = false;
        // Reset face expression and look-back when stopping animation (e.g., race end, stop button)
        // so the ghost returns to a neutral pose for the next race.
        this.resetFaceExpression();
        this.setLookBack(false);
        if (!this.animPlayer) { return; }
        // Stop every body clip this class can start. Each call is isolated so one
        // missing or already-stopped clip cannot prevent the rest of the cleanup.
        try { this.animPlayer.stopClip(this.runClipName); } catch (_e) {}
        try { this.animPlayer.stopClip(this.victoryClipName); } catch (_e) {}
        try { this.animPlayer.stopClip('victory'); } catch (_e) {}
        try { this.animPlayer.stopClip('Victory Idle'); } catch (_e) {}
        try { this.animPlayer.stopClip(this.defeatClipName); } catch (_e) {}
        try { this.animPlayer.stopClip('defeat'); } catch (_e) {}
        try { this.animPlayer.stopClip('Defeat Idle'); } catch (_e) {}

        // Also ask AnimationPlayer to clear anything else that may have been started
        // externally in Lens Studio. The explicit stopClip() calls above document the
        // clips GhostAvatar owns, while stopAll() gives broad Inspector-side cleanup.
        try { this.animPlayer.stopAll(); } catch (e) {
            print("GhostAvatar: stopAnimation stopAll error: " + e);
        }
    }

    updateLean(forwardLean: number, lateralLean: number): void {
        if (this.bitmojiActive) { return; }
        this.smoothLeanForward += (forwardLean - this.smoothLeanForward) * 0.08;
        this.smoothLeanLateral += (lateralLean - this.smoothLeanLateral) * 0.06;
    }

    computeAndApplyLean(speed: number, prevSpeed: number, moveDir: vec3, dt: number): void {
        if (this.bitmojiActive) { return; }
        const accel = dt > 0 ? (speed - prevSpeed) / dt : 0;
        const fwd = Math.max(-10, Math.min(10, accel * 0.015));
        let lat = 0;
        if (moveDir.length > 0.5) {
            const cd = new vec3(moveDir.x, 0, moveDir.z);
            if (cd.length > 0.001) {
                const nd = cd.normalize();
                const cr = this.prevMoveDir.cross(nd);
                const tr = dt > 0 ? cr.y / dt : 0;
                lat = Math.max(-8, Math.min(8, tr * 2.0));
                this.prevMoveDir = nd;
            }
        }
        this.updateLean(fwd, lat);
    }

    resetLean(): void {
        this.smoothLeanForward = 0;
        this.smoothLeanLateral = 0;
        this.prevMoveDir = new vec3(0, 0, 1);
    }

    public resetHeightDetection(): void {
        this.heightDetected = false;
        this.heightSampleCount = 0;
        this.heightSampleMax = 0;
    }

    requestHipsLock(): void {
        if (this.bitmojiActive) { return; }
        this.lockHipsThisFrame = true;
    }

    lateUpdate(): void {
        if (!this.bitmojiChecked) { this.checkBitmoji(); }
        if (this.pendingBitmojiAnim) { this.applyBitmojiAnimation(); }

        // Update look-back head rotation every frame for smooth interpolation.
        // This runs regardless of bitmojiActive because the neck bone could be on either
        // the fallback avatar or the Bitmoji model. The updateLookBack method checks neckBone != null.
        this.updateLookBack(getDeltaTime());

        // Auto-detect user height from camera Y. World Y on Spectacles is gravity-aligned
        // with origin near the floor, so camera worldPos.y ≈ eye level above the floor.
        //
        // Old logic (`camY > 50`, lock on first frame) was unreliable: early tracking frames
        // can return partial / low Y (e.g. 80cm during calibration) and lock that as the
        // user's height for the rest of the session. Result: bitmoji scaled to ~46% (very
        // small) and ghost feet ~85cm above the floor (in the air). Same offset applied to
        // start/finish poles, so they floated too.
        //
        // New logic: only sample frames where camY >= heightSampleMin (130cm — definitely
        // standing). Take the MAX over heightSampleFrames frames, then lock. The max
        // ignores brief downward glances and transient tracking dips.
        if (!this.heightDetected && this.cameraObject) {
            const camY = this.cameraObject.getTransform().getWorldPosition().y;
            if (camY >= this.heightSampleMin) {
                if (camY > this.heightSampleMax) { this.heightSampleMax = camY; }
                this.heightSampleCount++;
                if (this.heightSampleCount >= this.heightSampleFrames) {
                    this.userHeight = this.heightSampleMax;
                    this.bitmojiScale = this.userHeight / this.BITMOJI_DEFAULT_HEIGHT;
                    this.measuredScale = this.bitmojiScale;
                    this.heightDetected = true;
                    print("GhostAvatar: auto-detected height=" + this.userHeight.toFixed(0) +
                        "cm scale=" + this.bitmojiScale.toFixed(2) +
                        " (max over " + this.heightSampleCount + " frames)");
                    if (this.bitmojiActive && this.bitmojiLoader) {
                        this.measureAndScaleBitmoji();
                    } else {
                        this.applyFallbackGrounding("auto-height");
                    }
                }
            }
        }

        if (this.bitmojiActive && this.bitmojiLoader && this.ghostRoot.enabled) {
            const grT = this.ghostRoot.getTransform();
            
            // GROUNDING: Apply Y offset to move Bitmoji from head-pivot to feet-pivot
            const worldPos = grT.getWorldPosition();
            const groundedPos = worldPos.add(this.groundOffset);
            const resultLocked = this.resultAnimationActive && this.resultLockedWorldPos !== null;
            const targetPos = resultLocked ? this.resultLockedWorldPos! : groundedPos;
            const targetRot = resultLocked && this.resultLockedWorldRot ? this.resultLockedWorldRot : grT.getWorldRotation();

            this.bitmojiLoader.getTransform().setWorldPosition(targetPos);
            this.bitmojiLoader.getTransform().setWorldRotation(targetRot);
            // Re-apply scale every frame because Bitmoji3D can reset transforms on
            // download/re-enable. GhostAvatar gets the scene scale, and BitmojiLoader
            // gets the actual visible mesh scale.
            this.applyBitmojiScale("lateUpdate");
            this.correctResultGrounding();

            this.groundingLogCount++;
            if (this.groundingLogCount <= 5 || this.groundingLogCount % 60 === 0) {
                print(
                    "GhostAvatar: playback root=(" +
                    worldPos.x.toFixed(1) + "," + worldPos.y.toFixed(1) + "," + worldPos.z.toFixed(1) +
                    ") grounded=(" +
                    targetPos.x.toFixed(1) + "," + targetPos.y.toFixed(1) + "," + targetPos.z.toFixed(1) +
                    ") offsetY=" + this.groundOffset.y.toFixed(1) +
                    " scale=" + this.measuredScale.toFixed(3)
                );
            }
        }

        if (this.bitmojiActive) { return; }

        if (this.lockHipsThisFrame && this.hipsBone) {
            this.hipsBone.getTransform().setLocalPosition(new vec3(this.hipsRestX, this.hipsRestY, this.hipsRestZ));
            this.lockHipsThisFrame = false;
        }
        if (this.spineBone && (Math.abs(this.smoothLeanForward) > 0.1 || Math.abs(this.smoothLeanLateral) > 0.1)) {
            const fr = this.smoothLeanForward * Math.PI / 180;
            const lr = this.smoothLeanLateral * Math.PI / 180;
            const leanQuat = quat.angleAxis(fr, new vec3(1, 0, 0)).multiply(quat.angleAxis(lr, new vec3(0, 0, 1)));
            this.spineBone.getTransform().setLocalRotation(this.spineRestRot.multiply(leanQuat));
        }
    }

    getLeftFootWorldPos(): vec3 | null {
        return this.leftFootBone ? this.leftFootBone.getTransform().getWorldPosition() : null;
    }
    getRightFootWorldPos(): vec3 | null {
        return this.rightFootBone ? this.rightFootBone.getTransform().getWorldPosition() : null;
    }
    getHipsBone(): SceneObject | null { return this.hipsBone; }

    private lockResultGrounding(reason: string): void {
        if (!this.bitmojiActive || !this.bitmojiLoader) { return; }

        try {
            const loaderT = this.bitmojiLoader.getTransform();
            const pos = loaderT.getWorldPosition();
            const rot = loaderT.getWorldRotation();
            this.resultLockedWorldPos = new vec3(pos.x, pos.y, pos.z);
            this.resultLockedWorldRot = new quat(rot.w, rot.x, rot.y, rot.z);
            const footY = this.getResultFootMinY();
            this.resultGroundY = footY !== null ? footY : pos.y;
            this.resultGroundingLogCount = 0;
            print(
                "GhostAvatar: result grounding lock -> " + reason +
                " loaderY=" + pos.y.toFixed(1) +
                " footY=" + this.resultGroundY.toFixed(1)
            );
        } catch (e) {
            print("GhostAvatar: result grounding lock error: " + e);
            this.clearResultGroundingLock();
        }
    }

    private clearResultGroundingLock(): void {
        this.resultLockedWorldPos = null;
        this.resultLockedWorldRot = null;
        this.resultGroundY = 0;
        this.resultGroundingLogCount = 0;
    }

    private correctResultGrounding(): void {
        if (!this.resultAnimationActive || !this.bitmojiLoader || this.resultLockedWorldPos === null) { return; }

        const footY = this.getResultFootMinY();
        if (footY === null) { return; }

        const deltaY = this.resultGroundY - footY;
        if (Math.abs(deltaY) < 0.05) { return; }

        try {
            const loaderT = this.bitmojiLoader.getTransform();
            const pos = loaderT.getWorldPosition();
            const correctedY = pos.y + deltaY;
            loaderT.setWorldPosition(new vec3(pos.x, correctedY, pos.z));
            // PERSIST the correction back into the locked pose so the next lateUpdate
            // doesn't reset the loader to the pre-correction Y. Without this the loader
            // bounces between locked Y and locked-Y+delta every frame → ghost jitters
            // 88cm vertically on the results screen (observed on device 2026-05-17).
            this.resultLockedWorldPos = new vec3(pos.x, correctedY, pos.z);

            this.resultGroundingLogCount++;
            if (this.resultGroundingLogCount <= 5 || this.resultGroundingLogCount % 60 === 0) {
                print(
                    "GhostAvatar: result grounding correction deltaY=" + deltaY.toFixed(1) +
                    " footY=" + footY.toFixed(1) +
                    " targetFootY=" + this.resultGroundY.toFixed(1)
                );
            }
        } catch (e) {
            print("GhostAvatar: result grounding correction error: " + e);
        }
    }

    private getResultFootMinY(): number | null {
        if (!this.bitmojiLoader) { return null; }

        const footNames = [
            "LeftFoot",
            "RightFoot",
            "LeftToeBase",
            "RightToeBase",
            "L_foot0001_bind_JNT",
            "R_foot0001_bind_JNT",
            "L_foot0002_bind_JNT",
            "R_foot0002_bind_JNT",
        ];
        let minY = 999999;
        let found = false;

        for (let i = 0; i < footNames.length; i++) {
            const bone = this.findBoneExact(this.bitmojiLoader, footNames[i]);
            if (!bone) { continue; }
            try {
                const y = bone.getTransform().getWorldPosition().y;
                if (y < minY) { minY = y; }
                found = true;
            } catch (_e) {}
        }

        return found ? minY : null;
    }

    private findBone(root: SceneObject, frag: string): SceneObject | null {
        for (let i = 0; i < root.getChildrenCount(); i++) {
            const c = root.getChild(i);
            if (c.name.indexOf(frag) >= 0) { return c; }
            const f = this.findBone(c, frag);
            if (f) { return f; }
        }
        return null;
    }

    private findBoneExact(root: SceneObject, name: string): SceneObject | null {
        if (root.name === name) { return root; }
        for (let i = 0; i < root.getChildrenCount(); i++) {
            const found = this.findBoneExact(root.getChild(i), name);
            if (found) { return found; }
        }
        return null;
    }

    private ensureNativeRunJointNames(): void {
        if (!this.bitmojiActive || this.bitmojiJointNaming === "native") { return; }
        this.renameBitmojiJoints(this.mixamoToBitmojiJointName, "native-run");
        this.bitmojiJointNaming = "native";
    }

    private ensureMixamoResultJointNames(): void {
        if (!this.bitmojiActive || this.bitmojiJointNaming === "mixamo") { return; }
        this.renameBitmojiJoints(this.bitmojiToMixamoJointName, "mixamo-result");
        this.bitmojiJointNaming = "mixamo";
    }

    private renameBitmojiJoints(mapping: {[key: string]: string}, reason: string): void {
        if (!this.bitmojiLoader) { return; }
        let renamed = 0;
        for (const currentName in mapping) {
            const bone = this.findBoneExact(this.bitmojiLoader, currentName);
            if (bone) {
                bone.name = mapping[currentName];
                renamed++;
            }
        }
        print("GhostAvatar: joint naming -> " + reason + " renamed=" + renamed);
    }

    private applyBitmojiScale(_reason: string): void {
        const scale = new vec3(this.measuredScale, this.measuredScale, this.measuredScale);
        try {
            // Keep the GhostAvatar scene object at the measured user scale.
            this.ghostAvatar.getTransform().setLocalScale(scale);
        } catch (_e) {}
        try {
            if (this.bitmojiLoader) {
                // The downloaded Bitmoji mesh is parented under BitmojiLoader.
                this.bitmojiLoader.getTransform().setLocalScale(scale);
            }
        } catch (_e) {}
    }
}
