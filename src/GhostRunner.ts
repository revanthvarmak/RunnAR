import {SIK} from "SpectaclesInteractionKit.lspkg/SIK"
import {GhostStorage} from "./GhostStorage"
import {RaceAttemptStore} from "./RaceAttemptStore";
import {autoName, RaceAttempt} from "./RaceAttempt";
import {VoiceNameInput, VoiceState} from "./VoiceNameInput";
import {NameRaceVisualState} from "./NameRaceScreen";
import {GhostPose, GhostRunnerState, toQ, toV3} from "./GhostTypes"
import {GhostAvatar} from "./GhostAvatar"
import {GhostFootprints} from "./GhostFootprints"
import {GhostHud} from "./GhostHud"
import {GhostMarkers} from "./GhostMarkers"
import {GhostPlayback} from "./GhostPlayback"
import {GhostRecorder} from "./GhostRecorder"
import {GhostScanFlow} from "./GhostScanFlow"
import {GhostStepAudio} from "./GhostStepAudio"
import {GhostAudioCues} from "./GhostAudioCues"
import {GhostScanGuide} from "./GhostScanGuide"
import {GhostAnchorManager} from "./GhostAnchorManager"
import {GhostFinishLine} from "./GhostFinishLine"
import {GhostBreakBurst} from "./GhostBreakBurst"
import {UIManager} from "./UIManager"
import {ScanRingUI} from "./ScanRingUI"
import {suppressTextBackground} from "./UIHelpers"

/**
 * Main orchestrator and state machine for RunnAR.
 *
 * GhostRunner owns the scene-level @input references and passes those wired
 * objects into the focused subsystems: recording, playback, storage, avatar
 * animation, markers, footprints, audio cues, anchors, scan UI, and HUD UI.
 *
 * High-level state flow:
 * Menu → Scan → Recording → Countdown → Playing → Results
 *
 * Most feature modules are deliberately small. This class coordinates when
 * each one starts, stops, receives transforms, and updates visible UI.
 */
@component
export class GhostRunner extends BaseScriptComponent {
    // ═══ INPUTS & STATE ═══

    // Root SceneObject for the replay ghost. Enabled only while a route is being previewed or raced.
    @input ghostRoot!: SceneObject;
    // User camera/head object. Used as the live runner position and recording source.
    @input cameraObject!: SceneObject;
    // Legacy text HUD. Used only when UIManager roots are not wired.
    @input statusText!: Text;
    // Optional avatar/Bitmoji object attached under ghostRoot for animated playback.
    @input @allowUndefined ghostAvatar?: SceneObject;
    // Optional debug/visual spheres for the ghost's left hand joints during playback.
    @input @allowUndefined ghostLeftHandSpheres?: SceneObject[];
    // Optional debug/visual spheres for the ghost's right hand joints during playback.
    @input @allowUndefined ghostRightHandSpheres?: SceneObject[];
    // Prefab spawned for left-foot footprints along the route.
    @input @allowUndefined leftFootprintPrefab?: ObjectPrefab;
    // Prefab spawned for right-foot footprints along the route.
    @input @allowUndefined rightFootprintPrefab?: ObjectPrefab;
    // Prefab used to mark the saved route start in world space.
    @input @allowUndefined startMarkerPrefab?: ObjectPrefab;
    // Prefab used to mark the saved route finish in world space.
    @input @allowUndefined finishMarkerPrefab?: ObjectPrefab;
    // Step audio subsystem; receives footstep events during ghost playback.
    @input @allowUndefined stepAudio?: GhostStepAudio;
    // Voice, countdown, scan, menu, and confetti audio cue subsystem.
    @input @allowUndefined audioCues?: GhostAudioCues;
    // Optional trail object shown behind the replay ghost during playback.
    @input @allowUndefined ghostTrail?: SceneObject;
    // Older scan guide script/object. Disabled when ScanRingUI is available.
    @input @allowUndefined scanGuide?: GhostScanGuide;
    // Spatial anchor manager used to save and resolve route origins across sessions.
    @input @allowUndefined anchorManager?: GhostAnchorManager;
    // Bitmoji loader SceneObject passed into GhostAvatar setup.
    @input @allowUndefined bitmojiLoader?: SceneObject;
    // Optional BitmojiFaceAnimator SceneObject, useful when it lives outside the BitmojiLoader subtree.
    @input @allowUndefined faceAnimator?: SceneObject;
    // Menu record button SceneObject wired through UIKit/SIK trigger events.
    @input @allowUndefined recordButton?: SceneObject;
    // Menu race button SceneObject wired through UIKit/SIK trigger events.
    @input @allowUndefined raceButton?: SceneObject;
    // Menu clear button SceneObject wired through UIKit/SIK trigger events.
    @input @allowUndefined clearButton?: SceneObject;
    // Stop button shown during recording/countdown/playback.
    @input @allowUndefined stopButton?: SceneObject;
    // Approximate user height in centimeters, used to place scan UI and ground-level route artifacts.
    @input userHeight: number = 170;
    // UIManager menu screen root.
    @input @allowUndefined menuRoot?: SceneObject;
    // UIManager recording HUD root.
    @input @allowUndefined recordingHudRoot?: SceneObject;
    // UIManager race HUD root.
    @input @allowUndefined raceHudRoot?: SceneObject;
    // UIManager results screen root.
    @input @allowUndefined resultsRoot?: SceneObject;
    // UIManager race-selection screen root (list of saved runs to race against).
    @input @allowUndefined selectionRoot?: SceneObject;
    // UIManager name-race screen root (post-race voice-naming).
    @input @allowUndefined nameRaceRoot?: SceneObject;
    // NameRace Idle-state buttons — pre-built UIKit RectangleButtons sized as pills.
    @input @allowUndefined nrRecordBtn?: SceneObject;
    @input @allowUndefined nrUseDateBtn?: SceneObject;
    // Race Selection hit-targets — INVISIBLE UIKit RectangleButtons layered
    // under the dynamic-text Selection rows/tabs/back-link. Visuals on these
    // buttons are zeroed-alpha (additive display = invisible). They exist
    // ONLY for pinch detection; the dynamic Text SceneObjects rendered on top
    // are the visible UI.
    @input @allowUndefined selTabRecent?: SceneObject;
    @input @allowUndefined selTabBest?: SceneObject;
    @input @allowUndefined selBackBtn?: SceneObject;
    @input @allowUndefined selRow0?: SceneObject;
    @input @allowUndefined selRow1?: SceneObject;
    @input @allowUndefined selRow2?: SceneObject;
    @input @allowUndefined selDelRow0?: SceneObject;
    @input @allowUndefined selDelRow1?: SceneObject;
    @input @allowUndefined selDelRow2?: SceneObject;
    // Results-screen button that starts another scan/race flow.
    @input @allowUndefined raceAgainButton?: SceneObject;
    // Results-screen button that returns to the main menu.
    @input @allowUndefined menuButton?: SceneObject;
    // UIManager Bitmoji image object displayed in the menu/results UI.
    @input @allowUndefined bitmojiImage?: SceneObject;
    // UIManager title plate object for the menu screen.
    @input @allowUndefined titlePlate?: SceneObject;
    // UIManager personal-best plate object for saved run stats.
    @input @allowUndefined pbPlate?: SceneObject;
    // Optional world mesh object used by scan visualization setup.
    @input @allowUndefined worldMeshObj?: SceneObject;
    // Confetti VFX SceneObject (from Confetti VFX 2.lspkg). Kept disabled at startup and
    // enabled the instant the player wins so the VFX bursts behind the WIN screen. The
    // VFX manages its own particle lifetime — we just flip enabled on/off.
    @input @allowUndefined confettiVfxObject?: SceneObject;
    // Bitmoji crowd prefab spawned at the finish line (two instances, one on each side
    // of the arch, facing inward). Optional — if unwired the crowd simply does not spawn.
    @input @allowUndefined crowdPrefab?: ObjectPrefab;
    // Pre-created Bitmoji 3D crowd slots wired in scene. Each slot has its Bitmoji 3D
    // component configured for FRIEND_BY_INDEX with indices 0..3. spawnCrowds enables
    // and positions them; destroyMarkers disables them. Slots whose friend index does
    // not exist render no avatar — silently invisible, no crash. Declared as four
    // separate @inputs (not an array) because Lens Studio's MCP `SetLensStudioProperty`
    // does not support setting array-of-reference @inputs reliably.
    @input @allowUndefined crowd0?: SceneObject;
    @input @allowUndefined crowd1?: SceneObject;
    @input @allowUndefined crowd2?: SceneObject;
    @input @allowUndefined crowd3?: SceneObject;
    private readonly countdownDuration: number = 3.0;
    private readonly resultDisplayDuration: number = 4.0;
    // 0.6s gives the tape snap a readable dramatic beat without delaying the race result flow.
    private readonly finishSlowMoDuration: number = 0.6;
    // After the ghost crosses the tape, the race stays alive so the player can
    // also finish and save their real time. If they walk away instead of
    // finishing, this safety timer auto-fires finishRace with a DNF time so we
    // don't leak the Playing state forever. 60 s is generous — covers normal
    // catch-up + the user fumbling for the menu.
    private ghostWinDnfEvt: any = null;
    private static readonly GHOST_WIN_DNF_SEC: number = 60;
    // Set true once we've stopped the ghost's run animation during a ghost-win
    // continuation. Without this guard the null-frame branch in
    // updatePlaybackState would call stopAnimation every frame for 60 s.
    // Reset to false in startPlayback before every race.
    private ghostStoppedForContinuation: boolean = false;
    // 35% keeps forward motion visible while making the finish break feel like a brief impact shot.
    private readonly finishSlowMoScale: number = 0.35;

    private state: GhostRunnerState = "Idle";
    private poses: GhostPose[] = [];
    // STABLE per-route base poses (the original recording). When user picks
    // an attempt via Selection, `this.poses` swaps to the attempt's racePoses
    // (so the ghost replays the attempt), but routeBasePoses always tracks the
    // BASE recording. Used to anchor the start/finish markers + finish-line
    // arming so they don't drift when an attempt ran slightly off-route.
    private routeBasePoses: GhostPose[] = [];
    private countdownStartTime: number = 0;
    private countdownOverlayStarted: boolean = false;
    private raceStartTime: number = 0;
    private isSaving: boolean = false;
    // The most-recent anchor save promise still in flight for the current recording.
    // Set when tryAnchorSaveWithTimeout fires saveAnchor; cleared when it resolves
    // OR when the recording starts/ends. Subsequent Stop retries reuse this promise
    // rather than calling createAndSaveAnchor again — preventing orphan cloud anchors
    // when an offline save eventually completes. (Codex round 2 bug #C7.)
    private pendingAnchorSavePromise: Promise<string | null> | null = null;
    // getTime() seconds when pendingAnchorSavePromise was created. If a save sits
    // longer than ANCHOR_SAVE_MAX_AGE_S, we treat it as hung (e.g. SDK never
    // resolves on a flaky cell signal) and discard the promise so the next Stop
    // press can kick off a fresh save instead of waiting forever on a dead one.
    private pendingAnchorSaveStartedAt: number = 0;
    // Monotonic token for each createAndSaveAnchor attempt. The promise's
    // .then/.catch capture their own token at registration time and only mutate
    // pendingAnchorSavePromise bookkeeping if their token still matches the
    // current one. This prevents an abandoned save (discarded via the stale-age
    // check, or superseded by a fresh retry) from wiping out a newer in-flight
    // save's bookkeeping when it eventually resolves. (Codex round 4 bug #R4-B2.)
    private pendingAnchorSaveToken: number = 0;
    // anchorId from a createAndSaveAnchor that resolved AFTER the 8s timeout had
    // already returned the user to Paused. Without this, the late success was
    // discarded and the next Stop press created a SECOND cloud anchor. We stash
    // the id here so the next tryAnchorSaveWithTimeout call uses it instead of
    // firing another save. Cleared on startRecording / successful claim.
    // Token-tagged so that if two saves both succeed late (e.g. stale-discard
    // path + a fresh save both eventually resolve), the higher-token id wins
    // deterministically rather than depending on resolve order. (Codex round 4
    // bug #R4-B1 + round 5 #R5-B1.)
    private lateResolvedAnchorId: { token: number; id: string } | null = null;
    private static readonly ANCHOR_SAVE_MAX_AGE_S: number = 30;
    private lastRecordedRunId: string | null = null;
    private lastRecordedTime: number = 0;
    // ID of the run currently loaded for playback. Captured in loadAndRaceBestRun so
    // finishRace can write back PB / lastRaceTime via GhostStorage.updateRaceTime.
    private racingRunId: string | null = null;
    // Y baselines captured at race-start so the ghost preserves the recorded
    // Y delta (stairs, hills) while still seating itself at the racer's current
    // eye level. applyPose computes ghost.y = (pose.y - ghostYBaselineRec) +
    // ghostYBaselineCam. Without this the ghost was locked to current camera Y
    // every frame, flattening all altitude changes from the recording.
    private ghostYBaselineRec: number = 0;
    private ghostYBaselineCam: number = 0;
    private checkedCachedAnchors: boolean = false;
    private flashTimer: number = 0;
    private resultTimer: number = 0;
    private hasSavedRuns: boolean = false;
    private foundAnchorRunId: string | null = null;
    private foundAnchorPose: mat4 | null = null;
    private scanPurpose: string = "";
    private anchorTransform: mat4 | null = null;
    // The most recent finished-race attempt id, captured in finishRace so the
    // NameRace screen can rename it via RaceAttemptStore.renameAttempt.
    // runId is captured alongside because rename is per-runId scoped.
    private lastAttemptId: string | null = null;
    private lastAttemptRunId: string | null = null;
    // Captured at recording start so spatial anchors describe the route origin, not wherever the user stops.
    private recordingStartTransform: mat4 | null = null;

    // SIK hand references are optional because the app can still record head motion if hands are unavailable.
    private leftHand: any = null;
    private rightHand: any = null;
    private handsReady: boolean = false;

    // Subsystems are initialized in onAwake after Lens Studio has resolved @input references.
    private avatar: GhostAvatar | null = null;
    private uiManager: UIManager | null = null;
    private scanRing: ScanRingUI | null = null;
    private footprintMgr!: GhostFootprints;
    private markerMgr!: GhostMarkers;
    private breakBurst!: GhostBreakBurst;
    private finishLine!: GhostFinishLine;
    private recorder!: GhostRecorder;
    // Separate recorder instance for the RACE side — captures the player's
    // per-frame poses during Countdown→Playing→finishRace so we can persist them
    // in RaceAttemptStore v2 (alongside the matched anchor's world pose and the
    // player's final VIO transform). Reuses GhostRecorder unchanged; the field
    // is intentionally separate from `this.recorder` so race recording can't
    // collide with the original-route recording state.
    private raceRecorder!: GhostRecorder;
    // Snapshots captured at race start and finish for the v2 schema. Stored on
    // the runner so finishRace can read them after a slow-mo delay (which
    // happens many frames after the snapshot points).
    private raceStartAnchorMat: number[] | null = null;
    private raceFinishCameraMat: number[] | null = null;
    // Race-scoped copies of the matched anchor info. Needed because
    // processAnchorMatch nulls foundAnchorRunId/foundAnchorPose BEFORE the
    // race transitions to Playing — without these, raceStartAnchorMat would
    // always be null (Codex MEDIUM finding) AND handleAnchorLost could not
    // distinguish the active racing anchor from unrelated cached anchors
    // (Codex MEDIUM, also breaks my earlier anchor-lost fix). Set in
    // processAnchorMatch, cleared in stopPlayback / finishRace.
    private racingAnchorId: string | null = null;
    private racingAnchorPose: mat4 | null = null;
    private playback!: GhostPlayback;
    private scanFlow!: GhostScanFlow;
    private prevPlayerWorldPos: vec3 | null = null;
    private prevGhostWorldPos: vec3 | null = null;
    private slowMoActive: boolean = false;
    private slowMoEndTime: number = 0;
    // Set true in the ribbon-break callback. After the slow-mo grace expires, playback
    // is force-ended so finishRace fires immediately rather than dragging on for the
    // remaining seconds of the recorded route. While true, the live gap HUD is also
    // suppressed (race outcome is locked — showing a changing gap would mislead).
    private raceDecided: boolean = false;
    private finishWinner: "player" | "ghost" | null = null;
    private userFinishTime: number = 0;
    // Time the ghost broke the finish ribbon, captured from playback.getPlaybackElapsed
    // in the breakTape callback. Used so the results card shows a meaningful ghost time
    // (the time at which the ghost's recorded run reached the tape) rather than the
    // full recorded duration, which may extend past the finish line and mislead the user
    // into thinking ghost ran slower than they did. 0 = ghost didn't cross (user won).
    private ghostFinishTime: number = 0;

    // ═══ INITIALIZATION ═══

    onAwake(): void {
        this.createEvent("UpdateEvent").bind(this.onUpdate.bind(this));
        this.createEvent("LateUpdateEvent").bind(() => {
            this.avatar?.lateUpdate();
            if (this.avatar) {
                // Sync ground offset every frame, regardless of whether userHeight equals
                // the default 170. The previous `if (h !== 170)` guard meant markers stayed
                // at GhostMarkers' own default (-155) whenever auto-detect didn't fire,
                // floating poles 15cm above the floor.
                const h = this.avatar.getUserHeight();
                this.footprintMgr.groundYOffset = -h;
                this.markerMgr.groundYOffset = -h;
                // Crowd scale follows user height. startPlayback samples this once but the
                // auto-height detector usually hasn't locked yet at race-start, so without
                // this line crowds stay at the 170 cm default for the whole race. refreshCrowdPositions
                // recomputes the world scale each frame from this field, so it picks up new values live.
                this.markerMgr.crowdScaleHeight = h;
            }
            // Bob the finish-line crowds every frame so they feel alive. update() is a
            // no-op when no crowds are spawned, so it's safe to call unconditionally.
            this.markerMgr?.update();
            // Anchor drift: if the finish marker is alive, re-derive crowd anchor-relative
            // positions every frame so they follow the arch even when Snap's VPS corrects
            // the anchor pose mid-race.
            if (this.markerMgr) {
                const poles = this.markerMgr.getFinishPolePositions();
                if (poles) {
                    const finishMid = new vec3((poles.a.x + poles.b.x) / 2, poles.a.y, (poles.a.z + poles.b.z) / 2);
                    const acrossX = poles.b.x - poles.a.x;
                    const acrossZ = poles.b.z - poles.a.z;
                    const forwardX = -acrossZ;
                    const forwardZ = acrossX;
                    const fLen = Math.sqrt(forwardX * forwardX + forwardZ * forwardZ);
                    if (fLen > 0.001) {
                        const finishRot = quat.lookAt(new vec3(forwardX / fLen, 0, forwardZ / fLen), vec3.up());
                        this.markerMgr.refreshCrowdPositions(finishMid, finishRot);
                    }
                }
            }
            // Periodically re-trigger Sad/Crying face emotes so they stay visible for
            // the whole duration the ghost should look that way (Bitmoji emotes are
            // one-shot and decay to neutral otherwise).
            this.avatar?.tickFaceLoop();
        });
        this.setupHandTracking();

        this.footprintMgr = new GhostFootprints(this.getSceneObject(), this.leftFootprintPrefab || null, this.rightFootprintPrefab || null);
        this.markerMgr = new GhostMarkers(this.getSceneObject(), this.startMarkerPrefab || null, this.finishMarkerPrefab || null, this.crowdPrefab || null);
        // Confetti VFX should be off whenever we are not actively celebrating a win.
        // The VFX prefab starts enabled by default; disable here so it doesn't burst
        // during menu / scan / recording / countdown / playing.
        if (this.confettiVfxObject) {
            try { this.confettiVfxObject.enabled = false; } catch (e) {}
        }
        this.breakBurst = new GhostBreakBurst();
        const finishAudioCues = this.audioCues || ({ playTapeSnap: () => {}, playTapeCheer: () => {} } as GhostAudioCues);
        this.finishLine = new GhostFinishLine(finishAudioCues);
        this.finishLine.setBurst(this.breakBurst);
        this.clearRaceSceneObjects();
        this.recorder = new GhostRecorder(this.cameraObject, this.leftHand, this.rightHand);
        this.raceRecorder = new GhostRecorder(this.cameraObject, this.leftHand, this.rightHand);
        this.playback = new GhostPlayback(this.ghostRoot, this.cameraObject);
        this.scanFlow = new GhostScanFlow();

        if (this.ghostAvatar) {
            this.avatar = new GhostAvatar(this.ghostAvatar, this.bitmojiLoader || undefined, this.cameraObject);
            this.avatar.setup();
            if (this.faceAnimator) {
                this.avatar.setFaceAnimatorOverride(this.faceAnimator);
            }
        }

        if (this.anchorManager) {
            this.anchorManager.onFoundAnchor = (id: string, pose: mat4) => {
                print("GhostRunner: >>> onFoundAnchor callback fired id=" + id + " state=" + this.state);
                this.handleAnchorFound(id, pose);
            };
            this.anchorManager.onLostAnchor = (id: string) => {
                this.handleAnchorLost(id);
            };
            print("GhostRunner: anchor manager wired");
        }

        this.createEvent("OnStartEvent").bind(() => {
            this.setupButtons();
            this.setupUIManager();
            if (this.uiManager) {
                this.uiManager.showScreen("Menu");
            }
            this.disableOldScanGuide();
        });

        this.ghostRoot.enabled = false;
        if (this.ghostTrail) { this.ghostTrail.enabled = false; }
        this.setHandSpheresVisible(false);

        // NOTE: clearAllRuns() was here for testing — removed before shipping

        this.checkSavedRuns();
        this.dumpRunIndex();
        this.setState("Menu");
        this.updateStatusText();
    }

    private setupHandTracking(): void {
        try {
            this.leftHand = SIK.HandInputData.getHand("left");
            this.rightHand = SIK.HandInputData.getHand("right");
            this.handsReady = true;
            print("GhostRunner: SIK hands ready");
        } catch (e) {
            print("GhostRunner: SIK failed: " + e);
        }
    }

    private setHandSpheresVisible(vis: boolean): void {
        if (this.ghostLeftHandSpheres) { for (const s of this.ghostLeftHandSpheres) { s.enabled = vis; } }
        if (this.ghostRightHandSpheres) { for (const s of this.ghostRightHandSpheres) { s.enabled = vis; } }
    }

    // Fires when an already-Found anchor reports tracking lost. We only care if
    // it's the anchor the current race is bound to (racingAnchorId) AND we're
    // in Countdown / Playing — in those states, anchorTransform feeds projection
    // math (transformPos / cacheProjections), and continuing to project against
    // a stale transform makes the gap-HUD and ghost position drift silently.
    // Abort the race. For Selection / NameRace / Menu / Recording etc., a lost
    // cached anchor is harmless background noise — AnchorManager already removed
    // it from the cache. racingAnchorId is captured in processAnchorMatch and
    // cleared in stopPlayback/finishRace.
    private handleAnchorLost(anchorId: string): void {
        if (!this.racingAnchorId || anchorId !== this.racingAnchorId) {
            return;
        }
        if (this.state !== "Countdown" && this.state !== "Playing") {
            print("GhostRunner: racing anchor " + anchorId + " lost but state=" + this.state + " — no abort");
            return;
        }
        print("GhostRunner: *** RACING ANCHOR LOST mid-race *** id=" + anchorId + " — aborting");
        if (this.uiManager) {
            this.uiManager.showToast("Tracking lost · race cancelled", 3);
        }
        try { this.stopPlayback(); } catch (e) { print("GhostRunner: stopPlayback after lost-anchor failed: " + e); }
    }

    private handleAnchorFound(anchorId: string, anchorPose: mat4): void {
        const ap = anchorPose.column3;
        print("GhostRunner: handleAnchorFound id=" + anchorId + " state=" + this.state + " pose=(" + ap.x.toFixed(1) + "," + ap.y.toFixed(1) + "," + ap.z.toFixed(1) + ")");
        if (this.state !== "ScanForRace") {
            print("GhostRunner: anchor ignored — state=" + this.state + " (need ScanForRace). Anchor is cached for later.");
            return;
        }
        if (this.foundAnchorRunId) {
            print("GhostRunner: already have a match (" + this.foundAnchorRunId + "), skipping this anchor");
            return;
        }
        const runId = GhostStorage.findRunByAnchorId(anchorId);
        if (runId) {
            print("GhostRunner: *** ANCHOR MATCHED *** run=" + runId + " anchorId=" + anchorId);
            this.foundAnchorRunId = runId;
            this.foundAnchorPose = anchorPose;
        } else {
            print("GhostRunner: anchor " + anchorId + " has no matching run (orphan anchor)");
        }
    }

    // ═══ UPDATE LOOP ═══

    private onUpdate(): void {
        const dt = getDeltaTime();

        if (this.resultTimer > 0) {
            this.resultTimer -= dt;
            if (this.resultTimer <= 0) {
                this.resultTimer = 0;
                // When UIManager is active, don't auto-return; the results buttons own the next transition.
                if (!this.uiManager) { this.goToMenuOrIdle(); }
            }
            return;
        }
        if (this.flashTimer > 0) {
            this.flashTimer -= dt;
            if (this.flashTimer <= 0) { this.flashTimer = 0; this.updateStatusText(); }
        }

        // Update footprint fade-out/scale-in animations every frame during playback
        if (this.state === "Playing" || this.state === "Countdown") {
            this.footprintMgr.updateFade(getTime());
        }

        if (this.state === "ScanForRecord") { this.updateScanForRecord(dt); }
        else if (this.state === "ScanForRace") { this.updateScanForRace(dt); }
        else if (this.state === "Recording") { this.updateRecordingState(dt); }
        else if (this.state === "Paused") { this.updatePausedState(dt); }
        else if (this.state === "Countdown") { this.updateCountdown(); }
        else if (this.state === "Playing") { this.updatePlaybackState(dt); }
    }

    // ═══ SCAN FLOW ═══

    private beginScan(purpose: string): void {
        // Scan can be entered from menu, results, or fallback flows. Clear transient route visuals each time.
        this.clearRaceSceneObjects();
        this.scanPurpose = purpose;
        this.foundAnchorRunId = null;
        this.foundAnchorPose = null;
        this.anchorTransform = null;
        this.checkedCachedAnchors = false;
        const camPos = this.cameraObject.getTransform().getWorldPosition();
        this.scanFlow.beginScan(camPos);
        this.audioCues?.playScanSound();
        // Only use old scan guide if ScanRingUI is not available
        if (!this.scanRing) {
            this.scanGuide?.beginScan();
        }
        this.setState(purpose === "record" ? "ScanForRecord" : "ScanForRace");
        this.updateStatusText();
        this.hideButtons();

        // Pre-prime foundAnchorRunId from the anchor cache for the race flow. The
        // anchor manager's onFound listener fires during Menu state too, but
        // handleAnchorFound's `state !== "ScanForRace"` gate drops those events,
        // so a perfectly valid match was previously discovered only by the
        // finalizeScanForRace() sweep at scan completion (3-15s later). Now we
        // sweep the cache immediately on Race-button press so the ScanRing-complete
        // callback finds foundAnchorRunId already set and processes the match
        // without an extra round-trip. (Codex round 7 bug #R7-B1.)
        //
        // Selection rule (also matches finalizeScanForRace): among anchors in
        // range (500 cm) whose anchorId maps to a saved run, pick the one with
        // the LOWEST bestRaceTime (the user's PB run on this route). Falls back
        // to closest-distance only when none of the candidates have ever been
        // raced. This is what makes "race again" race the user's PB recording
        // rather than always loading whichever anchor was nearest by a hair.
        if (purpose === "race" && this.anchorManager) {
            const cached = this.anchorManager.getCachedAnchors();
            const primed = GhostRunner.selectAnchorForRace(cached, camPos);
            if (primed) {
                this.foundAnchorRunId = primed.runId;
                this.foundAnchorPose = primed.pose;
                print("GhostRunner: beginScan pre-primed anchor " + primed.anchorId.substring(0, 8) + " (run=" + primed.runId + ", dist=" + primed.dist.toFixed(0) + "cm, pb=" + (isFinite(primed.bestRaceTime) ? primed.bestRaceTime.toFixed(2) + "s" : "none") + ")");
            }
        }

        // Launch scan ring UI
        if (!this.scanRing) {
            this.scanRing = new ScanRingUI(
                this.getSceneObject().getComponent("Component.ScriptComponent") as ScriptComponent,
                this.cameraObject,
                this.userHeight
            );
        }
        this.scanRing.startScan(() => {
            print("GhostRunner: ScanRing complete — proceeding with " + this.scanPurpose);
            if (this.scanPurpose === "record") {
                this.startRecording();
                this.showFlash(">>> RECORDING <<<\nWalk your route!");
            } else if (this.scanPurpose === "race") {
                // Scan done — process stored anchor match or check cached anchors
                if (this.foundAnchorRunId) {
                    this.processAnchorMatch();
                } else {
                    this.finalizeScanForRace();
                }
            }
        });

        print("GhostRunner: scanning for " + purpose);

        if (purpose === "race") {
            // print("GhostRunner: scan started — will check anchors after 3s, VIO fallback after timeout");
        }
    }

    private updateScanForRecord(dt: number): void {
        const camPos = this.cameraObject.getTransform().getWorldPosition();
        const camFwd = this.cameraObject.getTransform().forward;
        this.scanFlow.update(camPos, camFwd, dt);

        const mp = this.scanFlow.getMovementProgress();
        const ap = this.scanFlow.getAngleCoverageProgress();
        const q = this.scanFlow.getScanQuality();
        if (!this.scanRing) { this.scanGuide?.updateScanProgress(mp, ap, q); }

        if (this.scanFlow.isTimedOut()) {
            if (this.scanRing) { this.scanRing.cancelScan(); }
            else { this.scanGuide?.endScan(); }
            this.startRecording();
            this.showFlash(">>> RECORDING <<<\nWalk your route!");
            return;
        }
        if (this.flashTimer <= 0 && this.statusText && !this.uiManager) {
            // statusText is the fallback HUD. When UIManager exists, it owns the visible status surfaces.
            this.statusText.text = GhostHud.buildScanGuidanceText("record", mp, ap, q, this.scanFlow.getElapsed(), this.scanFlow.getTimeout());
        }
    }

    private updateScanForRace(dt: number): void {
        // DON'T process anchor immediately — let scan ring finish so user sees world mesh visualization
        // Anchor match is stored in foundAnchorRunId and processed when scan completes via onComplete callback

        const camPos = this.cameraObject.getTransform().getWorldPosition();
        const camFwd = this.cameraObject.getTransform().forward;
        this.scanFlow.update(camPos, camFwd, dt);

        if (this.scanFlow.isTimedOut()) {
            if (this.scanRing) { this.scanRing.cancelScan(); }
            else { this.scanGuide?.endScan(); }
            this.finalizeScanForRace();
            return;
        }
    }

    private processAnchorMatch(): void {
        if (!this.foundAnchorRunId) return;
        print("GhostRunner: === PROCESSING ANCHOR MATCH === run=" + this.foundAnchorRunId);

        if (this.foundAnchorPose) {
            // Playback and start/finish markers need a world-space route transform, so wait for
            // anchor.onFound before using the anchor pose to transform the saved route origin.
            const run = GhostStorage.loadRun(this.foundAnchorRunId);
            const origin = run ? this.resolveRecordedAnchorOrigin(run) : null;
            if (origin) {
                this.anchorTransform = this.foundAnchorPose.mult(origin.transform.inverse());
                const ap = this.foundAnchorPose.column3;
                const rp = origin.transform.column3;
                const xp = this.anchorTransform.column3;
                print("GhostRunner: CROSS-SESSION alignment computed using " + origin.source);
                print("GhostRunner:   anchorNow=(" + ap.x.toFixed(1) + "," + ap.y.toFixed(1) + "," + ap.z.toFixed(1) + ")");
                print("GhostRunner:   recOrigin=(" + rp.x.toFixed(1) + "," + rp.y.toFixed(1) + "," + rp.z.toFixed(1) + ")");
                print("GhostRunner:   transform=(" + xp.x.toFixed(1) + "," + xp.y.toFixed(1) + "," + xp.z.toFixed(1) + ")");
            } else {
                print("GhostRunner: no recorded anchor origin available — cannot align cross-session");
                this.anchorTransform = null;
            }
        } else {
            this.anchorTransform = null;
        }

        this.playback.setRouteTransform(this.anchorTransform);
        // Copy the matched anchor into race-scoped state BEFORE clearing the
        // scan-scoped fields below. Without this, handleAnchorLost (which
        // compares against this.racingAnchorId) and the raceStartAnchorMat
        // snapshot at Countdown→Playing both see null and silently no-op.
        const matchedAnchorId = (() => {
            // foundAnchorRunId is the runId; lookup the anchorId via storage.
            const idx = GhostStorage.getRunIndex();
            for (const r of idx.runs) {
                if (r.id === this.foundAnchorRunId && r.anchorId) { return r.anchorId; }
            }
            return null;
        })();
        this.racingAnchorId = matchedAnchorId;
        this.racingAnchorPose = this.foundAnchorPose;
        // Branch: if 2+ saved attempts on this route → show Race Selection so
        // user picks which prior performance to race against. Otherwise (0 or
        // 1 attempts) race directly. dispatchPostScan handles the routing.
        this.dispatchPostScan(this.foundAnchorRunId);
        this.foundAnchorRunId = null;
        this.foundAnchorPose = null;
    }

    // Routes the just-matched scan to either Race Selection (2+ attempts) or
    // directly into countdown (0/1 attempts — nothing to choose between).
    // Storage failures (preview without persistent store) return empty list
    // → falls through to direct race, never strands the user.
    //
    // Selection screen uses the visually-approved dynamic-text layout PLUS
    // invisible UIKit hit-target buttons (selTabRecent/Best/Back/Row0..2)
    // layered underneath each visible row for pinch detection. The dynamic
    // Text SceneObjects render the rich layout; the zero-alpha UIKit buttons
    // catch the pinch and feed wireSelectionInteractables.
    private static readonly SELECTION_ENABLED: boolean = true;

    // Flatten a mat4 to a 16-float column-major array for JSON persistence.
    // Mirrors the originArr packing GhostRunner.stopRecording uses at line ~880
    // when handing anchorOriginTransform to GhostStorage.saveRun. Centralized here
    // so race-side captures (raceStartAnchorMat, raceFinishCameraMat) stay
    // byte-compatible with the recording-side format.
    private static flattenMat4(m: mat4): number[] {
        return [
            m.column0.x, m.column0.y, m.column0.z, m.column0.w,
            m.column1.x, m.column1.y, m.column1.z, m.column1.w,
            m.column2.x, m.column2.y, m.column2.z, m.column2.w,
            m.column3.x, m.column3.y, m.column3.z, m.column3.w,
        ];
    }
    private dispatchPostScan(runId: string): void {
        let attempts: RaceAttempt[] = [];
        try { attempts = RaceAttemptStore.getAttemptsForRun(runId); }
        catch (e) { print("GhostRunner: dispatchPostScan — getAttemptsForRun failed: " + e); }
        // Show Selection whenever there's at least 1 race attempt — total rows
        // become BASE + N attempts ≥ 2 (per user spec: "every recording counts
        // as 1, plus 1 race = 2, list both"). With 0 attempts, nothing to
        // choose between — race the base directly.
        if (attempts.length < 1 || !this.uiManager || !GhostRunner.SELECTION_ENABLED) {
            print("GhostRunner: dispatchPostScan — " + attempts.length + " attempt(s), racing base directly (selectionEnabled=" + GhostRunner.SELECTION_ENABLED + ")");
            this.loadAndRaceBestRun(runId);
            return;
        }
        print("GhostRunner: dispatchPostScan — " + attempts.length + " attempts + 1 base path, showing Race Selection");

        const onSelect = (att: RaceAttempt) => {
            // BASE row is tagged with a synthetic attempt whose id starts with
            // "__base__" — route to loadAndRaceBestRun. Real attempts route to
            // loadAndRaceAttempt which uses att.racePoses for the ghost.
            if (this.uiManager) { this.uiManager.hideSelectionScreen(); }
            if (att.id === "__base__" || (att as any).__isBase) {
                print("GhostRunner: Selection picked BASE PATH for run " + runId);
                this.selectedAttempt = null;
                this.loadAndRaceBestRun(runId);
            } else {
                print("GhostRunner: Selection picked attempt " + att.id + " ('" + att.name + "')");
                this.selectedAttempt = att;
                this.loadAndRaceAttempt(runId, att);
            }
        };
        const onBack = () => {
            print("GhostRunner: Selection back-link pressed");
            if (this.uiManager) {
                this.uiManager.hideSelectionScreen();
                this.uiManager.showScreen("Menu");
            }
            this.setState("Menu");
        };
        const onDelete = (att: RaceAttempt) => {
            // BASE row can't be deleted (it's synthetic). Selection screen
            // already gates its delete hit-target by __isBase, but guard at
            // the runner side too in case of races/wiring drift.
            if (att.id === "__base__" || (att as any).__isBase) { return; }
            try {
                RaceAttemptStore.deleteAttempt(runId, att.id);
                if (this.uiManager) { this.uiManager.showToast("Race deleted", 2); }
            } catch (e) {
                print("GhostRunner: deleteAttempt failed: " + e);
                if (this.uiManager) { this.uiManager.showToast("Delete failed", 2); }
                return;
            }
            // Pull the latest list and refresh the screen. If the last attempt
            // for this route was just removed, fall back to a BASE-only screen.
            const remaining = RaceAttemptStore.getAttemptsForRun(runId);
            if (this.uiManager) {
                this.uiManager.buildSelectionScreen(remaining, { onSelect, onBack, onDelete }, {
                    tabRecent: this.selTabRecent || null,
                    tabBest:   this.selTabBest || null,
                    backBtn:   this.selBackBtn || null,
                    rowSlots:  [this.selRow0 || null, this.selRow1 || null, this.selRow2 || null],
                    deleteSlots: [this.selDelRow0 || null, this.selDelRow1 || null, this.selDelRow2 || null],
                });
            }
            this.wireSelectionInteractables(onSelect, onBack, onDelete);
        };

        this.uiManager.buildSelectionScreen(attempts, { onSelect, onBack, onDelete }, {
            tabRecent: this.selTabRecent || null,
            tabBest:   this.selTabBest || null,
            backBtn:   this.selBackBtn || null,
            rowSlots:  [this.selRow0 || null, this.selRow1 || null, this.selRow2 || null],
            deleteSlots: [this.selDelRow0 || null, this.selDelRow1 || null, this.selDelRow2 || null],
        });
        this.uiManager.showScreen("Selection");
        this.setState("Selection");
        this.wireSelectionInteractables(onSelect, onBack, onDelete);
    }

    // Attaches SIK pinch handlers to the Selection screen's tagged children
    // (rows, RECENT/BEST TIME tabs, BACK TO MENU link). Tabs trigger setSort
    // which destroys + rebuilds the row SceneObjects — so we re-wire after.
    // Always wires the back link (even with no onBack) to a Menu fallback so
    // the user is never stranded if a caller forgets the callback.
    private wireSelectionInteractables(onSelect: (att: RaceAttempt) => void, onBack: () => void, onDelete?: (att: RaceAttempt) => void): void {
        if (!this.uiManager) { return; }
        const screen = this.uiManager.getSelectionScreen();
        if (!screen) { return; }
        const tabs = screen.getTabObjects();
        if (tabs.recent) {
            this.wireButton(tabs.recent, "SelTabRecent", () => {
                screen.setSort("recent");
                this.wireSelectionInteractables(onSelect, onBack, onDelete);
            });
        }
        if (tabs.best) {
            this.wireButton(tabs.best, "SelTabBest", () => {
                screen.setSort("best");
                this.wireSelectionInteractables(onSelect, onBack, onDelete);
            });
        }
        for (const row of screen.getRowObjects()) {
            const att = (row as any).__attempt as RaceAttempt | undefined;
            if (!att) { continue; }
            this.wireButton(row, "SelRow_" + att.id.substring(0, 8), () => onSelect(att));
        }
        if (onDelete) {
            const dRows = screen.getDeleteRowObjects();
            print("GhostRunner: wireSelection — delete-slot SceneObjects from screen.getDeleteRowObjects() count=" + dRows.length);
            let wired = 0;
            for (const dRow of dRows) {
                const att = (dRow as any).__deleteAttempt as RaceAttempt | undefined;
                if (!att) {
                    print("GhostRunner: wireSelection — delete-slot '" + dRow.name + "' has no __deleteAttempt tag, skipping (disabled=" + !dRow.enabled + ")");
                    continue;
                }
                this.wireButton(dRow, "SelDel_" + att.id.substring(0, 8), () => {
                    print("GhostRunner: SelDel TAPPED for attempt '" + att.name + "' (id=" + att.id.substring(0, 8) + ")");
                    onDelete(att);
                });
                // Hover-enlarge for the ✕ glyph paired with this delete hit-
                // target. UIKit's RectangleButton exposes onHoverEnter /
                // onHoverExit on its script component — we look up the visual
                // SceneObject by attempt id and scale its transform on hover.
                // Token guard mirrors the __wireToken pattern used by
                // wireButton (search for "__wireToken" in this file) — SIK's
                // event lists are append-only, so without a token every
                // re-wire (tab change, sort change, after-delete rebuild)
                // would accumulate stale closures targeting destroyed visuals.
                try {
                    const visualX = screen.getDeleteVisualForAttempt(att);
                    const HOVER_SCALE = new vec3(1.6, 1.6, 1.0);
                    const NORMAL_SCALE = new vec3(1.0, 1.0, 1.0);
                    const myHoverToken = (((dRow as any).__hoverToken as number) || 0) + 1;
                    (dRow as any).__hoverToken = myHoverToken;
                    const scripts = dRow.getComponents("ScriptComponent") as any[];
                    for (let i = 0; i < scripts.length; i++) {
                        const sc = scripts[i];
                        if (!sc) { continue; }
                        const hoverEnter = sc.onHoverEnter;
                        const hoverExit = sc.onHoverExit;
                        if (hoverEnter && typeof hoverEnter.add === "function") {
                            hoverEnter.add(() => {
                                if ((dRow as any).__hoverToken !== myHoverToken) { return; }
                                try { visualX?.getTransform().setLocalScale(HOVER_SCALE); } catch (e) {}
                            });
                        }
                        if (hoverExit && typeof hoverExit.add === "function") {
                            hoverExit.add(() => {
                                if ((dRow as any).__hoverToken !== myHoverToken) { return; }
                                try { visualX?.getTransform().setLocalScale(NORMAL_SCALE); } catch (e) {}
                            });
                            break;
                        }
                    }
                } catch (e) {
                    print("GhostRunner: hover-enlarge wiring failed for " + att.id.substring(0, 8) + ": " + e);
                }
                wired++;
            }
            print("GhostRunner: wireSelection — wired " + wired + " delete-slot pinch+hover handlers");
        } else {
            print("GhostRunner: wireSelection — no onDelete callback passed, skipping delete-slot wiring");
        }
        const back = screen.getBackLinkObject();
        if (back) {
            // Defensive Menu fallback if onBack is somehow no-op.
            this.wireButton(back, "SelBack", () => {
                if (onBack) { onBack(); }
                else {
                    if (this.uiManager) { this.uiManager.hideSelectionScreen(); this.uiManager.showScreen("Menu"); }
                    this.setState("Menu");
                }
            });
        }
    }

    // Captured by Selection's onSelect, kept for a future Race-HUD subtitle
    // ("racing against: <name>"). Not consumed yet.
    private selectedAttempt: RaceAttempt | null = null;

    private resolveRecordedAnchorOrigin(run: { anchorOriginTransform?: number[]; poses: GhostPose[] }): { transform: mat4; source: string } | null {
        if (run.anchorOriginTransform) {
            const matrix = this.matrixFromStoredArray(run.anchorOriginTransform);
            if (matrix) {
                return { transform: matrix, source: "stored anchorOriginTransform" };
            }
            print("GhostRunner: invalid anchorOriginTransform length=" + run.anchorOriginTransform.length + " — trying pose[0] fallback");
        }

        if (run.poses.length > 0) {
            print("GhostRunner: missing anchorOriginTransform — using pose[0] legacy fallback");
            return { transform: this.matrixFromPose(run.poses[0]), source: "pose[0] legacy fallback" };
        }

        return null;
    }

    private matrixFromStoredArray(a: number[]): mat4 | null {
        if (a.length !== 16) { return null; }
        for (let i = 0; i < a.length; i++) {
            if (typeof a[i] !== "number" || !isFinite(a[i])) { return null; }
        }

        const m = new mat4();
        m.column0 = new vec4(a[0], a[1], a[2], a[3]);
        m.column1 = new vec4(a[4], a[5], a[6], a[7]);
        m.column2 = new vec4(a[8], a[9], a[10], a[11]);
        m.column3 = new vec4(a[12], a[13], a[14], a[15]);
        return m;
    }

    private matrixFromPose(pose: GhostPose): mat4 {
        const p = toV3(pose.p);
        const r = toQ(pose.r);
        const right = r.multiplyVec3(vec3.right());
        const up = r.multiplyVec3(vec3.up());
        const forward = r.multiplyVec3(vec3.forward());
        const m = new mat4();
        m.column0 = new vec4(right.x, right.y, right.z, 0);
        m.column1 = new vec4(up.x, up.y, up.z, 0);
        m.column2 = new vec4(forward.x, forward.y, forward.z, 0);
        m.column3 = new vec4(p.x, p.y, p.z, 1);
        return m;
    }

    private finalizeScanForRace(): void {
        // If anchor was already found during scan, process it now
        if (this.foundAnchorRunId) {
            this.processAnchorMatch();
            return;
        }

        print("GhostRunner: finalizeScanForRace — checking anchors now");

        if (this.anchorManager) {
            const cached = this.anchorManager.getCachedAnchors();
            const camPos = this.cameraObject.getTransform().getWorldPosition();
            print("GhostRunner: " + cached.length + " cached anchors, camPos=(" + camPos.x.toFixed(0) + "," + camPos.y.toFixed(0) + "," + camPos.z.toFixed(0) + ")");

            const primed = GhostRunner.selectAnchorForRace(cached, camPos);
            if (primed) {
                print("GhostRunner: selected matching anchor: " + primed.anchorId.substring(0, 8) + " at " + primed.dist.toFixed(0) + "cm (pb=" + (isFinite(primed.bestRaceTime) ? primed.bestRaceTime.toFixed(2) + "s" : "none") + ")");
                this.handleAnchorFound(primed.anchorId, primed.pose);
                if (this.foundAnchorRunId) {
                    this.processAnchorMatch();
                    return;
                }
            }
        }

        // If no anchor found, show error and return to menu.
        // VIO fallback was disabled (2026-04-26) because VIO coordinates reset each session.
        // Without an anchor match, we can't align the ghost to the real world.
        if (!this.foundAnchorRunId) {
            print("GhostRunner: no anchor found — returning to menu with error");
            this.goToMenuOrIdle();
            if (this.uiManager) {
                this.uiManager.showToast("No previous runs found · Return to where you recorded and try again", 4);
            } else {
                this.showFlash("No previous runs found\n\nReturn to where you\nrecorded and try again");
                this.flashTimer = 3.0;
            }
        }
    }

    // Pure helper. Given the anchor cache + current camera position, returns the
    // run we want to race. Selection: among anchors within 500 cm whose anchorId
    // maps to a saved run, prefer the run with the LOWEST bestRaceTime (the
    // user's PB on this route). Falls back to the closest unraced anchor when
    // none of the candidates have ever been raced. Both beginScan (pre-priming)
    // and finalizeScanForRace (scan-completion fallback) call this so a single
    // selection rule applies everywhere. Returns null when no eligible anchor
    // is in range. (Device-test fix: "race again uses first run vio" — now uses
    // the PB run consistently.)
    private static readonly ANCHOR_MATCH_THRESHOLD_CM: number = 500;
    private static selectAnchorForRace(
        cached: {id: string, pose: mat4}[],
        camPos: vec3,
    ): { anchorId: string, pose: mat4, runId: string, dist: number, bestRaceTime: number } | null {
        let best: { anchorId: string, pose: mat4, runId: string, dist: number, bestRaceTime: number } | null = null;
        for (const a of cached) {
            const ap = a.pose.column3;
            const dist = camPos.sub(new vec3(ap.x, ap.y, ap.z)).length;
            if (dist > GhostRunner.ANCHOR_MATCH_THRESHOLD_CM) { continue; }
            const runId = GhostStorage.findRunByAnchorId(a.id);
            if (!runId) { continue; }
            const bestRaceTime = GhostStorage.getBestRaceTime(runId);
            if (!best) {
                best = { anchorId: a.id, pose: a.pose, runId, dist, bestRaceTime };
                continue;
            }
            // Prefer lower bestRaceTime. When both are unraced (Infinity), prefer closest.
            if (bestRaceTime < best.bestRaceTime ||
                (bestRaceTime === best.bestRaceTime && dist < best.dist)) {
                best = { anchorId: a.id, pose: a.pose, runId, dist, bestRaceTime };
            }
        }
        return best;
    }

    // ═══ RECORDING ═══

    private startRecording(): void {
        if (!this.cameraObject || this.state === "Recording") { return; }
        this.audioCues?.playRecordStart();
        // Starting a new recording must remove any route artifacts left by a previous race attempt.
        this.clearRaceSceneObjects();
        // Drop any in-flight anchor save from the previous recording. The new
        // recording will create its own anchor on Stop. Bump the token so any
        // lingering .then/.catch from the old save sees a mismatch and skips
        // mutating the new recording's bookkeeping. Also clear any late-resolved
        // id from a prior attempt — that anchor belongs to the prior recording,
        // not this one.
        this.pendingAnchorSavePromise = null;
        this.pendingAnchorSaveStartedAt = 0;
        this.pendingAnchorSaveToken++;
        this.lateResolvedAnchorId = null;
        this.poses = [];
        this.ghostRoot.enabled = false;
        this.avatar?.setVisible(false);
        this.setHandSpheresVisible(false);
        // Capture the route origin now. Anchors need this start transform so future playback aligns
        // the saved route to where the runner began, not to the arbitrary stop position.
        this.recordingStartTransform = this.cameraObject.getTransform().getWorldTransform();
        this.recorder.startRecording();
        this.setState("Recording");
        this.showStopButton();
        const p = this.recordingStartTransform.column3;
        print("Recording started at (" + p.x.toFixed(1) + "," + p.y.toFixed(1) + "," + p.z.toFixed(1) + ") hands=" + (this.handsReady ? "Y" : "N"));
    }

    // Stop is gated on a successful spatial-anchor save. The anchor needs Snap Cloud
    // (internet) — saveAnchor() blocks 30+ seconds offline before erroring out, so we
    // wrap it in an 8-second timeout via Promise.race.
    //
    // Flow:
    //   - First press: try anchor save (8s). On success → finalize recorder, persist
    //     the run locally with the anchor, return to menu. On timeout → flip the
    //     `pendingStop` flag (pauses pose appending so the path doesn't keep growing),
    //     show a warning toast, stay in Recording state.
    //   - Subsequent presses while pendingStop: retry the anchor save with the same
    //     8s timeout. Each timeout re-shows the toast; first success unblocks.
    //
    // Per user spec: no local-only save fallback. If user closes the app without
    // ever connecting, the run is lost. This is intentional — a recording without
    // an anchor isn't useful for cross-session replay (the whole point of the game).
    private async stopRecording(): Promise<void> {
        if (this.isSaving) { return; }
        this.isSaving = true;
        try {
            // playRecordStop fires only on the COMMITTING press (when the anchor
            // save succeeds). Two reasons:
            // (1) Previously called BEFORE the try block — if it threw, isSaving
            //     stayed true forever and the Stop button died permanently.
            // (2) Previously called on every press, including failed offline retries
            //     from Paused state — user heard the stop sound 2x on the successful
            //     retry. Now it fires once, at the right moment.

            // Show "Saving..." feedback immediately. The anchor save can take up
            // to 15s on slow connections; without this, the Stop button appears
            // unresponsive. Toast duration 16s covers the timeout window plus a
            // frame for the result toast to replace it.
            if (this.uiManager) { this.uiManager.showToast("Saving...", 16); }
            else { this.showFlash("Saving..."); }

            // Try the cloud anchor save first. Until this returns successfully, we do
            // NOT finalize the recorder or persist the run.
            let anchorId: string | null = null;
            // Anchor session may still be initializing on cold start (initSession is
            // async and can take 8s+ on slow first launches). Surface that as a distinct
            // message — otherwise the user sees the generic "Connect to internet" toast
            // and thinks the lens has a connection problem when really they just need
            // to wait a moment and re-press Stop.
            // If the anchor session has PERMANENTLY failed (5 retries exhausted),
            // abort to Menu instead of Paused — Paused implies "retry to recover"
            // but the session will never recover this run. Drop the recording so
            // the user isn't stuck in an infinite "press Stop again" loop with
            // a misleading message. The user can record again from Menu, which
            // triggers a fresh AnchorManager retry cycle.
            if (this.anchorManager && this.anchorManager.initFailed) {
                print("GhostRunner: stop blocked — anchor service failed all init retries, aborting to Menu");
                this.poses = [];
                this.goToMenuOrIdle();
                if (this.uiManager) {
                    this.uiManager.showToast("⚠ Anchor service unavailable · check connection then try again", 5);
                } else {
                    this.showFlash("⚠ Anchor unavailable\ncheck connection");
                }
                return;
            }
            if (this.anchorManager && !this.anchorManager.isReady()) {
                this.setState("Paused");
                print("GhostRunner: stop blocked — anchor session not ready yet, state=Paused");
                if (this.uiManager) {
                    this.uiManager.showToast("Anchor service warming up · press Stop again in a sec", 6);
                } else {
                    this.showFlash("Anchor service warming up\npress Stop again");
                }
                return;
            }
            if (this.anchorManager && this.recordingStartTransform) {
                // 15s timeout (was 8s). Device test (2026-05-18): home/work WiFi
                // saved fine in <3s, but mobile hotspot consistently timed out
                // despite the device reporting "connected to internet" — hotspots
                // add 200-800ms per packet + slower upload, so anchor save needs
                // more headroom. The late-resolve claim mechanism still catches
                // anything that finishes after this window expires.
                anchorId = await this.tryAnchorSaveWithTimeout(this.recordingStartTransform, 15000);
            }

            if (!anchorId) {
                // Offline / failed. Transition to a dedicated Paused state so the
                // recorder.update is bypassed (path frozen) and the rest of the engine
                // knows we're not actively recording. The user retries by pressing Stop
                // again — same flow re-enters this function from the Paused state.
                this.setState("Paused");
                print("GhostRunner: stop blocked — anchor save unavailable, state=Paused");
                if (this.uiManager) {
                    this.uiManager.showToast("⚠ Connect to internet to save this run · closing the lens will lose your recording", 6);
                } else {
                    this.showFlash("⚠ Connect to internet\nto save — closing loses run");
                }
                return;
            }

            // Anchor saved → finalize the recorder and persist the run.
            // Committing press — play the stop sound now (not on failed retries).
            // Inner try/catch: an audio failure here MUST NOT abort the save flow
            // below. (Codex round 2 bug #C3.)
            try { this.audioCues?.playRecordStop(); } catch (e) { print("GhostRunner: playRecordStop error (non-fatal): " + e); }
            const result = this.recorder.stopRecording();
            if (!result) {
                this.poses = [];
                this.goToMenuOrIdle();
                this.showFlash("Too short!\nWalk further before stopping");
                return;
            }

            this.poses = result.poses.slice();
            print("Recorded " + result.poses.length + " poses | Route=" + result.distance.toFixed(1) + "cm");

            let originArr: number[] | undefined;
            if (this.recordingStartTransform) {
                const m = this.recordingStartTransform;
                originArr = [
                    m.column0.x, m.column0.y, m.column0.z, m.column0.w,
                    m.column1.x, m.column1.y, m.column1.z, m.column1.w,
                    m.column2.x, m.column2.y, m.column2.z, m.column2.w,
                    m.column3.x, m.column3.y, m.column3.z, m.column3.w,
                ];
            }

            let savedRunId: string | null = null;
            try {
                savedRunId = GhostStorage.saveRun(this.poses, result.distance, undefined, anchorId, originArr);
                if (savedRunId) {
                    this.hasSavedRuns = true;
                    this.lastRecordedRunId = savedRunId;
                    this.lastRecordedTime = Date.now();
                    print("GhostRunner: saved run " + savedRunId + " (anchor: " + anchorId + ")");
                }
            } catch (e) {
                print("GhostRunner: save failed: " + e);
                savedRunId = null;
            }

            this.goToMenuOrIdle();
            // Honest user feedback — earlier we always claimed "Run saved!" even
            // when GhostStorage returned null (store unavailable / quota /
            // blob-write throw). Toast now reflects actual durability.
            if (savedRunId) {
                const savedMsg = "Run saved! " + result.duration.toFixed(1) + "s · " + (result.distance / 100).toFixed(1) + "m";
                if (this.uiManager) { this.uiManager.showToast(savedMsg, 3); }
                else { this.showFlash(savedMsg); }
            } else {
                const failMsg = "⚠ Save failed · storage unavailable";
                if (this.uiManager) { this.uiManager.showToast(failMsg, 4); }
                else { this.showFlash(failMsg); }
            }
        } catch (e) {
            print("GhostRunner: stopRecording failed: " + e);
        } finally {
            this.isSaving = false;
        }
    }

    // Race the cloud anchor save against an N-ms timeout. Returns the anchorId on
    // success, null on timeout / error (effectively "offline").
    private async tryAnchorSaveWithTimeout(transform: mat4, timeoutMs: number): Promise<string | null> {
        // Did a previous attempt land late (after its timeout)? If so, use that
        // anchorId directly — creating a new cloud anchor would orphan the first
        // one and waste a save. Claim consumes the cache.
        if (this.lateResolvedAnchorId) {
            const claimed = this.lateResolvedAnchorId.id;
            this.lateResolvedAnchorId = null;
            print("GhostRunner: claimed late-resolved anchor from prior attempt: " + claimed);
            return claimed;
        }
        // Reuse an in-flight save from a prior failed attempt rather than launching
        // a fresh createAndSaveAnchor. Without this, every offline Stop press creates
        // a new cloud anchor; whichever lands first wins, the rest are orphaned.
        // BUT — if the previous save has been hanging for ANCHOR_SAVE_MAX_AGE_S the
        // SDK is almost certainly never going to resolve it (saw this on offline
        // hardware tests: the promise just sat forever). Drop it and let a fresh
        // attempt start so the user isn't deadlocked.
        const now = getTime();
        if (this.pendingAnchorSavePromise && (now - this.pendingAnchorSaveStartedAt) > GhostRunner.ANCHOR_SAVE_MAX_AGE_S) {
            print("GhostRunner: discarding stale anchor save promise (" + (now - this.pendingAnchorSaveStartedAt).toFixed(1) + "s old)");
            this.pendingAnchorSavePromise = null;
            this.pendingAnchorSaveStartedAt = 0;
            // Token unchanged here; the registration step below increments it,
            // which makes the discarded promise's callbacks no-op on the bookkeeping
            // fields AND on the lateResolvedAnchorId stash (Fix 1 round 6: stash gate
            // is `myToken === pendingAnchorSaveToken`, so the stale-discarded save's
            // late success silently drops its id rather than handing the wrong anchor
            // to a newer recording. The orphan anchor on Snap Cloud expires naturally.)
        }
        let anchorPromise: Promise<string | null>;
        if (this.pendingAnchorSavePromise) {
            anchorPromise = this.pendingAnchorSavePromise;
        } else {
            const myToken = ++this.pendingAnchorSaveToken;
            anchorPromise = this.anchorManager!.createAndSaveAnchor(transform).then(
                (id) => {
                    // Only mutate shared bookkeeping if we still own the slot. A retry
                    // could have started a newer save with a higher token; if so, the
                    // newer save owns pendingAnchorSavePromise and we must not clear it.
                    if (this.pendingAnchorSaveToken === myToken) {
                        this.pendingAnchorSavePromise = null;
                        this.pendingAnchorSaveStartedAt = 0;
                    }
                    // Stash any successful late id so the next retry can claim it
                    // instead of firing a redundant createAndSaveAnchor. Multiple gates:
                    //   (1) myToken === pendingAnchorSaveToken — only the latest save's
                    //       resolver is allowed to stash. Prevents a discarded-stale or
                    //       previous-recording's late success from leaking into the
                    //       current recording's claim path (Agent C "CRITICAL").
                    //   (2) stash only if no existing stash OR this token is newer —
                    //       deterministic when two late successes race on resolve order.
                    if (id && myToken === this.pendingAnchorSaveToken) {
                        if (!this.lateResolvedAnchorId || myToken > this.lateResolvedAnchorId.token) {
                            this.lateResolvedAnchorId = { token: myToken, id: id };
                        }
                    }
                    return id;
                },
                (err) => {
                    if (this.pendingAnchorSaveToken === myToken) {
                        this.pendingAnchorSavePromise = null;
                        this.pendingAnchorSaveStartedAt = 0;
                    }
                    print("GhostRunner: createAndSaveAnchor rejected: " + err);
                    return null;
                }
            );
            this.pendingAnchorSavePromise = anchorPromise;
            this.pendingAnchorSaveStartedAt = now;
        }
        let timeoutEvt: any = null;
        try {
            const timeoutPromise = new Promise<string | null>((resolve) => {
                timeoutEvt = this.createEvent("DelayedCallbackEvent");
                timeoutEvt.bind(() => resolve(null));
                timeoutEvt.reset(timeoutMs / 1000);
            });
            const result = await Promise.race([anchorPromise, timeoutPromise]);
            // Cancel the pending timer so it never fires into a dead Promise.
            // ScriptComponent doesn't expose a documented removeEvent API — only
            // SIK's UpdateDispatcher utility does — so an earlier attempt at
            // `(this as any).removeEvent(...)` was silently swallowed by try/catch.
            // `enabled = false` is enough: the event won't fire again, and a small
            // number of accumulated dead DelayedCallbackEvents per session is
            // negligible vs the implementation cost of pooling.
            if (timeoutEvt) {
                try { timeoutEvt.enabled = false; } catch (e) {}
            }
            // If we got the id via the await (not the late-cache), clear the cache
            // so a subsequent run never reuses this id.
            if (result) { this.lateResolvedAnchorId = null; }
            return result;
        } catch (e) {
            print("GhostRunner: tryAnchorSaveWithTimeout error: " + e);
            if (timeoutEvt) {
                try { timeoutEvt.enabled = false; } catch (e) {}
            }
            return null;
        }
    }

    private updateRecordingState(dt: number): void {
        this.recorder.updateRecording(dt);
        if (this.flashTimer <= 0 && this.statusText && !this.uiManager) {
            // Avoid writing legacy text over UIManager-managed screens.
            this.statusText.text = GhostHud.buildRecordingText(this.recorder.getElapsedTime(), this.recorder.getTotalDistance() / 100, this.recorder.getSpeed());
        }
        // Update graphical HUD
        if (this.uiManager) {
            const elapsed = this.recorder.getElapsedTime();
            const distKm = this.recorder.getTotalDistance() / 100000;
            // Speed in m/s. Pace (min/km) was misleading for short indoor races.
            const pSpeed = this.recorder.getPaceSpeed();
            let speedStr = "--";
            if (pSpeed > 10) {
                speedStr = (pSpeed / 100).toFixed(1) + " m/s";
            }
            this.uiManager.updateRecordingHud(elapsed, distKm, speedStr);
        }
    }

    // While Paused, do NOT call recorder.updateRecording — the path is frozen at the
    // pose count it had when Stop was first pressed. Player can still walk freely;
    // we just don't capture new samples. HUD is intentionally not updated either
    // (the elapsed-time / distance figures are frozen at the moment of stop).
    private updatePausedState(dt: number): void {
        // intentionally no-op for recorder
    }

    // ═══ PLAYBACK ═══

    private loadAndRaceBestRun(matchedRunId?: string): void {
        const bestId = GhostStorage.getBestRunId();
        const runId = matchedRunId || bestId || GhostStorage.getLastRunId();
        if (!runId) { this.showFlash("No saved runs"); this.goToMenuOrIdle(); return; }
        const run = GhostStorage.loadRun(runId);
        if (!run || run.poses.length < 2) { this.showFlash("Run data corrupt"); this.goToMenuOrIdle(); return; }
        this.poses = run.poses.slice();
        this.routeBasePoses = run.poses.slice();
        this.racingRunId = runId;
        const label = runId === bestId ? "PR" : "last";
        print("GhostRunner: loaded " + label + " BASE PATH run " + runId + " (" + run.poses.length + " poses, " + run.duration.toFixed(1) + "s)");
        this.startPlayback();
    }

    // Race against a specific RaceAttempt's recorded ghost (v2 schema's
    // racePoses) instead of the base recording. Anchor / finish-line setup
    // still comes from the route — the only thing that changes is which pose
    // stream feeds the ghost playback. Used by the Race Selection screen
    // when the user picks an attempt row (not the BASE PATH row).
    private loadAndRaceAttempt(runId: string, att: RaceAttempt): void {
        if (!runId) { this.showFlash("No saved runs"); this.goToMenuOrIdle(); return; }
        const run = GhostStorage.loadRun(runId);
        if (!run || run.poses.length < 2) { this.showFlash("Run data corrupt"); this.goToMenuOrIdle(); return; }
        const attemptPoses = att.racePoses;
        if (attemptPoses && attemptPoses.length >= 2) {
            this.poses = attemptPoses.slice();
            print("GhostRunner: loaded ATTEMPT " + att.id + " on run " + runId + " (" + attemptPoses.length + " racePoses, name='" + att.name + "', time=" + att.raceTime.toFixed(1) + "s)");
        } else {
            // v1 attempts and short-race attempts have no racePoses — fall
            // back to the base recording's poses but tell the user.
            this.poses = run.poses.slice();
            print("GhostRunner: attempt " + att.id + " has no racePoses — falling back to base path");
            if (this.uiManager) { this.uiManager.showToast("Replay data missing · racing base path", 3); }
        }
        // routeBasePoses ALWAYS tracks the BASE recording, regardless of which
        // pose stream feeds the ghost. Marker spawn + finish-line arming read
        // routeBasePoses so the finish position stays fixed per-route even when
        // the ghost is from an attempt that drifted off-route.
        this.routeBasePoses = run.poses.slice();
        this.racingRunId = runId;
        this.startPlayback();
    }

    private startPlayback(): void {
        // Playback may be entered after scanning, replaying from results, or recovering from stale state.
        // Clearing here keeps old markers/footprints from mixing with the newly loaded route.
        this.clearRaceSceneObjects();
        if (!this.ghostRoot || this.poses.length < 2) { this.goToMenuOrIdle(); return; }

        const rawStart = toV3(this.poses[0].p);
        const transformedStart = this.transformPos(rawStart);
        print("GhostRunner: startPlayback — rawStart=(" + rawStart.x.toFixed(1) + "," + rawStart.y.toFixed(1) + "," + rawStart.z.toFixed(1) + ") transformedStart=(" + transformedStart.x.toFixed(1) + "," + transformedStart.y.toFixed(1) + "," + transformedStart.z.toFixed(1) + ") anchorTransform=" + (this.anchorTransform ? "YES" : "NO"));

        const camPos = this.cameraObject.getTransform().getWorldPosition();
        const distToGhost = transformedStart.sub(camPos).length;
        print("GhostRunner: ghost start " + distToGhost.toFixed(1) + "cm from camera");

        // Capture the Y baseline pair so applyPose can preserve the recorded Y
        // delta (stairs / hills) while still seating the ghost at the racer's
        // current eye level at race start. ghostYBaselineRec = recorded ground Y
        // at the route start; ghostYBaselineCam = racer's camera Y at race start.
        // applyPose: ghost.y = (pos.y - ghostYBaselineRec) + ghostYBaselineCam.
        // Without this, the previous code locked ghost.y = current camera Y every
        // frame which threw away all recorded Y motion, so stairs flattened.
        this.ghostYBaselineRec = transformedStart.y;
        this.ghostYBaselineCam = camPos.y;

        this.playback.startPlayback(this.poses);
        // Clear the AHEAD/BEHIND hysteresis latch so the new race doesn't inherit
        // the previous race's final side.
        this.uiManager?.resetRaceHudState();
        this.ghostRoot.enabled = true;
        if (this.ghostTrail) { this.ghostTrail.enabled = true; }
        if (this.avatar) { this.avatar.resetHeightDetection(); this.avatar.setVisible(true); this.avatar.playAnimation(); this.avatar.resetLean(); }
        this.footprintMgr.reset(transformedStart);
        // Crowd billboards scale to the player's actual bitmoji height (auto-detected
        // from the measured Bitmoji avatar). Default 170 if avatar not ready yet.
        this.markerMgr.crowdScaleHeight = this.avatar?.getUserHeight() ?? 170;
        // Hand over the pre-created Bitmoji crowd slots. Each is optional; nulls are
        // filtered out inside spawnCrowds, so 0..4 slots is the supported range.
        const slots: SceneObject[] = [];
        if (this.crowd0) { slots.push(this.crowd0); }
        if (this.crowd1) { slots.push(this.crowd1); }
        if (this.crowd2) { slots.push(this.crowd2); }
        if (this.crowd3) { slots.push(this.crowd3); }
        this.markerMgr.crowdBitmojis = slots;
        // Use routeBasePoses (the stable BASE recording) for marker placement,
        // NOT this.poses (which may be an attempt's drifted racePoses). The
        // start/finish markers must stay fixed per route across attempts.
        this.markerMgr.spawnMarkers(this.routeBasePoses, this.anchorTransform);
        this.applyPose(this.poses[0]);
        this.prevPlayerWorldPos = null;
        this.prevGhostWorldPos = null;
        this.slowMoActive = false;
        this.slowMoEndTime = 0;
        this.raceDecided = false;
        // Reset the per-race continuation-stop flag so a new race's ghost can
        // animate properly even if the previous race ended in continuation.
        this.ghostStoppedForContinuation = false;
        this.countdownStartTime = getTime();
        // UIManager.runCountdown starts an overlay animation; this guard prevents restarting it every frame.
        this.countdownOverlayStarted = false;
        this.audioCues?.playCountdownVoice();
        this.setState("Countdown");
        this.showStopButton();
    }

    private updateCountdown(): void {
        if (this.uiManager && !this.countdownOverlayStarted) {
            // The countdown state updates every frame, but the overlay animation should be launched once.
            this.countdownOverlayStarted = true;
            this.uiManager.runCountdown(() => {});
        }

        const elapsed = getTime() - this.countdownStartTime;
        if (elapsed >= this.countdownDuration) {
            this.setState("Playing");
            this.raceStartTime = getTime();
            this.armFinishLine();
            this.prevPlayerWorldPos = this.cameraObject.getTransform().getWorldPosition();
            this.prevGhostWorldPos = this.ghostRoot.getTransform().getWorldPosition();
            // Start the race-side recorder (workstream C). Captures the player's
            // per-frame poses; stopped + serialized in finishRace. We also snapshot
            // the matched anchor's current world pose here — Anchor poses can drift
            // mid-race so this freezes the value used for ghost-vs-ghost replay
            // alignment.
            try { this.raceRecorder.startRecording(); } catch (e) { print("GhostRunner: raceRecorder start failed: " + e); }
            // Use racingAnchorPose (captured at scan-match time, persists into
            // Playing) — foundAnchorPose was nulled in processAnchorMatch so it
            // would always be null here (Codex MEDIUM finding).
            if (this.racingAnchorPose) {
                this.raceStartAnchorMat = GhostRunner.flattenMat4(this.racingAnchorPose);
            } else {
                this.raceStartAnchorMat = null;
            }
            this.raceFinishCameraMat = null;
            if (!this.uiManager) { this.showFlash("GO!"); }
            return;
        }
        const remaining = Math.ceil(this.countdownDuration - elapsed);
        // Legacy countdown text is only visible when UIManager is absent; otherwise the overlay owns it.
        if (this.flashTimer <= 0 && this.statusText && !this.uiManager) { this.statusText.text = remaining.toString(); }
        if (this.poses.length > 0) { this.applyPose(this.poses[0]); this.avatar?.requestHipsLock(); }
    }

    private transformPos(pos: vec3): vec3 {
        if (!this.anchorTransform) { return pos; }
        return this.anchorTransform.multiplyPoint(pos);
    }

    private transformDir(dir: vec3): vec3 {
        if (!this.anchorTransform) { return dir; }
        return this.anchorTransform.multiplyDirection(dir);
    }

    private updatePlaybackState(dt: number): void {
        // Defensive state guard. onUpdate already routes by state, but if the
        // DNF timer fires finishRace mid-frame, finishRace switches state away
        // from "Playing" before this method's next invocation. Explicit guard
        // hardens against future refactors that might call updatePlaybackState
        // unconditionally + keeps the method's invariants self-documented.
        if (this.state !== "Playing") { return; }
        this.breakBurst.update();
        const timeScale = this.getPlaybackTimeScale();
        const scaledDt = dt * timeScale;
        // Feed the race-side recorder real-time dt (not slow-mo-scaled) so race
        // poses are captured at clock pace, matching the original recording's
        // sampling. Slow-mo affects the ghost's playback only, not what we save.
        try { this.raceRecorder.updateRecording(dt); } catch (e) {}
        const leftFoot = this.avatar?.getLeftFootWorldPos() || null;
        const rightFoot = this.avatar?.getRightFootWorldPos() || null;
        const frame = this.playback.updatePlayback(scaledDt, leftFoot, rightFoot);
        if (!frame) {
            const playerPos = this.cameraObject.getTransform().getWorldPosition();
            const finalGhostPos = this.poses.length > 0 ? this.transformPos(toV3(this.poses[this.poses.length - 1].p)) : null;
            this.finishLine.update(playerPos, this.prevPlayerWorldPos, finalGhostPos, this.prevGhostWorldPos);
            this.prevPlayerWorldPos = playerPos;
            this.prevGhostWorldPos = finalGhostPos;
            // Defer finishRace while slow-mo is active so the cinematic beat plays out.
            // This commonly fires when the ghost's recorded route ends exactly at the
            // finish line — finishLine.update breaks the tape on this same frame; without
            // this guard, finishRace would fire instantly and skip the 0.6s slow-mo.
            // After slow-mo expires, getPlaybackTimeScale's forceEnd path makes the next
            // updatePlayback return null again, this branch re-fires with slowMoActive=false,
            // and finishRace runs.
            if (this.raceDecided && this.slowMoActive && getTime() < this.slowMoEndTime) {
                return;
            }
            // Continuation-mode defer: ghost finished first (finishWinner="ghost")
            // and player hasn't crossed yet (userFinishTime===0). Keep the race
            // alive so the player can still finish — the GHOST_WIN_DNF_SEC
            // safety timer in armGhostWinDnfTimer will eventually force-finish
            // if the player gives up. Per device backlog item #87.
            if (this.finishWinner === "ghost" && this.userFinishTime <= 0) {
                // Ghost's pose stream ran out (or it overshot past the tape
                // and we're cycling on the last pose). Either way the ghost
                // is done racing — stop the run loop ONCE. Without this the
                // ghost runs in place for up to 60 s until the DNF timer.
                if (!this.ghostStoppedForContinuation) {
                    try { this.avatar?.stopAnimation(); } catch (e) {}
                    this.ghostStoppedForContinuation = true;
                }
                return;
            }
            this.finishRace();
            return;
        }

        const transformedWorldPos = this.transformPos(frame.position);
        const worldDir = this.transformDir(frame.moveDir);
        const playerPos = this.cameraObject.getTransform().getWorldPosition();
        // Preserve recorded Y delta (stairs/hills come through) while seating
        // the ghost at the racer's eye level at race start. Baselines are
        // captured in startPlayback. Previously hard-locked Y = playerPos.y
        // here, which flattened all recorded altitude changes during Playing —
        // this is the path the avatar actually runs on, NOT applyPose.
        const ghostY = (transformedWorldPos.y - this.ghostYBaselineRec) + this.ghostYBaselineCam;
        const worldPos = new vec3(transformedWorldPos.x, ghostY, transformedWorldPos.z);

        const gt = this.ghostRoot.getTransform();
        gt.setWorldPosition(worldPos);
        if (worldDir.length > 0.1) {
            gt.setWorldRotation(quat.slerp(gt.getWorldRotation(), quat.lookAt(worldDir.normalize(), vec3.up()), 0.12));
        }

        this.avatar?.setAnimationSpeed(frame.speed * timeScale);
        this.avatar?.computeAndApplyLean(frame.speed, frame.prevSpeed, worldDir, scaledDt);

        if (frame.leftStepDetected && frame.leftFootWorldPos) {
            this.footprintMgr.spawnStepFootprint(frame.leftFootWorldPos, worldDir, true);
            this.stepAudio?.onStep(frame.leftFootWorldPos, frame.speed);
        }
        if (frame.rightStepDetected && frame.rightFootWorldPos) {
            this.footprintMgr.spawnStepFootprint(frame.rightFootWorldPos, worldDir, false);
            this.stepAudio?.onStep(frame.rightFootWorldPos, frame.speed);
        }
        if (!frame.leftStepDetected && !frame.rightStepDetected && this.footprintMgr.shouldSpawnDistanceFootprint(worldPos)) {
            this.footprintMgr.spawnDistanceFootprint(worldPos, worldDir);
        }

        this.finishLine.update(playerPos, this.prevPlayerWorldPos, worldPos, this.prevGhostWorldPos);
        this.prevPlayerWorldPos = playerPos;
        this.prevGhostWorldPos = worldPos;

        this.avatar?.requestHipsLock();

        const uProj = this.playback.getUserProjection();
        const gProj = this.playback.getGhostProjection();
        if (uProj && gProj) {
            const isAhead = uProj.distanceAlongRoute >= gProj.distanceAlongRoute;
            // Calculate the gap in centimeters (positive = user ahead, negative = ghost ahead).
            // This value drives both the HUD display and the ghost's emotional reactions.
            const gapCm = uProj.distanceAlongRoute - gProj.distanceAlongRoute;

            // ═══ GHOST FACE EXPRESSION & LOOK-BACK ═══
            // Update the ghost's face expression based on how far ahead/behind it is.
            // The avatar uses thresholds (30cm) to avoid flickering when the gap is small.
            // Also enable the look-back taunt when the ghost is significantly ahead.
            // Skip when raceDecided: the outcome is locked, expression should be set by
            // the result animation block in finishRace, not the live gap.
            if (this.avatar && !this.raceDecided) {
                this.avatar.setRaceExpression(gapCm);
                // Ghost looks back over its shoulder when it's ahead (gapCm < -30 means ghost leads by 30cm+)
                this.avatar.setLookBack(gapCm < -30);
            }

            if (this.uiManager && !this.raceDecided) {
                // Update graphical race HUD
                const gapMeters = gapCm / 100;
                const timeDelta = uProj.timestamp - gProj.timestamp;
                this.uiManager.updateRaceHud(gapMeters, timeDelta);
                // Also update wrist stats during race
                const elapsed = this.playback.getPlaybackElapsed();
                const distKm = (uProj.distanceAlongRoute / 100) / 1000;
                const speed = this.playback.getSmoothSpeed();
                // Show speed in m/s. Pace (min/km) was meaningless for short indoor races —
                // 85 cm/s walking pace read as "19:36 min/km" which looked like a glitch.
                // m/s is concrete: 0.85 m/s = brisk walk, 2.5 m/s = jog, 4.5 m/s = sprint.
                // Dead zone <0.1 m/s suppresses the readout while the user is standing
                // still (typical at countdown / pre-race).
                let speedStr = "--";
                if (speed > 10) {
                    const speedMps = speed / 100;
                    speedStr = speedMps.toFixed(1) + " m/s";
                }
                this.uiManager.updateRecordingHud(elapsed, distKm, speedStr);
            } else if (this.flashTimer <= 0 && this.statusText && !this.raceDecided) {
                // Skip when raceDecided: outcome is locked, the legacy gap readout would
                // contradict the result animation about to fire from finishRace.
                this.statusText.text = GhostHud.buildPlaybackText(uProj, gProj, this.playback.getSmoothSpeed(), this.playback.getPlaybackElapsed(), this.playback.getTotalTime(), this.playback.getTotalRouteDistance());
            }
        }
    }

    private getPlaybackTimeScale(): number {
        if (!this.slowMoActive) { return 1.0; }
        if (getTime() < this.slowMoEndTime) { return this.finishSlowMoScale; }
        this.slowMoActive = false;
        this.slowMoEndTime = 0;
        // Slow-mo just expired and the race is locked. Force playback to end on this
        // frame so finishRace fires on the next update — prevents the player from
        // continuing to race with a misleading "BEHIND" HUD after the ghost won.
        if (this.raceDecided) {
            this.playback.forceEnd();
        }
        return 1.0;
    }

    private stopPlayback(): void {
        this.avatar?.stopAnimation();
        // Stop can happen during countdown or playback, so tear down route artifacts from either path.
        this.clearRaceSceneObjects();
        if (this.ghostTrail) { this.ghostTrail.enabled = false; }
        this.stepAudio?.reset();
        this.audioCues?.reset();
        this.avatar?.setVisible(false);
        this.ghostRoot.enabled = false;
        this.setHandSpheresVisible(false);
        this.slowMoActive = false;
        this.slowMoEndTime = 0;
        this.raceDecided = false;
        this.racingRunId = null;
        this.anchorTransform = null;
        this.playback.setRouteTransform(null);
        // raceRecorder may be mid-recording if Playing was aborted (anchor-lost,
        // user CLEAR / MENU during race). Without this, the recorder keeps
        // sampling poses against the camera forever, leaking memory and
        // polluting the next race's pose stream when it gets re-started.
        // Discard the result — only finishRace persists v2 extras.
        try { this.raceRecorder?.stopRecording(); } catch (e) { print("GhostRunner: stopPlayback raceRecorder stop failed: " + e); }
        this.raceStartAnchorMat = null;
        this.raceFinishCameraMat = null;
        // Race-scoped anchor refs are no longer relevant — clear so a stray
        // onLost for this anchor after the abort doesn't try to re-abort.
        this.racingAnchorId = null;
        this.racingAnchorPose = null;
        // Cancel the ghost-win DNF timer — race is being aborted via stopPlayback
        // (anchor lost, CLEAR pinch, etc.) rather than the player crossing.
        this.cancelGhostWinDnfTimer();
        this.goToMenuOrIdle();
    }

    private finishRace(): void {
        this.hideButtons();
        // Reset stale NameRace attempt context from any prior race — prevents the
        // edge case where a race with a null racingRunId (corrupt-run path)
        // would otherwise rename a stale attempt from the previous successful race.
        this.lastAttemptId = null;
        this.lastAttemptRunId = null;
        // Cancel the ghost-win DNF timer if it was armed — race is finishing
        // now (either via player crossing or via the timer itself firing).
        this.cancelGhostWinDnfTimer();
        // Cache the winner at the TOP. clearRaceSceneObjects() below resets finishWinner
        // to null, so we'd otherwise see finishWinner===null at the fallback check on
        // line ~919 and fire the announcer line a SECOND time on top of the breakTape
        // callback's playYouWin/playYouLost call. Cache first, then it's safe.
        const winnerAtFinish = this.finishWinner;
        // Cache racingRunId before clearRaceSceneObjects() nulls it (parity with winnerAtFinish
        // above). The PB-write block below needs this to identify which run to update.
        const racingRunIdAtFinish = this.racingRunId;
        // Ghost's effective race time: when ghost broke the tape (loss), otherwise the
        // full recorded duration (win or no-cross). Captured before clearRaceSceneObjects
        // below resets the field.
        // Natural EOF case: ghost playback ended before crossing the ribbon plane.
        // Capture the elapsed playback time as ghost's effective finish — closer to
        // reality than playback.getTotalTime() which is the full recording duration
        // including any post-finish-line overshoot.
        if (this.ghostFinishTime === 0 && this.finishWinner === null) {
            this.ghostFinishTime = this.playback.getPlaybackElapsed();
        }
        const ghostTime = this.ghostFinishTime > 0 ? this.ghostFinishTime : this.playback.getTotalTime();
        let fallbackPos = this.cameraObject.getTransform().getWorldPosition();
        // playback.projectOntoRoute expects route-local coordinates. During anchored playback the live
        // camera is in world space, so multiply by the inverse anchor transform before projecting.
        if (this.anchorTransform) { fallbackPos = this.anchorTransform.inverse().multiplyPoint(fallbackPos); }
        const userProj = this.playback.getUserProjection() || this.playback.projectOntoRoute(fallbackPos);
        const routeDelta = userProj.distanceAlongRoute - this.playback.getTotalRouteDistance();
        let isAhead = routeDelta >= 0;
        if (winnerAtFinish === "player") {
            isAhead = true;
        } else if (winnerAtFinish === "ghost") {
            isAhead = false;
        }
        const distM = Math.abs(routeDelta) / 100.0;
        const routeDistM = (this.playback.getTotalRouteDistance() / 100).toFixed(1);
        const yourTime = this.userFinishTime > 0 ? this.userFinishTime : (getTime() - this.raceStartTime);

        // ═══ GHOST RESULT ANIMATIONS ═══
        // Before stopping the body animation, set the result face expression and trigger
        // the victory/defeat body animation placeholder. The face expression persists even
        // after stopAnimation because it runs on a separate AnimationPlayer (Face Animator).
        if (this.avatar) {
            // isAhead means the USER is ahead (user won). From the ghost's perspective:
            //   - isAhead = true → ghost LOST → defeat animation + crying face
            //   - isAhead = false → ghost WON → victory animation + happy face
            this.avatar.setResultExpression(isAhead);
            if (isAhead) {
                // User won — ghost plays defeat animation (placeholder until Defeated.fbx is imported)
                this.avatar.playDefeatAnimation();
            } else {
                // Ghost won — ghost plays victory animation (placeholder until Victory.fbx is imported)
                this.avatar.playVictoryAnimation();
            }
        }

        // DON'T call stopAnimation() here — it would immediately destroy the victory/defeat
        // animation and face expression we just set above. The result animations should play
        // while the results screen is showing. Cleanup happens in goToMenuOrIdle() when the
        // user presses Race Again or Menu.
        this.clearRaceSceneObjects();
        if (this.ghostTrail) { this.ghostTrail.enabled = false; }
        this.stepAudio?.reset();
        // reset(false): preserve the announcer voice that the breakTape callback started
        // ~0.6s earlier. The 1.5-2s clip would otherwise be chopped the instant the
        // results screen appears, swallowing the most emotional beat.
        this.audioCues?.reset(false);
        // Keep ghost visible so user can see the victory/defeat animation during results.
        // Ghost will be hidden when user leaves results screen via goToMenuOrIdle().
        this.anchorTransform = null;
        this.playback.setRouteTransform(null);

        // Results text falls back to statusText only for scenes that do not have the graphical UI roots wired.
        if (this.statusText && !this.uiManager) { this.statusText.text = GhostHud.buildRaceResultText(isAhead, distM, ghostTime, routeDistM); }
        this.resultTimer = this.resultDisplayDuration;

        // Persist the race result against this run's index entry.
        // - lastRaceTime ALWAYS updates so users can see trend across losses too.
        // - bestRaceTime only updates on player wins (loss yourTime is approximate
        //   — finishRace fires post-slowmo and the player may not have crossed).
        // updateRaceTime's playerCrossed param gates the PB write while still
        // updating the last-race trend. (Codex round 2 bug #C5.)
        let pbToast: string | null = null;
        let isNewPB = false;
        // Snapshot the player's final VIO transform NOW (before any goToMenuOrIdle
        // path nulls it). Stop the race recorder and pull its pose stream so we
        // can persist the v2 schema on RaceAttemptStore. raceStartAnchorMat was
        // already captured at the Countdown→Playing transition.
        try {
            this.raceFinishCameraMat = GhostRunner.flattenMat4(this.cameraObject.getTransform().getWorldTransform());
        } catch (e) { this.raceFinishCameraMat = null; }
        let racePosesForAttempt: any[] | undefined = undefined;
        try {
            const rr = this.raceRecorder.stopRecording();
            if (rr && rr.poses && rr.poses.length > 0) {
                racePosesForAttempt = rr.poses;
                print("GhostRunner: race recorder captured " + rr.poses.length + " poses over " + rr.duration.toFixed(1) + "s");
            }
        } catch (e) { print("GhostRunner: raceRecorder stop failed: " + e); }
        if (racingRunIdAtFinish) {
            // Treat a natural-EOF win (no ribbon cross, but player is ahead at the
            // end of the recorded path) the same as a tape-cross for PB purposes.
            // Previously this gate was strict `winnerAtFinish === "player"`, which
            // meant a slightly off-axis finish (failing GhostFinishLine.isWithinPoleSpan)
            // would announce "YOU WIN" via audio + show the win banner but silently
            // skip the PB write — inconsistent. (Agent D round 6 #D-MED-2.)
            const playerCrossed = winnerAtFinish === "player" || (winnerAtFinish === null && isAhead);
            const result = GhostStorage.updateRaceTime(racingRunIdAtFinish, yourTime, playerCrossed);
            isNewPB = result.isNewPB && playerCrossed;
            // Persist this finished race as a RaceAttempt so it appears on the
            // Race Selection screen next time the user scans this anchor. Auto-name
            // is timestamp-based; future plan will let users dictate a name via voice.
            try {
                const dist = (this.poses && this.poses.length > 0)
                    ? GhostStorage.getBestDistance() // distance is per-run on the index entry
                    : 0;
                const created = RaceAttemptStore.addAttempt(
                    racingRunIdAtFinish,
                    yourTime,
                    playerCrossed,
                    isNewPB,
                    dist,
                    autoName(Date.now()),
                    Date.now(),
                    {
                        racePoses: racePosesForAttempt,
                        anchorPoseAtRaceStart: this.raceStartAnchorMat || undefined,
                        playerEndTransform: this.raceFinishCameraMat || undefined,
                    },
                );
                // Capture id so the NameRace screen can rename this attempt
                // when the user dictates / commits a name.
                this.lastAttemptId = created.id;
                this.lastAttemptRunId = racingRunIdAtFinish;
            } catch (e) {
                print("GhostRunner: failed to record RaceAttempt: " + e);
                this.lastAttemptId = null;
                this.lastAttemptRunId = null;
            }
            if (isNewPB) {
                if (result.prevBest !== undefined) {
                    // 2-decimal precision: PB_EPSILON_SECONDS in GhostStorage is 0.01s,
                    // so a real PB can be as small as 10 ms. With toFixed(1) those
                    // showed up rounded to "0.0s" — the user saw "Beat by 0.0s" and
                    // assumed PB tracking was broken. .toFixed(2) matches the epsilon.
                    const delta = (result.prevBest - yourTime).toFixed(2);
                    pbToast = "🏆 New PB! Beat by " + delta + "s";
                } else {
                    pbToast = "🏆 First win on this route!";
                }
            }
        }

        // Race-scoped anchor refs are done: handleAnchorLost only acts on
        // Countdown/Playing states, and we're transitioning to Idle (Results)
        // next. Clear so a delayed lost event for this anchor can't be confused
        // with a future race using a different anchor.
        this.racingAnchorId = null;
        this.racingAnchorPose = null;
        // Show graphical results screen
        if (this.uiManager) {
            this.uiManager.showResults(isAhead, yourTime, ghostTime, isNewPB);
            // Set state directly instead of setState("Idle"). UIManager.showScreen("Idle") would hide
            // resultsRoot immediately, so direct assignment preserves the results screen until a button
            // chooses the next flow.
            this.state = "Idle";
            if (pbToast) {
                // Show PB toast on top of results — separate from the YOU WIN banner.
                this.uiManager.showToast(pbToast, 4);
            }
            // Auto-transition to the NameRace screen after 5 s of Results
            // (confetti / WIN banner playing). The user can name the race via
            // voice (TAP TO SPEAK) or accept the auto-name (SAVE AS DATE).
            // If addAttempt failed earlier (try/catch nulled lastAttemptId),
            // skip the transition AND surface a toast so the user knows the
            // race was raced but not stored — otherwise they'd be stuck on
            // Results with no NameRace appearing.
            if (this.lastAttemptId && this.lastAttemptRunId) {
                this.scheduleNameRaceTransition(isNewPB);
            } else if (racingRunIdAtFinish) {
                this.uiManager.showToast("Race result not saved · storage error", 3);
            }
        } else {
            this.setState("Idle");
            // Legacy fallback (no uiManager): append PB toast text to statusText since
            // there's no toast layer here. Without this, users on the legacy text-only
            // scene wiring never see PB feedback.
            if (pbToast && this.statusText) {
                this.statusText.text = (this.statusText.text || "") + "\n" + pbToast;
            }
        }
        // Only play confetti audio when the user actually won — confetti on a loss feels wrong.
        if (isAhead) { this.audioCues?.playConfetti(); }
        // Real-particle VFX confetti (from the user-installed Confetti VFX package).
        // Move the VFX above the user's head before enabling so the confetti rains down
        // on them, then toggle on. goToMenuOrIdle() flips it back off when the user
        // leaves the results screen.
        if (this.confettiVfxObject) {
            try {
                if (isAhead) {
                    // Position the VFX 40cm above and 40cm IN FRONT of the camera, projected
                    // onto the horizontal plane so head pitch (e.g. looking down at the tape)
                    // doesn't shorten the horizontal distance.
                    //
                    // Robust facing direction: rotate the world's local-forward unit vector
                    // by the camera's full world rotation, then flatten. This avoids
                    // ambiguity over which axis `Transform.forward` returns and survives
                    // any head pitch — including straight down — without falling back to
                    // an arbitrary world axis.
                    const camTr = this.cameraObject.getTransform();
                    const camPos = camTr.getWorldPosition();
                    // Lens Studio "forward" in local space is -Z (matches CLAUDE.md note
                    // "Camera Z: negative = forward"). Build a -Z vector and rotate it.
                    const camRot = camTr.getWorldRotation();
                    const lookDir = camRot.multiplyVec3(new vec3(0, 0, -1));
                    let fx = lookDir.x;
                    let fz = lookDir.z;
                    const flatLen = Math.sqrt(fx * fx + fz * fz);
                    if (flatLen > 0.001) {
                        fx = (fx / flatLen) * 40;
                        fz = (fz / flatLen) * 40;
                    } else {
                        // Head fully vertical (looking straight up/down) — VFX directly
                        // above with no horizontal offset is acceptable; it rains down
                        // into the user's gaze either way.
                        fx = 0; fz = 0;
                    }
                    this.confettiVfxObject.getTransform().setWorldPosition(new vec3(camPos.x + fx, camPos.y + 40, camPos.z + fz));
                }
                this.confettiVfxObject.enabled = isAhead;
            } catch (e) {}
        }
        // Fallback announcer voice: the ribbon-break callback already fired the line when
        // the user / ghost physically crossed the tape. If the race ended without a ribbon
        // cross (rare timeout / off-route finish) winnerAtFinish is null and we fire the
        // line here using the projection-based isAhead so the user still hears the outcome.
        // Use the cached winnerAtFinish (not this.finishWinner) because clearRaceSceneObjects
        // above already nulled the field.
        if (winnerAtFinish === null) {
            if (isAhead) { this.audioCues?.playYouWin(); }
            else { this.audioCues?.playYouLost(); }
        }
        print("GhostRunner: race finished - " + (isAhead ? "AHEAD" : "BEHIND") + " by " + distM.toFixed(1) + "m");
    }

    // ═══ HELPERS ═══

    private checkSavedRuns(): void {
        try {
            this.hasSavedRuns = GhostStorage.getRunIndex().runs.length > 0;
        } catch (e) {
            this.hasSavedRuns = false;
        }
    }

    private dumpRunIndex(): void {
        try {
            const index = GhostStorage.getRunIndex();
            print("=== RUN INDEX DUMP: " + index.runs.length + " runs, bestRunId=" + index.bestRunId + " ===");
            for (const r of index.runs) {
                print("  run=" + r.id + " dur=" + r.duration.toFixed(1) + "s anchorId=" + (r.anchorId || "NONE") + " startPos=" + (r.startPos ? "(" + r.startPos.x.toFixed(0) + "," + r.startPos.y.toFixed(0) + "," + r.startPos.z.toFixed(0) + ")" : "NONE"));
            }
        } catch (e) {
            print("=== RUN INDEX DUMP FAILED: " + e + " ===");
        }
    }

    private showFlash(msg: string): void {
        // showFlash writes only to the fallback HUD; UIManager screens use their own toast/status widgets.
        if (this.statusText && !this.uiManager) { this.statusText.text = msg; }
        this.flashTimer = 1.0;
    }

    private goToMenuOrIdle(): void {
        // Menu transitions are a common return path, so always clean route-only world objects here too.
        // Also clean up ghost avatar — stop animations, hide ghost, reset face expressions.
        // This is the single cleanup point for all "return to menu" flows (after recording, after race, after results).
        //
        // Cancel any pending NameRace transition. The state-guard inside the bound
        // callback (`if (this.state !== "Idle") return;`) already prevents the
        // dispatch from firing once we're back at Menu, but the UpdateEvent keeps
        // ticking every frame until disabled. Explicit cleanup keeps frame work down
        // and removes the race-window where the user re-enters Idle (eg. via Results
        // on a NEW race) within 5s and accidentally triggers the stale callback.
        if (this.nameRaceTransitionEvt) {
            try { this.nameRaceTransitionEvt.enabled = false; } catch (e) {}
            this.nameRaceTransitionEvt = null;
        }
        // Cancel any in-flight ASR listen session. Without this, the AsrModule
        // event handlers stay registered with their old `this.voiceInput` closure,
        // so a late onTranscriptionUpdateEvent fires updateTranscribing on a
        // NameRaceScreen that's already been torn down.
        try { this.voiceInput?.cancel(); } catch (e) {}
        this.voiceInput = null;
        // Same logic for the safety timer that auto-commits autoName if voice
        // gets stuck (TE-4 below). If we're leaving NameRace via Menu, kill it.
        if (this.voiceSafetyEvt) {
            try { this.voiceSafetyEvt.enabled = false; } catch (e) {}
            this.voiceSafetyEvt = null;
        }
        // Defensive — if the player went straight from a continuation-window
        // race to Menu (via some non-stopPlayback path), cancel the DNF timer
        // so it doesn't fire stale finishRace later.
        this.cancelGhostWinDnfTimer();
        this.avatar?.stopAnimation();
        this.avatar?.setVisible(false);
        this.ghostRoot.enabled = false;
        this.setHandSpheresVisible(false);
        // Kill any in-flight announcer line ("YOU WIN/LOST"). finishRace deliberately
        // skipped this so the line could finish playing during the results screen — but
        // once the user leaves results we must silence the channel or it bleeds into
        // the menu / next countdown.
        this.audioCues?.reset(true);
        this.anchorTransform = null;
        this.playback.setRouteTransform(null);
        this.clearRaceSceneObjects();
        // Confetti VFX may still be enabled from a recent win — turn it off so it does
        // not loop in the menu.
        if (this.confettiVfxObject) {
            try { this.confettiVfxObject.enabled = false; } catch (e) {}
        }
        this.uiManager?.hideResults();
        this.checkSavedRuns();
        if (this.uiManager) {
            this.uiManager.updateMenuStats(this.hasSavedRuns, GhostStorage.getBestTime(), GhostStorage.getBestDistance());
        }
        this.setState("Menu");
        this.updateStatusText();
        this.showMenuButtons();
    }

    private clearRaceSceneObjects(): void {
        // Markers and footprints are transient world objects. Multiple state transitions call this so
        // cancellation, replay, failed scans, and normal finishes all leave a clean scene.
        this.finishLine?.disarm();
        this.breakBurst?.stop();
        this.prevPlayerWorldPos = null;
        this.prevGhostWorldPos = null;
        this.slowMoActive = false;
        this.slowMoEndTime = 0;
        this.raceDecided = false;
        this.finishWinner = null;
        this.userFinishTime = 0;
        this.ghostFinishTime = 0;
        // Do NOT reset racingRunId here. clearRaceSceneObjects is called by
        // startPlayback BEFORE the new race begins, AND racingRunId is set by
        // loadAndRaceBestRun BEFORE startPlayback. Clearing here wipes the just-set
        // ID → finishRace caches null → PB writes never persist. (Codex round 2
        // bug #C1.) racingRunId is reset only in stopPlayback (user cancel).
        // Parity with startPlayback: any path that tears down race state should also
        // clear the AHEAD/BEHIND hysteresis latch so the next race doesn't inherit it.
        this.uiManager?.resetRaceHudState();
        this.markerMgr.destroyAll();
        this.footprintMgr.destroyAll();
    }

    private setState(s: GhostRunnerState): void {
        const prevState = this.state;
        this.state = s;
        if (prevState === "Playing" && s !== "Playing") {
            this.finishLine?.disarm();
        }
        if (s !== "Countdown") {
            // Leaving countdown resets the one-shot overlay guard for the next race.
            this.countdownOverlayStarted = false;
        }
        print("State -> " + s);
        if (this.uiManager) { this.uiManager.showScreen(s); }
    }

    // UI setup is initialized from OnStartEvent after button SceneObjects have all been created.
    private setupUIManager(): void {
        if (!this.menuRoot || !this.recordingHudRoot || !this.raceHudRoot || !this.resultsRoot) {
            print("GhostRunner: UIManager roots not wired — skipping UI setup");
            return;
        }
        this.uiManager = new UIManager(
            this.getSceneObject().getComponent("Component.ScriptComponent") as ScriptComponent,
            this.menuRoot,
            this.recordingHudRoot,
            this.raceHudRoot,
            this.resultsRoot,
            this.selectionRoot!,
            this.nameRaceRoot!,
            {
                recordButton: this.recordButton || undefined,
                raceButton: this.raceButton || undefined,
                clearButton: this.clearButton || undefined,
                stopButton: this.stopButton || undefined,
                raceAgainButton: this.raceAgainButton || undefined,
                menuButton: this.menuButton || undefined,
                bitmojiImage: this.bitmojiImage || undefined,
                titlePlate: this.titlePlate || undefined,
                pbPlate: this.pbPlate || undefined,
            }
        );
        this.uiManager.setup();
        // Clear old text HUD now that UIManager is active
        if (this.statusText) { this.statusText.text = ""; }
        // Refresh the BEST strip immediately on launch so a returning user with
        // saved runs doesn't see the "--:-- · -- KM" placeholder until their next
        // menu return. buildMenuScreen seeds the placeholder; only later transitions
        // called updateMenuStats, so cold-launch state was always stale.
        // (Codex round 5 bug #R5-B2.)
        this.uiManager.updateMenuStats(this.hasSavedRuns, GhostStorage.getBestTime(), GhostStorage.getBestDistance());
        print("GhostRunner: UIManager initialized");
    }

    private updateStatusText(): void {
        if (!this.statusText) { return; }
        // Hide old text HUD when UIManager is handling UI, otherwise duplicate status text floats over screens.
        if (this.uiManager) {
            this.statusText.text = "";
            return;
        }
        if (this.state === "Menu") { this.statusText.text = GhostHud.buildMenuText(this.hasSavedRuns, GhostStorage.getBestTime(), GhostStorage.getBestDistance()); }
        else if (this.state === "Idle") { this.statusText.text = GhostHud.buildIdleText(this.poses.length); }
    }

    private applyPose(pose: GhostPose): void {
        const pos = this.transformPos(toV3(pose.p));
        // Preserve the recorded Y delta (so stairs/hills come through) while
        // seating the ghost at the racer's eye level at race start. Previously
        // we locked y = cameraY every frame which flattened all altitude changes
        // from the recording — user complaint (2026-05-17 r4): "doesnt change Y
        // while going through stairs".
        const ghostY = (pos.y - this.ghostYBaselineRec) + this.ghostYBaselineCam;
        this.ghostRoot.getTransform().setWorldPosition(new vec3(pos.x, ghostY, pos.z));

        const fwd = this.transformDir(toQ(pose.r).multiplyVec3(vec3.forward()));
        if (fwd.length > 0.01) {
            this.ghostRoot.getTransform().setWorldRotation(quat.lookAt(fwd.normalize(), vec3.up()));
        } else {
            this.ghostRoot.getTransform().setWorldRotation(toQ(pose.r));
        }
    }

    // Ghost-wins-but-race-continues safety net. If the player never crosses
    // the line within GHOST_WIN_DNF_SEC, force-finish the race with a DNF
    // outcome so finishRace runs and the user sees Results/NameRace.
    private armGhostWinDnfTimer(): void {
        this.cancelGhostWinDnfTimer();
        const start = getTime();
        this.ghostWinDnfEvt = this.createEvent("UpdateEvent");
        this.ghostWinDnfEvt.bind(() => {
            if (getTime() - start < GhostRunner.GHOST_WIN_DNF_SEC) { return; }
            this.cancelGhostWinDnfTimer();
            // Only fire if we're still in Playing state and player hasn't finished.
            if (this.state !== "Playing" || this.userFinishTime > 0) { return; }
            print("GhostRunner: ghost-win DNF timer fired after " + GhostRunner.GHOST_WIN_DNF_SEC + "s — finishing race as DNF");
            // Sentinel time signals DNF to finishRace — large enough to never
            // be confused with a real time, but finite so PB comparisons no-op.
            this.userFinishTime = 999.0;
            // Trigger the normal finish path (no slow-mo since this isn't a
            // celebratory moment).
            this.slowMoActive = false;
            this.finishRace();
        });
    }

    private cancelGhostWinDnfTimer(): void {
        if (this.ghostWinDnfEvt) {
            try { this.ghostWinDnfEvt.enabled = false; } catch (e) {}
            this.ghostWinDnfEvt = null;
        }
    }

    private armFinishLine(): void {
        const poles = this.markerMgr.getFinishPolePositions();
        if (!poles) {
            print("GhostRunner: finish line not armed — PoleA/PoleB missing");
            this.finishLine.disarm();
            return;
        }
        // Use BASE poses for the route start position (orientation reference for
        // the finish-line normal). Same reason as marker spawn — stable across
        // attempts even if the picked attempt drifted.
        const baseStart = this.routeBasePoses.length > 0 ? this.routeBasePoses[0] : this.poses[0];
        const savedStartPos = this.transformPos(toV3(baseStart.p));
        this.finishLine.arm(
            poles.a,
            poles.b,
            savedStartPos,
            this.markerMgr.getRibbonObject(),
            this.markerMgr.getParticleObject(),
            (winner: "player" | "ghost", crossPos: vec3) => {
                // The FIRST side to cross sets finishWinner. Subsequent crosses
                // (e.g. ghost wins, then player keeps running and crosses) do
                // not overwrite — finishWinner records who finished FIRST.
                if (this.finishWinner === null) { this.finishWinner = winner; }
                if (winner === "ghost") {
                    // Defensive: if the player has ALREADY crossed (same-frame
                    // tie where player branch ran first and set userFinishTime),
                    // the ghost-win continuation logic must NOT fire — no loss
                    // announcer, no "keep going" toast, no DNF timer. The player
                    // already won; their slow-mo + finishRace path is in flight.
                    if (this.userFinishTime > 0) {
                        this.ghostFinishTime = this.playback.getPlaybackElapsed();
                        print("GhostRunner: GHOST crossed AFTER player — recording ghost time only, no continuation");
                        return;
                    }
                    // Ghost reached the tape at this point in its recorded playback.
                    // Capture so the results card shows ghost's true tape-break time, not
                    // the full recorded duration (which would include any post-finish
                    // overshoot and make ghost look slower than it actually was).
                    this.ghostFinishTime = this.playback.getPlaybackElapsed();
                    // Ghost-wins flow: DO NOT trigger slow-mo or finishRace.
                    // Show "GHOST FINISHED · KEEP GOING" banner, play the loss
                    // announcer, but keep the race ALIVE so the player can
                    // still cross the line themselves and save their real time.
                    // Per device-test backlog item #87 (2026-05-24).
                    this.audioCues?.playYouLost();
                    if (this.uiManager) { this.uiManager.showToast("YOU LOST · keep going to save your time", 5); }
                    print("GhostRunner: GHOST crossed at (" + crossPos.x.toFixed(1) + "," + crossPos.y.toFixed(1) + "," + crossPos.z.toFixed(1) + ") — race continues for player");
                    // Let the ghost run ~1m past the finish line before celebrating
                    // — at typical playback speeds (1.5-2 m/s) ~0.6 s buys ~1 m of
                    // forward travel — so its victory animation doesn't visually
                    // block the tape/finish-line area. The run animation stays
                    // active during this window; playVictoryAnimation fires from
                    // a deferred event and internally stops the run clip before
                    // starting Victory.
                    this.ghostStoppedForContinuation = true;
                    const ghostVictoryDelaySec = 0.6;
                    const ghostVictoryStart = getTime();
                    const ghostVictoryEvt = this.createEvent("UpdateEvent");
                    ghostVictoryEvt.bind(() => {
                        if (getTime() - ghostVictoryStart < ghostVictoryDelaySec) { return; }
                        try { ghostVictoryEvt.enabled = false; } catch (e) {}
                        try { this.avatar?.playVictoryAnimation(); } catch (e) {}
                    });
                    // Arm a 60s auto-DNF safety net so a player who walks away
                    // doesn't leave the race in a half-finished zombie state.
                    this.armGhostWinDnfTimer();
                    // raceDecided locks the avatar expression + HUD gap so the
                    // ghost holds its winning pose, but we leave slowMoActive
                    // false so the playback engine doesn't trigger forceEnd
                    // and finishRace runs only when the PLAYER finishes.
                    this.raceDecided = true;
                    return;
                }
                // Player crossing — capture their time and end the race normally.
                // We only overwrite userFinishTime if it wasn't already set by
                // an earlier tape-break (defensive — first-cross wins).
                if (this.userFinishTime <= 0) {
                    this.userFinishTime = getTime() - this.raceStartTime;
                }
                this.raceDecided = true;
                this.slowMoActive = true;
                this.slowMoEndTime = getTime() + this.finishSlowMoDuration;
                // Cancel any pending DNF timer — player came through after all.
                this.cancelGhostWinDnfTimer();
                // Audio: only play the WIN announcer if the player actually won
                // the head-to-head. If finishWinner was already set to "ghost"
                // (player is finishing AFTER ghost won), the loss announcer
                // already played when ghost crossed — don't stomp it with a
                // contradictory "you win" line. The tape-snap audio (fired
                // unconditionally in GhostFinishLine.breakTape) still gives the
                // satisfying physical beat for the cross itself.
                if (this.finishWinner === "ghost") {
                    print("GhostRunner: PLAYER crossed AFTER ghost — finishing race, no win announcer");
                } else {
                    this.audioCues?.playYouWin();
                    print("GhostRunner: PLAYER crossed at (" + crossPos.x.toFixed(1) + "," + crossPos.y.toFixed(1) + "," + crossPos.z.toFixed(1) + ") — finishRace will fire after slow-mo");
                }
            }
        );
    }

    private disableOldScanGuide(): void {
        if (!this.scanGuide) return;
        try {
            // Disable the script component
            this.scanGuide.enabled = false;
            // Disable indicator scene objects (indFront/Right/Back/Left are children)
            const sgObj = this.scanGuide.getSceneObject();
            sgObj.enabled = false;
            print("GhostRunner: old scanGuide fully disabled");
        } catch (e) {
            print("GhostRunner: scanGuide disable error: " + e);
        }
    }

    private buttonsReady: boolean = false;
    private readonly buttonDistance: number = 80;
    private readonly buttonYOffset: number = -15;
    private readonly buttonSpacing: number = 15;

    // ═══ NAME RACE FLOW ═══

    private nameRaceTransitionEvt: any = null;

    // Schedule the auto-transition from Results → NameRace screen.
    // Plays Results (WIN/LOSS banner + confetti + times) for 5 s so the
    // celebration moment lands, then swaps in the naming screen. User can
    // still RACE AGAIN or MENU during the 5 s window via Results' buttons.
    private scheduleNameRaceTransition(isPB: boolean): void {
        if (!this.uiManager) { return; }
        // Cancel any prior scheduled transition (e.g. user raced twice fast).
        if (this.nameRaceTransitionEvt) {
            try { this.nameRaceTransitionEvt.enabled = false; } catch (e) {}
            this.nameRaceTransitionEvt = null;
        }
        // Shortened from 5 s. The longer window meant users on a loss often
        // tapped MENU before NameRace had a chance to appear, so the attempt
        // saved silently with the auto-name and they thought there was no
        // mic option at all. 2 s still gives the YOU WIN/LOST banner room
        // to land before the screen pivots.
        const delay = 2.0;
        const start = getTime();
        const capturedAutoName = autoName(Date.now());
        const capturedAttemptId = this.lastAttemptId;
        const capturedRunId = this.lastAttemptRunId;
        this.nameRaceTransitionEvt = this.createEvent("UpdateEvent");
        this.nameRaceTransitionEvt.bind(() => {
            if (getTime() - start < delay) { return; }
            try { this.nameRaceTransitionEvt.enabled = false; } catch (e) {}
            this.nameRaceTransitionEvt = null;
            // If user already left Results (clicked RACE AGAIN / MENU) the
            // state will have changed away from Idle. Don't hijack their flow.
            if (this.state !== "Idle") { return; }
            this.dispatchNameRace(isPB, capturedAutoName, capturedAttemptId, capturedRunId);
        });
    }

    // Build the NameRace screen with the just-finished attempt's id/runId
    // captured so the user's Save / UseDate / dictated-name choice updates the
    // correct RaceAttempt record. Drives VoiceNameInput (ASR module) when the
    // user taps TAP TO SPEAK; falls back to auto-name on ASR failure / empty
    // dictation / unavailable hardware.
    private voiceInput: VoiceNameInput | null = null;
    // Re-entrancy flag: set when commitName has run for the current NameRace
    // session. Prevents double-commit if onError + onSave both resolve, or if
    // a stuck ASR safety timer fires after the user already tapped a pill.
    // Reset on every new dispatchNameRace call.
    private nameRaceCommitted: boolean = false;
    // Safety timer that auto-commits autoName if the ASR session gets stuck
    // (no final, no error event after 12 s — observed on Spectacles when the
    // mic permission is silently denied). Reset on every new dispatchNameRace.
    private voiceSafetyEvt: any = null;
    private dispatchNameRace(isPB: boolean, autoNameStr: string, attemptId: string | null, runId: string | null): void {
        if (!this.uiManager) { return; }
        const screen = this.uiManager.getNameRaceScreen();
        // Guard against the build path failing silently — without a screen object
        // we can't render the naming UI at all, so bail straight to Menu with the
        // date-name as fallback so the attempt isn't stranded un-named.
        if (!screen) {
            print("GhostRunner: dispatchNameRace — NameRaceScreen unavailable, committing autoName");
            if (runId && attemptId) {
                try { RaceAttemptStore.renameAttempt(runId, attemptId, autoNameStr); }
                catch (e) { print("GhostRunner: renameAttempt failed: " + e); }
            }
            this.uiManager.hideResults();
            this.uiManager.showScreen("Menu");
            this.setState("Menu");
            return;
        }
        // Clean up any prior voice session (re-entering NameRace shouldn't leak ASR state).
        try { this.voiceInput?.cancel(); } catch (e) {}
        this.voiceInput = null;
        this.nameRaceCommitted = false;
        if (this.voiceSafetyEvt) {
            try { this.voiceSafetyEvt.enabled = false; } catch (e) {}
            this.voiceSafetyEvt = null;
        }

        const cancelVoiceSafety = () => {
            if (this.voiceSafetyEvt) {
                try { this.voiceSafetyEvt.enabled = false; } catch (e) {}
                this.voiceSafetyEvt = null;
            }
        };

        const commitName = (chosen: string) => {
            // Re-entrancy guard. The voice flow has several callback paths that
            // can race (onError + onFinal + safety-timer + user-pinched-Save),
            // and double-commit would call hideNameRaceScreen / showScreen twice
            // and flap the state machine.
            if (this.nameRaceCommitted) { return; }
            this.nameRaceCommitted = true;
            cancelVoiceSafety();
            if (runId && attemptId) {
                try { RaceAttemptStore.renameAttempt(runId, attemptId, chosen); }
                catch (e) { print("GhostRunner: renameAttempt failed: " + e); }
            }
            print("GhostRunner: NameRace saved -> '" + chosen + "'");
            try { this.voiceInput?.cancel(); } catch (e) {}
            this.voiceInput = null;
            if (this.uiManager) {
                this.uiManager.hideNameRaceScreen();
                this.uiManager.hideResults();
                this.uiManager.showScreen("Menu");
            }
            this.setState("Menu");
        };

        const armVoiceSafety = () => {
            // 12 s ceiling on a single ASR listen window. If neither onFinal nor
            // onError fires in that time (silent mic-permission denial seen on
            // Spectacles, or stuck transport), force-commit autoName so the user
            // doesn't get stranded on a listening pulse forever.
            cancelVoiceSafety();
            const start = getTime();
            const SAFETY_SEC = 12.0;
            this.voiceSafetyEvt = this.createEvent("UpdateEvent");
            this.voiceSafetyEvt.bind(() => {
                if (getTime() - start < SAFETY_SEC) { return; }
                cancelVoiceSafety();
                // Only fire if we're still actively listening — if the user already
                // hit Save / Stop / Cancel, voiceInput is null or in confirm/idle.
                const st = this.voiceInput?.getState();
                if (st !== "listening" && st !== "transcribing") { return; }
                print("GhostRunner: ASR safety-timeout — committing autoName");
                if (this.uiManager) { this.uiManager.showToast("No audio · using date instead", 2); }
                commitName(autoNameStr);
            });
        };

        const tryStartVoice = () => {
            if (this.voiceInput) {
                // Already listening; tapping Record again is a no-op (state machine guards this too).
                return;
            }
            try {
                this.voiceInput = new VoiceNameInput(
                    () => require("LensStudio:AsrModule"),
                    {
                        onState: (s: VoiceState) => {
                            if (screen) { screen.setVisualState(s as NameRaceVisualState); }
                            // The persistent NR_Primary / NR_Secondary buttons are wired
                            // ONCE at dispatchNameRace (dispatchPrimary/dispatchSecondary
                            // closures route by current voiceInput state), so no per-state
                            // re-wire is needed — the wireNameRaceTransientButtons no-op
                            // call that used to live here was dead CPU.
                            if (s !== "listening" && s !== "transcribing") { cancelVoiceSafety(); }
                        },
                        onPartial: (text: string) => {
                            if (screen) { screen.updateTranscribing(text); }
                        },
                        onFinal: (text: string) => {
                            cancelVoiceSafety();
                            if (screen) { screen.updateConfirm(text); }
                        },
                        onError: (code: number) => {
                            cancelVoiceSafety();
                            print("GhostRunner: ASR error code=" + code);
                            if (this.uiManager) { this.uiManager.showToast("Couldn't hear you · using date instead", 3); }
                            commitName(autoNameStr);
                        },
                    },
                );
                this.voiceInput.startListening();
                armVoiceSafety();
            } catch (e) {
                print("GhostRunner: voice unavailable: " + e);
                if (this.uiManager) { this.uiManager.showToast("Voice unavailable · using date instead", 3); }
                commitName(autoNameStr);
            }
        };

        const callbacks = {
            onRecord:   () => tryStartVoice(),
            onUseDate:  () => { try { this.voiceInput?.cancel(); } catch (e) {} commitName(autoNameStr); },
            // Listening/Transcribing → Confirm (commit currently-captured text).
            onStop:     () => { try { this.voiceInput?.stop(); } catch (e) {} },
            // Listening/Transcribing → Idle (discard whatever was captured).
            onCancel:   () => {
                try { this.voiceInput?.cancel(); } catch (e) {}
                if (screen) { screen.setVisualState("idle"); }
            },
            // Confirm → commit. Falls back to autoName if transcript was empty.
            onSave:     () => {
                const name = (this.voiceInput?.getFinalText() || "").trim();
                if (name.length === 0) {
                    if (this.uiManager) { this.uiManager.showToast("Empty name · using date instead", 2); }
                    commitName(autoNameStr);
                    return;
                }
                if (screen) { screen.updateSaved(name, isPB); }
                commitName(name);
            },
            // Confirm → re-record.
            onRetry:    () => {
                try { this.voiceInput?.reset(); } catch (e) {}
                try {
                    this.voiceInput?.startListening();
                    armVoiceSafety();
                } catch (e) { commitName(autoNameStr); }
            },
        };

        this.uiManager.buildNameRaceScreen(
            { isPB, autoName: autoNameStr },
            callbacks,
            {
                recordBtn: this.nrRecordBtn || null,
                useDateBtn: this.nrUseDateBtn || null,
            },
        );
        this.uiManager.showScreen("NameRace");
        this.setState("NameRace");

        // Two persistent UIKit buttons (nrRecordBtn / nrUseDateBtn) act as the
        // ONE tappable pair across all VoiceStates — NameRaceScreen relabels +
        // re-positions them per state. The dispatcher closures route the tap to
        // the right callback based on current voiceInput.getState() at the moment
        // of the pinch (not the moment of wiring).
        //   Idle:        Primary=onRecord (TAP TO SPEAK)   Secondary=onUseDate
        //   Listening:   Primary=onStop                    Secondary=onCancel
        //   Transcribing: same as Listening
        //   Confirm:     Primary=onSave                    Secondary=onRetry
        //   Saved:       both buttons hidden (no taps possible)
        // wireButton (B-1 token dedup) ensures the OLD session's NR_Primary handler
        // no-ops on a 2nd race — only the freshest token fires.
        const dispatchPrimary = () => {
            const s = this.voiceInput?.getState() || "idle";
            if (s === "listening" || s === "transcribing") { callbacks.onStop(); }
            else if (s === "confirm") { callbacks.onSave(); }
            else { callbacks.onRecord(); }
        };
        const dispatchSecondary = () => {
            const s = this.voiceInput?.getState() || "idle";
            if (s === "listening" || s === "transcribing") { callbacks.onCancel(); }
            else if (s === "confirm") { callbacks.onRetry(); }
            else { callbacks.onUseDate(); }
        };
        if (this.nrRecordBtn) {
            this.wireButton(this.nrRecordBtn, "NR_Primary", dispatchPrimary);
        }
        if (this.nrUseDateBtn) {
            this.wireButton(this.nrUseDateBtn, "NR_Secondary", dispatchSecondary);
        }
    }

    // Kept for back-compat with the onState/onPartial/onFinal callbacks that
    // call it on every transition. Now a no-op because the two persistent
    // buttons (NR_Primary / NR_Secondary) are wired ONCE at dispatchNameRace
    // and route by current voice state. NameRaceScreen.getStopBtn/etc still
    // exist for any caller that grabs SceneObject refs.
    private wireNameRaceTransientButtons(callbacks: {
        onStop: () => void; onCancel: () => void; onSave: () => void; onRetry: () => void;
    }): void {
        // intentional no-op — see dispatchPrimary/dispatchSecondary above
    }

    // ═══ UI & BUTTONS ═══

    private setupButtons(): void {
        this.wireButton(this.recordButton, "Record", () => {
            if (this.state === "Menu") { this.beginScan("record"); }
        });
        this.wireButton(this.raceButton, "Race", () => {
            if (this.state === "Menu") {
                if (this.hasSavedRuns) {
                    this.beginScan("race");
                } else {
                    this.showFlash("No saved runs!\nRecord a run first");
                    this.flashTimer = 3.0;
                    if (this.uiManager) { this.uiManager.showToast("No saved runs!\nRecord a run first", 3); }
                }
            }
        });
        this.wireButton(this.clearButton, "Clear", () => {
            if (this.state === "Menu") { this.clearAllRuns(); }
        });
        this.wireButton(this.stopButton, "Stop", () => {
            // Paused state means a previous offline Stop attempt parked the recording —
            // pressing Stop again retries the anchor save (now that user might be online).
            if ((this.state === "Recording" || this.state === "Paused") && !this.isSaving) {
                this.stopRecording();
            } else if (this.state === "Countdown" || this.state === "Playing") {
                this.stopPlayback();
                this.showFlash("STOPPED");
            }
        });
        this.wireButton(this.raceAgainButton, "Race Again", () => {
            this.resultTimer = 0;
            this.goToMenuOrIdle();
            this.beginScan("race");
        });
        this.wireButton(this.menuButton, "Menu", () => {
            this.resultTimer = 0;
            this.uiManager?.hideResults();
            this.goToMenuOrIdle();
        });
        this.buttonsReady = true;
        this.showMenuButtons();
        print("GhostRunner: buttons wired");
    }

    private clearAllRuns(): void {
        GhostStorage.clearAllRuns();
        this.lastRecordedRunId = null;
        this.lastRecordedTime = 0;
        this.foundAnchorRunId = null;
        this.foundAnchorPose = null;
        this.checkSavedRuns();
        if (this.uiManager) {
            this.uiManager.updateMenuStats(this.hasSavedRuns, GhostStorage.getBestTime(), GhostStorage.getBestDistance());
            this.uiManager.showToast("Recordings cleared", 2);
        } else {
            this.showFlash("Recordings cleared");
        }
        this.showMenuButtons();
    }

    private wireButton(btn: SceneObject | undefined, name: string, callback: () => void, onHoldChanged?: (held: boolean) => void): void {
        if (!btn) { print("GhostRunner: " + name + " button not wired"); return; }

        const findLabelText = (parent: SceneObject): Text | null => {
            for (let i = 0; i < parent.getChildrenCount(); i++) {
                const child = parent.getChild(i);
                if (child.name === "Label") {
                    try {
                        const txt = child.getComponent("Component.Text") as Text;
                        if (txt) return txt;
                    } catch (e) {}
                }
            }
            for (let i = 0; i < parent.getChildrenCount(); i++) {
                const child = parent.getChild(i);
                try {
                    const txt = child.getComponent("Component.Text") as Text;
                    if (txt) return txt;
                } catch (e) {}
                const nested = findLabelText(child);
                if (nested) return nested;
            }
            return null;
        };
        try {
            const txt = findLabelText(btn);
            if (txt) {
                txt.enabled = true;
                txt.text = name.toUpperCase();
                txt.size = 34;
                try {
                    (txt as any).textFill.mode = 0;
                    (txt as any).textFill.color = new vec4(1, 1, 1, 1);
                } catch (e2) {}
                try { (txt as any).depthTest = false; } catch (e2) {}
                try { (txt as any).renderOrder = 10; } catch (e2) {}
                suppressTextBackground(txt as any);
                print("GhostRunner: " + name + " label set");
            } else {
                print("GhostRunner: " + name + " — no Text child found, label not set");
            }
        } catch (e) {}

        // Per-button generation token. SIK's onTriggerDown / onTriggerStart only
        // expose `.add()` — no public `.remove()`. Re-wiring a persistent button
        // (e.g. nrRecordBtn across two NameRace sessions) would otherwise leave
        // every prior closure registered, so the user's pinch fires every captured
        // callback. The OLDEST closure dominates because it captures the FIRST
        // session's attemptId/runId — silently renaming the wrong attempt.
        //
        // Fix: bump a per-button token on every wire call, store it on the button
        // SceneObject, and have every closure early-return unless its captured
        // token still matches the SceneObject's current token. Old closures stay
        // registered but no-op.
        const myToken = (((btn as any).__wireToken as number) || 0) + 1;
        (btn as any).__wireToken = myToken;
        try {
            const scripts = btn.getComponents("ScriptComponent") as any[];
            print("GhostRunner: " + name + " — scanning " + scripts.length + " ScriptComponents (token=" + myToken + ")");
            for (let i = 0; i < scripts.length; i++) {
                const sc = scripts[i];
                // UIKit exposes onTriggerDown, which fires at the intended press moment. Some older SIK
                // button scripts expose only onTriggerStart, so use it as a compatibility fallback.
                if (sc && sc.onTriggerDown && typeof sc.onTriggerDown.add === "function") {
                    sc.onTriggerDown.add(() => {
                        if ((btn as any).__wireToken !== myToken) { return; }
                        if (onHoldChanged) { onHoldChanged(true); }
                        print("GhostRunner: " + name + " BUTTON PRESSED state=" + this.state);
                        this.audioCues?.playMenuSelect();
                        callback();
                    });
                    this.bindButtonReleaseEvents(scripts, name, onHoldChanged);
                    print("GhostRunner: " + name + " wired via onTriggerDown (UIKit)");
                    return;
                }
                if (sc && sc.onTriggerStart && typeof sc.onTriggerStart.add === "function") {
                    sc.onTriggerStart.add(() => {
                        if ((btn as any).__wireToken !== myToken) { return; }
                        if (onHoldChanged) { onHoldChanged(true); }
                        print("GhostRunner: " + name + " BUTTON PRESSED state=" + this.state);
                        this.audioCues?.playMenuSelect();
                        callback();
                    });
                    this.bindButtonReleaseEvents(scripts, name, onHoldChanged);
                    print("GhostRunner: " + name + " wired via onTriggerStart (SIK)");
                    return;
                }
            }
        } catch (e) {
            print("GhostRunner: " + name + " wire error: " + e);
        }

        print("GhostRunner: WARNING — " + name + " button has no trigger event!");
    }

    private bindButtonReleaseEvents(scripts: any[], name: string, onHoldChanged?: (held: boolean) => void): void {
        if (!onHoldChanged) { return; }
        let wiredRelease = false;
        const releaseNames = ["onTriggerUp", "onTriggerEnd", "onTriggerCanceled", "onTriggerCancel"];
        for (let i = 0; i < scripts.length; i++) {
            const sc = scripts[i];
            for (let j = 0; j < releaseNames.length; j++) {
                const evt = sc ? sc[releaseNames[j]] : null;
                if (evt && typeof evt.add === "function") {
                    evt.add(() => {
                        onHoldChanged(false);
                    });
                    wiredRelease = true;
                }
            }
        }
        if (!wiredRelease) {
            print("GhostRunner: " + name + " hold release event not found");
        }
    }

    private showMenuButtons(): void {
        if (!this.buttonsReady) { return; }
        if (this.uiManager) {
            // UIManager controls visibility via roots, but ensure all buttons are enabled
            // so they show when their parent root is enabled
            if (this.recordButton) this.recordButton.enabled = true;
            if (this.raceButton) this.raceButton.enabled = true;
            if (this.clearButton) this.clearButton.enabled = true;
            if (this.stopButton) this.stopButton.enabled = false;
            if (this.raceAgainButton) this.raceAgainButton.enabled = true;
            if (this.menuButton) this.menuButton.enabled = true;
            return;
        }
        if (this.recordButton) { this.recordButton.enabled = true; }
        if (this.raceButton) { this.raceButton.enabled = this.hasSavedRuns; }
        if (this.clearButton) { this.clearButton.enabled = true; }
        if (this.stopButton) { this.stopButton.enabled = false; }
    }

    private showStopButton(): void {
        if (!this.buttonsReady) { return; }
        if (this.uiManager) return; // stop button is always enabled, parent root controls visibility
        if (this.recordButton) { this.recordButton.enabled = false; }
        if (this.raceButton) { this.raceButton.enabled = false; }
        if (this.clearButton) { this.clearButton.enabled = false; }
        if (this.stopButton) { this.stopButton.enabled = true; }
    }

    private hideButtons(): void {
        if (this.uiManager) return; // parent roots control visibility
        if (this.recordButton) { this.recordButton.enabled = false; }
        if (this.raceButton) { this.raceButton.enabled = false; }
        if (this.clearButton) { this.clearButton.enabled = false; }
        if (this.stopButton) { this.stopButton.enabled = false; }
    }

}
