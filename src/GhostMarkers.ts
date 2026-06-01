import {GhostPose, toV3} from "./GhostTypes"

export class GhostMarkers {
    private static readonly markerNamePrefix: string = "__GhostMarker_";
    private static readonly startIndicatorNamePrefix: string = "__GhostStartIndicator_";
    private startMarker: SceneObject | null = null;
    private finishMarker: SceneObject | null = null;
    private finishRibbonObj: SceneObject | null = null;
    private finishParticleObj: SceneObject | null = null;
    private startIndicator: SceneObject | null = null;
    // Default matches GhostAvatar's userHeight (170cm). Floor sits at world Y = -userHeight,
    // so markers placed at recorded camera Y + this offset land on the floor. The previous
    // -155 default left poles floating ~15cm above the floor when userHeight stayed at 170.
    public groundYOffset: number = -170;
    // Empirical lift above the computed ground plane. Device test (2026-05-17) showed
    // the arch BASE clipping under the floor mesh because camera Y at record time is
    // ~10-15 cm below total head height (eye level, not crown). We add this back so
    // the pole base lands on the floor instead of below it. Independent of crowd lift.
    private static readonly MARKER_GROUND_LIFT_CM: number = 15;
    // Arch prefab world scale. Was 20× (poles read as "short" on device). 26× bumps
    // them to roughly 5.2 m tall, matching a real racing finish line.
    private static readonly MARKER_WORLD_SCALE: number = 26;
    // Scale multiplier applied to the built-in StartLabel/FinishLabel SceneObjects after
    // spawn. The prefabs place these children at local y=11 (= 220cm world after the
    // marker's 20x scale) with local scale 0.05 (= 1.0 world). At 1.0 world scale the
    // FontSize=480 text was reading "super small" from 2-3m away on device, so we boost
    // the label SceneObject scale to make the text physically larger. This is preferred
    // over editing the prefab so all prefab variants render the same way.
    private static readonly labelScaleMultiplier: number = 3.0;

    // Pre-created Bitmoji 3D crowd slots. Each SceneObject has a Bitmoji 3D
    // ScriptComponent configured for FRIEND_BY_INDEX (0..N-1). Slots stay disabled
    // when no race is active; spawnMarkers positions and enables them. Slots whose
    // friend index doesn't exist for this user render an empty mesh (silently
    // invisible). Set via crowdBitmojis (passed in by GhostRunner).
    public crowdBitmojis: SceneObject[] = [];
    // User height in cm, used to scale the crowd Bitmojis. Bitmoji 3D ME avatars
    // are authored at ~170cm, so scale = userHeight/170.
    public crowdScaleHeight: number = 170;
    // Cache of each enabled crowd's offset in ARCH-LOCAL space (lat = sideways
    // along right axis, dep = depth along forward axis, dir = which side ±1).
    // We rebuild world XYZ + rotation each LateUpdate from the current
    // finishRotation, so anchor drift (which can rotate the finish marker) keeps
    // crowds aimed at the moving arch instead of stale world-space axes. Earlier
    // we cached pre-multiplied world offsets here, which left crowds frozen at
    // the spawn-time orientation while the arch yawed during drift correction.
    private crowdSpawnState: Array<{ lat: number; dep: number; dir: number } | null> = [];
    // Per-crowd animation cycle state. Each clip plays through its FULL
    // authored duration (queried at spawn from `clip.end - clip.begin`) and
    // then immediately re-triggers from frame 0. No artificial gap — the
    // natural clip length is the rhythm.
    // - clipName: resolved clip name on the AnimationPlayer
    // - duration: seconds the clip takes to play through (clip.end - clip.begin)
    // - nextPlayAt: getTime() seconds when the next playClipAt(0) should fire
    private crowdAnim: Array<{ clipName: string | null; duration: number; nextPlayAt: number } | null> = [];
    // Each crowd's AnimationPlayer has `autoplay=true` and a Loop-mode cheer clip
    // wired in scene per slot (Cheer / Excited / Wave / Rumba). The clip plays
    // automatically when the SceneObject is enabled — no runtime playClip needed.

    constructor(
        private readonly parentObject: SceneObject,
        private readonly startPrefab: ObjectPrefab | null,
        private readonly finishPrefab: ObjectPrefab | null,
        private readonly crowdPrefab: ObjectPrefab | null = null
    ) {}

    spawnMarkers(poses: GhostPose[], routeTransform: mat4 | null = null): void {
        this.destroyMarkers();
        if (poses.length < 2) { return; }

        const startPos = this.transformPoint(toV3(poses[0].p), routeTransform);
        const endPos = this.transformPoint(toV3(poses[poses.length - 1].p), routeTransform);
        const groundOffset = this.groundYOffset;

        if (this.startPrefab) {
            this.startMarker = this.startPrefab.instantiate(this.parentObject);
            this.startMarker.name = GhostMarkers.markerNamePrefix + "Start";
            // Disable BEFORE positioning + scaling so the renderer never catches
            // a frame where the prefab sits at parentObject origin at scale 1.
            // Device test (2026-05-18): user saw a "small arch briefly at start
            // position" on race-spawn — a one-frame glitch between instantiate
            // and our setWorldScale call. enabled=false guarantees the prefab
            // is invisible until we re-enable below.
            this.startMarker.enabled = false;
            this.startMarker.getTransform().setWorldPosition(new vec3(startPos.x, startPos.y + groundOffset + GhostMarkers.MARKER_GROUND_LIFT_CM, startPos.z));
            this.startMarker.getTransform().setWorldScale(new vec3(GhostMarkers.MARKER_WORLD_SCALE, GhostMarkers.MARKER_WORLD_SCALE, GhostMarkers.MARKER_WORLD_SCALE));
            const startDir = this.transformDirection(this.getStableDirection(poses, 0, poses.length - 1), routeTransform);
            if (startDir.length > 0.01) {
                const flat = new vec3(startDir.x, 0, startDir.z).normalize();
                this.startMarker.getTransform().setWorldRotation(quat.lookAt(flat, vec3.up()));
            }
            // The StartBannerV4 prefab already contains a "StartLabel" Text child at local
            // y=11 (~220cm world at 20x scale, just above the 200cm pole top). It reads
            // tiny from race distance, so boost the label SceneObject's local scale.
            this.boostLabel(this.startMarker, "StartLabel", "START");
            // Re-enable now that pose + scale + rotation + label are all set.
            this.startMarker.enabled = true;
        }

        if (this.finishPrefab) {
            this.finishMarker = this.finishPrefab.instantiate(this.parentObject);
            this.finishMarker.name = GhostMarkers.markerNamePrefix + "Finish";
            // Hide during setup to avoid the one-frame "small finish arch at
            // parentObject origin" glitch (same fix as start marker above).
            this.finishMarker.enabled = false;
            this.finishMarker.getTransform().setWorldPosition(new vec3(endPos.x, endPos.y + groundOffset + GhostMarkers.MARKER_GROUND_LIFT_CM, endPos.z));
            this.finishMarker.getTransform().setWorldScale(new vec3(GhostMarkers.MARKER_WORLD_SCALE, GhostMarkers.MARKER_WORLD_SCALE, GhostMarkers.MARKER_WORLD_SCALE));
            const endDir = this.transformDirection(this.getStableDirection(poses, poses.length - 1, 0), routeTransform);
            if (endDir.length > 0.01) {
                const flat = new vec3(endDir.x, 0, endDir.z).normalize();
                this.finishMarker.getTransform().setWorldRotation(quat.lookAt(flat, vec3.up()));
            }
            this.finishRibbonObj = this.findChildByName(this.finishMarker, "Ribbon");
            this.finishParticleObj = this.findChildByName(this.finishMarker, "BreakParticles");
            if (this.finishParticleObj) { this.finishParticleObj.enabled = false; }
            this.boostLabel(this.finishMarker, "FinishLabel", "FINISH");
            // Spawn Bitmoji crowd cheerers around the finish arch, facing inward.
            // CROWD CENTER = LIVE FINISH POLE MIDPOINT. We use the pole-midpoint
            // X/Z and pole base Y so spawn and the LateUpdate refresh (which uses
            // the same midpoint) match exactly — no first-frame snap. Fallback
            // to endPos math only if the poles can't be resolved.
            const poles = this.getFinishPolePositions();
            const crowdCenter = poles
                ? new vec3((poles.a.x + poles.b.x) * 0.5, poles.a.y, (poles.a.z + poles.b.z) * 0.5)
                : new vec3(endPos.x, endPos.y + groundOffset + GhostMarkers.MARKER_GROUND_LIFT_CM, endPos.z);
            this.spawnCrowds(crowdCenter, this.finishMarker.getTransform().getWorldRotation());
            // Re-enable now that pose + scale + rotation + label + crowd are set.
            this.finishMarker.enabled = true;
        }
    }

    // Default Snapchat Bitmoji authored height is ~175 cm; we scale crowds by
    // userHeight/175 so a 170 cm user gets crowds at near-1× (looks correct
    // relative to themselves). Previously this divided by 104.6 (an already-scaled
    // mesh) producing crowds 1.62× too tall (~270 cm) on device.
    private static readonly BITMOJI_DEFAULT_HEIGHT_CM: number = 175;

    // Negative lift (in cm at scale=1) — multiplied by the crowd scale to push
    // the transform DOWN so the visible mesh (which the Bitmoji 3D loader prefab
    // places above the transform origin) lands its feet on the live pole-base Y
    // passed in from spawnMarkers. Round 3 device test: -50 still floated the
    // crowd. The Bitmoji 3D loader appears to render the visible mesh with a
    // large positive Y offset relative to the SceneObject transform. -100 here
    // yields -220 cm at scale 2.2 — should push the visible feet much closer
    // to the pole base. If feet still float, drop to -150; if they bury into
    // the floor, raise back toward -50.
    private static readonly BITMOJI_PIVOT_LIFT_CM: number = -100;

    // Multiplier on top of the userHeight/175 scale. 4.5× was "way bigger" per
    // round 3 device test. 2.2× makes crowds ~1.3× user height (~225 cm for a
    // 170 cm user) — a clear audience presence behind the arch without
    // cartoonishly towering above the user.
    private static readonly CROWD_SIZE_MULTIPLIER: number = 2.2;

    // Animation cadence. The user wants the clip to play through its full
    // authored duration, then immediately replay. We read `clip.end - clip.begin`
    // off the AnimationPlayer at spawn time and use that as the per-crowd cycle
    // interval. Previously we used fixed CLIP_S + GAP_S which competed against
    // the scene's autoplay+Loop mode and produced sub-2s loops on device.
    // Small fallback used only if the duration query fails.
    private static readonly CROWD_ANIM_FALLBACK_DURATION_S: number = 2.5;

    // Position and enable up to 4 pre-created Bitmoji 3D crowd slots around the
    // finish arch. Each slot is FRIEND_BY_INDEX in scene, so the user sees their
    // friends' Bitmojis. Friend slots without a real friend at that index will
    // load no avatar and stay invisible. Layout: 2 per side, front + back row.
    // Animations are wired in scene (Cheer / Excited / Wave / Rumba) with
    // autoplay=true + Loop mode, so no runtime playClip call is needed here.
    private spawnCrowds(finishBasePos: vec3, finishRotation: quat): void {
        if (!this.crowdBitmojis || this.crowdBitmojis.length === 0) { return; }
        // Each slot is FRIEND_BY_INDEX in scene; slots whose index exceeds the user's
        // friend-with-bitmoji count will silently fail to render. The Bitmoji 3D
        // component logs an error per failure — currently we accept that noise because
        // the friends list is fetched async and we can't gate spawn on it cleanly.
        // If log spam becomes a problem, gate spawn on a cached friend count fetched
        // once in onAwake via global.userContextSystem.getAllFriends.
        const right = finishRotation.multiplyVec3(new vec3(1, 0, 0));
        // "forward" relative to the arch — perpendicular to "right", on the XZ plane.
        // Used to push the back-row crowd a bit further behind the arch (positive Z in
        // local arch space). Previously `dep` was computed but never applied to the
        // world position, so back-row and front-row crowds overlapped laterally.
        // (Codex round 2 bug #C8.)
        const forward = finishRotation.multiplyVec3(new vec3(0, 0, 1));
        const slotsPerSide: number[][] = [
            [140, 20],   // front, closer
            [220, 80],   // back, further out
        ];
        const sides = [-1, 1];
        const scaleFactor = (this.crowdScaleHeight / GhostMarkers.BITMOJI_DEFAULT_HEIGHT_CM) * GhostMarkers.CROWD_SIZE_MULTIPLIER;
        let slotIdx = 0;
        this.crowdSpawnState = new Array(this.crowdBitmojis.length).fill(null);
        this.crowdAnim = new Array(this.crowdBitmojis.length).fill(null);
        for (let s = 0; s < sides.length; s++) {
            const dir = sides[s];
            for (let k = 0; k < slotsPerSide.length; k++) {
                if (slotIdx >= this.crowdBitmojis.length) { break; }
                const crowd = this.crowdBitmojis[slotIdx];
                if (!crowd) { slotIdx++; continue; }
                const lat = slotsPerSide[k][0];
                const dep = slotsPerSide[k][1];
                const offX = right.x * lat * dir + forward.x * dep;
                const offZ = right.z * lat * dir + forward.z * dep;
                try {
                    const tr = crowd.getTransform();
                    const yLift = GhostMarkers.BITMOJI_PIVOT_LIFT_CM * scaleFactor;
                    tr.setWorldPosition(new vec3(finishBasePos.x + offX, finishBasePos.y + yLift, finishBasePos.z + offZ));
                    // Face inward toward the finish-line center on the XZ plane.
                    const inward = new vec3(-right.x * dir, 0, -right.z * dir);
                    const inwardLen = Math.sqrt(inward.x * inward.x + inward.z * inward.z);
                    if (inwardLen > 0.001) {
                        const flat = new vec3(inward.x / inwardLen, 0, inward.z / inwardLen);
                        tr.setWorldRotation(quat.lookAt(flat, vec3.up()));
                    }
                    tr.setWorldScale(new vec3(scaleFactor, scaleFactor, scaleFactor));
                    this.crowdSpawnState[slotIdx] = { lat: lat, dep: dep, dir: dir };
                    crowd.enabled = true;
                    // Resolve which clip name exists on this AnimationPlayer. The wired
                    // clip on this project is literally named "run" (verified via MCP).
                    // We try a documented candidate list first, then fall back to
                    // enumerating ap.animationClips for whichever clip is actually
                    // there. Without this, the previous code's static candidate list
                    // missed "run" entirely → chosenName=null → no override → scene's
                    // autoplay+Loop kept driving the animation untouched.
                    let chosenName: string | null = null;
                    let clipDuration = GhostMarkers.CROWD_ANIM_FALLBACK_DURATION_S;
                    try {
                        const ap = crowd.getComponent("Component.AnimationPlayer") as any;
                        if (ap) {
                            // Order: cheer-style clips FIRST, "run" as a fallback. MCP scene
                            // inspection (2026-05-17) shows the wired clip is literally named
                            // "run" on all 4 crowd slots — slot 3 also has "Victory" and "Defeat".
                            // If the user re-wires Mixamo cheer clips later, they'll be picked
                            // over the "run" running-in-place clip.
                            const candidates = ["Cheer", "Excited", "Wave", "Rumba", "Cheering", "Clap", "Victory", "run", "mixamo.com", "Take 001"];
                            for (let c = 0; c < candidates.length; c++) {
                                if (ap.getClip && ap.getClip(candidates[c])) { chosenName = candidates[c]; break; }
                            }
                            if (!chosenName && ap.animationClips) {
                                const clips = ap.animationClips;
                                for (const k in clips) {
                                    const c = clips[k];
                                    if (c && c.name && !c.disabled) { chosenName = c.name; break; }
                                }
                            }
                            if (chosenName) {
                                if (ap.playClipAt) { ap.playClipAt(chosenName, 0); }
                                else { ap.playClip(chosenName); }
                                const clip = ap.getClip ? ap.getClip(chosenName) : null;
                                if (clip) {
                                    try { clip.playbackSpeed = 1; } catch (e) {}
                                    // Read the clip's full authored playback range as the
                                    // replay interval. Falls back to the static constant if
                                    // the begin/end fields aren't present OR the resulting
                                    // duration is outside a sane [0.5s, 60s] window — guards
                                    // against garbage / frame-unit / sub-frame values that
                                    // would either spam playClipAt or freeze replay.
                                    try {
                                        const begin = typeof clip.begin === "number" ? clip.begin : 0;
                                        const end = typeof clip.end === "number" ? clip.end : 0;
                                        const d = end - begin;
                                        // [0.5s, 240s] window: Cheering=87s, Excited=197s,
                                        // Rumba=71s, Waving=3.17s — all valid Mixamo lengths.
                                        if (d >= 0.5 && d <= 240) { clipDuration = d; }
                                    } catch (e) {}
                                }
                                print("GhostMarkers: crowd slot " + slotIdx + " using clip '" + chosenName + "' duration=" + clipDuration.toFixed(2) + "s");
                            } else {
                                print("GhostMarkers: crowd slot " + slotIdx + " — no animation clip found");
                            }
                        }
                    } catch (e) {}
                    // Stagger first replay across slots so the four crowds aren't
                    // perfectly in sync — looks more like a real audience.
                    const stagger = slotIdx * 0.4;
                    this.crowdAnim[slotIdx] = {
                        clipName: chosenName,
                        duration: clipDuration,
                        nextPlayAt: getTime() + clipDuration + stagger,
                    };
                } catch (e) {
                    print("GhostMarkers: crowd slot " + slotIdx + " positioning failed: " + e);
                }
                slotIdx++;
            }
        }
        print("GhostMarkers: enabled " + slotIdx + " Bitmoji crowd slots (scale=" + scaleFactor.toFixed(2) + ")");
    }

    // Re-apply the crowd transforms whenever the finish marker's world pose may
    // have changed (anchor drift correction). Cheap — only operates on enabled
    // crowds with cached spawn state. Called every frame from GhostRunner LateUpdate.
    //
    // We rebuild offsets in WORLD space from the current finishRotation each call,
    // not from a cached world offset. Anchor drift can yaw the finish arch tens
    // of degrees during a race; a cached world offset would leave crowds at
    // stale axes while the arch itself rotated, producing the "crowd not facing
    // the arch anymore" symptom. Scale + yLift are also recomputed from the
    // live crowdScaleHeight so a runtime user-height re-detect (e.g. recalibrate)
    // resizes the crowd on the next frame instead of needing a respawn.
    public refreshCrowdPositions(finishBasePos: vec3, finishRotation: quat): void {
        if (!this.crowdBitmojis || this.crowdBitmojis.length === 0) { return; }
        const right = finishRotation.multiplyVec3(new vec3(1, 0, 0));
        const forward = finishRotation.multiplyVec3(new vec3(0, 0, 1));
        const scale = (this.crowdScaleHeight / GhostMarkers.BITMOJI_DEFAULT_HEIGHT_CM) * GhostMarkers.CROWD_SIZE_MULTIPLIER;
        const yLift = GhostMarkers.BITMOJI_PIVOT_LIFT_CM * scale;
        for (let i = 0; i < this.crowdBitmojis.length; i++) {
            const crowd = this.crowdBitmojis[i];
            const s = this.crowdSpawnState[i];
            if (!crowd || !crowd.enabled || !s) { continue; }
            try {
                const tr = crowd.getTransform();
                const offX = right.x * s.lat * s.dir + forward.x * s.dep;
                const offZ = right.z * s.lat * s.dir + forward.z * s.dep;
                tr.setWorldPosition(new vec3(
                    finishBasePos.x + offX,
                    finishBasePos.y + yLift,
                    finishBasePos.z + offZ,
                ));
                const inwardX = -right.x * s.dir;
                const inwardZ = -right.z * s.dir;
                const inwardLen = Math.sqrt(inwardX * inwardX + inwardZ * inwardZ);
                if (inwardLen > 0.001) {
                    const flat = new vec3(inwardX / inwardLen, 0, inwardZ / inwardLen);
                    tr.setWorldRotation(quat.lookAt(flat, vec3.up()));
                }
                tr.setWorldScale(new vec3(scale, scale, scale));
            } catch (e) {}
        }
    }

    // Disable all crowd slots so they don't render during menu/scan/race. Called
    // from destroyMarkers when the race tears down. SceneObjects are persistent
    // (created at scene-build time), only their enabled state toggles.
    private hideCrowds(): void {
        if (!this.crowdBitmojis) { return; }
        for (let i = 0; i < this.crowdBitmojis.length; i++) {
            const c = this.crowdBitmojis[i];
            if (c) { try { c.enabled = false; } catch (e) {} }
        }
    }

    // Re-trigger each crowd's animation when its full authored duration has
    // elapsed since the last trigger. The clip's actual end-begin range (read
    // at spawn) is the per-crowd cycle length; the scene's autoplay+Loop mode
    // is bypassed because we restart from frame 0 explicitly via playClipAt.
    // Called every LateUpdate from GhostRunner.
    update(): void {
        if (!this.crowdBitmojis || this.crowdBitmojis.length === 0) { return; }
        const now = getTime();
        for (let i = 0; i < this.crowdBitmojis.length; i++) {
            const crowd = this.crowdBitmojis[i];
            const anim = this.crowdAnim[i];
            if (!crowd || !crowd.enabled || !anim || !anim.clipName) { continue; }
            if (now < anim.nextPlayAt) { continue; }
            let ap: any = null;
            try { ap = crowd.getComponent("Component.AnimationPlayer"); } catch (e) { continue; }
            if (!ap) { continue; }
            try {
                // Restart the clip from frame 0. playClipAt is preferred — it
                // resets playback head precisely. Fallback to playClip if
                // playClipAt isn't on this AnimationPlayer version.
                if (ap.playClipAt) { ap.playClipAt(anim.clipName, 0); }
                else { ap.playClip(anim.clipName); }
                const clip = ap.getClip ? ap.getClip(anim.clipName) : null;
                if (clip) { try { clip.playbackSpeed = 1; } catch (e) {} }
                anim.nextPlayAt = now + anim.duration;
            } catch (e) {
                print("GhostMarkers: crowd replay slot " + i + " failed: " + e);
            }
        }
    }

    // Bump the prefab's built-in label SceneObject so the text is readable from race
    // distance (4-8m). Multiplies the local scale and nudges the label so it sits
    // just above the pole-top — local Y is calibrated against MARKER_WORLD_SCALE so
    // the label tracks the arch even when we resize. Device test (2026-05-17 r2):
    // with 26× arch scale and the previous local y=14, the label was rendering at
    // ~3.6 m world height which slipped above the user's natural look-up FOV.
    // We now anchor at local y = 10 (~2.6 m world), just clear of the arch crown.
    private boostLabel(marker: SceneObject, labelName: string, fallbackText: string): void {
        const label = this.findChildByName(marker, labelName);
        if (!label) {
            print("GhostMarkers: boostLabel — " + labelName + " child not found on prefab");
            return;
        }
        try {
            // Ensure the SceneObject is enabled (prefab can ship with it disabled).
            label.enabled = true;
            const tr = label.getTransform();
            const s = tr.getLocalScale();
            const m = GhostMarkers.labelScaleMultiplier;
            tr.setLocalScale(new vec3(s.x * m, s.y * m, s.z * m));
            // Keep the prefab's authored local position (y=11). Previous edits
            // moved it to y=10, putting the label flush with the arch top and
            // creating an occlusion-by-arch failure mode on some viewing angles.
            // Trust the prefab placement.
            try {
                const txt = label.getComponent("Component.Text") as any;
                if (txt) {
                    txt.enabled = true;
                    // Force-overwrite the text content every spawn so the prefab's
                    // authored "Button" placeholder (seen on some text presets)
                    // can't mask the intended START/FINISH label.
                    txt.text = fallbackText;
                    // Render both sides of the quad. Prefab ships twoSided=false,
                    // so the label was invisible from the back side of the arch.
                    // Verified via MCP scene inspection. (Device test r4.)
                    try { txt.twoSided = true; } catch (e) {}
                    // Bypass depth test + high render order so the label draws
                    // through the arch crossbar / pole geometry. Without this,
                    // shallow viewing angles let the arch occlude the glyphs
                    // even though they're nominally above the pole top. Codex
                    // round 8 caught this regression after we removed the
                    // forced color override (which DID break the start label).
                    try { txt.depthTest = false; } catch (e) {}
                    try { txt.renderOrder = 100; } catch (e) {}
                } else {
                    print("GhostMarkers: boostLabel(" + labelName + ") — no Component.Text (may be Text3D)");
                }
            } catch (e) {
                print("GhostMarkers: boostLabel text force-set failed: " + e);
            }
        } catch (e) {
            print("GhostMarkers: boostLabel(" + labelName + ") failed: " + e);
        }
    }

    private getStableDirection(poses: GhostPose[], fromIdx: number, toIdx: number): vec3 {
        if (poses.length < 2) { return vec3.zero(); }

        const maxSegments = 10;
        const minHorizontalDistance = 100;
        const start = Math.max(0, Math.min(poses.length - 1, fromIdx));
        const target = Math.max(0, Math.min(poses.length - 1, toIdx));
        const step = target >= start ? 1 : -1;
        let idx = start;
        let segments = 0;
        let horizontalDistance = 0;
        let sum = vec3.zero();

        while (segments < maxSegments && idx !== target && horizontalDistance < minHorizontalDistance) {
            const nextIdx = idx + step;
            if (nextIdx < 0 || nextIdx >= poses.length) { break; }

            const current = toV3(poses[idx].p);
            const next = toV3(poses[nextIdx].p);
            const delta = step > 0 ? next.sub(current) : current.sub(next);
            const flatDistance = Math.sqrt(delta.x * delta.x + delta.z * delta.z);

            if (flatDistance > 0.001) {
                sum = sum.add(delta);
                horizontalDistance += flatDistance;
                segments++;
            }
            idx = nextIdx;
        }

        return sum;
    }

    spawnStartIndicator(startPos: vec3, groundOffset: number): void {
        this.destroyStartIndicator();
        if (!this.startPrefab) { return; }

        this.startIndicator = this.startPrefab.instantiate(this.parentObject);
        this.startIndicator.name = GhostMarkers.startIndicatorNamePrefix + "Start";
        this.startIndicator.getTransform().setWorldPosition(new vec3(startPos.x, startPos.y + groundOffset, startPos.z));
        this.startIndicator.getTransform().setWorldScale(new vec3(40, 5, 40));
        print("GhostRunner: start indicator spawned at (" + startPos.x.toFixed(0) + ", " + startPos.y.toFixed(0) + ", " + startPos.z.toFixed(0) + ")");
    }

    destroyMarkers(): void {
        if (this.startMarker) {
            this.safeDestroy(this.startMarker);
            this.startMarker = null;
        }
        if (this.finishMarker) {
            this.safeDestroy(this.finishMarker);
            this.finishMarker = null;
        }
        // Crowd Bitmojis are persistent scene SceneObjects — disable, never destroy.
        // Note: hideCrowds() is intentionally NOT called here so spawnMarkers can
        // re-enable crowds without a disable→enable churn that re-triggers Bitmoji
        // avatar download. External "leaving race" cleanup paths should call
        // destroyMarkersAndCrowds() instead.
        this.finishRibbonObj = null;
        this.finishParticleObj = null;
        this.destroyChildrenMatching(GhostMarkers.markerNamePrefix, "marker");
    }

    // Tear down markers AND disable crowds. Use this from external cleanup paths
    // (goToMenuOrIdle, stopPlayback) instead of destroyMarkers, which keeps crowds
    // enabled for the immediate-spawn case.
    destroyMarkersAndCrowds(): void {
        this.destroyMarkers();
        this.hideCrowds();
    }

    destroyStartIndicator(): void {
        if (this.startIndicator) {
            this.safeDestroy(this.startIndicator);
            this.startIndicator = null;
        }
        this.destroyChildrenMatching(GhostMarkers.startIndicatorNamePrefix, "startindicator");
    }

    destroyAll(): void {
        this.destroyMarkersAndCrowds();
        this.destroyStartIndicator();
    }

    public getRibbonObject(): SceneObject | null {
        return this.finishRibbonObj;
    }

    public getParticleObject(): SceneObject | null {
        return this.finishParticleObj;
    }

    public getFinishPolePositions(): { a: vec3, b: vec3 } | null {
        if (!this.finishMarker) { return null; }
        const poleA = this.findChildByName(this.finishMarker, "PoleA");
        const poleB = this.findChildByName(this.finishMarker, "PoleB");
        if (!poleA || !poleB) { return null; }
        return {
            a: poleA.getTransform().getWorldPosition(),
            b: poleB.getTransform().getWorldPosition(),
        };
    }

    private transformPoint(pos: vec3, routeTransform: mat4 | null): vec3 {
        if (!routeTransform) { return pos; }
        return routeTransform.multiplyPoint(pos);
    }

    private transformDirection(dir: vec3, routeTransform: mat4 | null): vec3 {
        if (!routeTransform) { return dir; }
        return routeTransform.multiplyDirection(dir);
    }

    private destroyChildrenMatching(prefix: string, legacyName: string): void {
        const toDestroy: SceneObject[] = [];
        for (let i = 0; i < this.parentObject.getChildrenCount(); i++) {
            const child = this.parentObject.getChild(i);
            const name = child.name || "";
            const lower = name.toLowerCase();
            if (name.indexOf(prefix) === 0 || lower.indexOf(legacyName) >= 0) {
                toDestroy.push(child);
            }
        }
        for (let i = 0; i < toDestroy.length; i++) {
            this.safeDestroy(toDestroy[i]);
        }
    }

    private findChildByName(root: SceneObject, name: string): SceneObject | null {
        for (let i = 0; i < root.getChildrenCount(); i++) {
            const child = root.getChild(i);
            if (child.name === name) { return child; }
            const nested = this.findChildByName(child, name);
            if (nested) { return nested; }
        }
        return null;
    }

    private safeDestroy(obj: SceneObject): void {
        try {
            obj.destroy();
        } catch (e) {
            print("GhostMarkers: destroy failed for " + obj.name + ": " + e);
        }
    }
}
