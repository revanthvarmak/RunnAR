import {AnchorModule} from "Spatial Anchors.lspkg/AnchorModule"
import {AnchorSession, AnchorSessionOptions} from "Spatial Anchors.lspkg/AnchorSession"
import {Anchor, State} from "Spatial Anchors.lspkg/Anchor"

@component
export class GhostAnchorManager extends BaseScriptComponent {
    @input anchorModule!: AnchorModule;
    @input cameraObject!: SceneObject;

    private anchorSession: AnchorSession | null = null;
    private sessionReady: boolean = false;
    private initAttempts: number = 0;
    private readonly maxInitAttempts: number = 5;
    private readonly initRetryDelay: number = 2.0;
    private readonly initTimeoutSec: number = 8.0;
    public initFailed: boolean = false;
    // Generation counter for openSession attempts. Bumped at the top of every
    // tryInit so a slow-to-resolve openSession promise from a TIMED-OUT prior
    // attempt can detect that its session is stale (myGen !== currentInitGen)
    // and abandon — otherwise it would wire a SECOND onAnchorNearby listener
    // on top of whatever the live attempt registered, producing duplicate
    // anchor-found events for every nearby anchor.
    private currentInitGen: number = 0;

    private cachedAnchors: {id: string, anchor: Anchor}[] = [];

    onFoundAnchor: ((anchorId: string, anchorPose: mat4) => void) | null = null;
    // Fired when a previously-Found anchor reports tracking lost. Consumers (e.g.
    // GhostRunner during a race) need this so they can abort the race instead of
    // continuing to project against a stale world transform — without it, the
    // gap HUD and ghost position drift to garbage values silently.
    onLostAnchor: ((anchorId: string) => void) | null = null;

    onAwake(): void {
        this.createEvent("OnStartEvent").bind(() => this.tryInit());
    }

    private tryInit(): void {
        this.initAttempts++;
        const myGen = ++this.currentInitGen;
        print("GhostAnchorManager: init attempt " + this.initAttempts + "/" + this.maxInitAttempts + " (gen=" + myGen + ")");

        let settled = false;

        this.initSession(myGen).then(() => {
            if (settled) { return; }
            settled = true;
            print("GhostAnchorManager: init SUCCEEDED on attempt " + this.initAttempts);
        }).catch((e: any) => {
            if (settled) { return; }
            settled = true;
            print("GhostAnchorManager: init attempt " + this.initAttempts + " REJECTED: " + e);
            this.scheduleRetry();
        });

        const timeout = this.createEvent("DelayedCallbackEvent");
        timeout.bind(() => {
            if (settled) { return; }
            settled = true;
            print("GhostAnchorManager: init attempt " + this.initAttempts + " TIMED OUT after " + this.initTimeoutSec + "s");
            this.scheduleRetry();
        });
        timeout.reset(this.initTimeoutSec);
    }

    private scheduleRetry(): void {
        if (this.initAttempts < this.maxInitAttempts) {
            print("GhostAnchorManager: retrying in " + this.initRetryDelay + "s...");
            const delay = this.createEvent("DelayedCallbackEvent");
            delay.bind(() => this.tryInit());
            delay.reset(this.initRetryDelay);
        } else {
            this.initFailed = true;
            print("GhostAnchorManager: ALL " + this.maxInitAttempts + " attempts failed — anchors UNAVAILABLE");
        }
    }

    private async initSession(myGen: number): Promise<void> {
        print("GhostAnchorManager: calling openSession... (gen=" + myGen + ")");
        const options = new AnchorSessionOptions();
        options.scanForWorldAnchors = true;
        options.area = "ghost-runner";

        const session = await this.anchorModule.openSession(options);
        // Generation gate: if a retry started while this openSession was still
        // pending, abandon this stale session. Don't wire its listeners, don't
        // assign it as the live anchorSession — that would shadow the newer
        // attempt and produce duplicate onAnchorNearby events. The orphan
        // session will be garbage-collected by the SDK when no references
        // remain.
        if (myGen !== this.currentInitGen) {
            print("GhostAnchorManager: discarding stale openSession (gen=" + myGen + ", current=" + this.currentInitGen + ")");
            return;
        }
        this.anchorSession = session;
        print("GhostAnchorManager: openSession returned, wiring events...");
        this.anchorSession.onAnchorNearby.add(this.handleAnchorNearby.bind(this));
        this.sessionReady = true;
        print("GhostAnchorManager: session ready, area=ghost-runner");
    }

    private handleAnchorNearby(anchor: Anchor): void {
        const anchorId = anchor.id;
        print("GhostAnchorManager: anchor nearby: " + anchorId + " state=" + anchor.state);

        if (anchor.state === State.Error) {
            print("GhostAnchorManager: anchor " + anchorId + " in Error state, skipping");
            return;
        }

        if (anchor.state === State.Found) {
            this.onAnchorFoundHandler(anchor);
        } else {
            anchor.onFound.add(() => {
                print("GhostAnchorManager: anchor onFound fired: " + anchorId);
                this.onAnchorFoundHandler(anchor);
            });
            anchor.onError.add((err: Error) => {
                print("GhostAnchorManager: anchor ERROR: " + anchorId + " " + err);
            });
        }
    }

    private onAnchorFoundHandler(anchor: Anchor): void {
        const pose = anchor.toWorldFromAnchor;
        if (!pose) {
            print("GhostAnchorManager: anchor " + anchor.id + " Found but pose undefined");
            return;
        }
        const p = pose.column3;
        print("GhostAnchorManager: anchor FOUND " + anchor.id + " pose=(" + p.x.toFixed(1) + "," + p.y.toFixed(1) + "," + p.z.toFixed(1) + ")");

        const existing = this.cachedAnchors.find(a => a.id === anchor.id);
        if (!existing) {
            this.cachedAnchors.push({id: anchor.id, anchor: anchor});
            anchor.onLost.add(() => {
                print("GhostAnchorManager: removing lost anchor from cache: " + anchor.id);
                this.cachedAnchors = this.cachedAnchors.filter(a => a.id !== anchor.id);
                if (this.onLostAnchor) {
                    try { this.onLostAnchor(anchor.id); }
                    catch (e) { print("GhostAnchorManager: onLostAnchor listener threw: " + e); }
                }
            });
        }
        // Notify listener for every Found callback, even if the anchor is already cached.
        // Without this, race-flow code that subscribes to onFoundAnchor after the initial
        // cache push (e.g. the ScanForRace timeout retry path) never sees the match and
        // falls back to "No ghost found here" even though the anchor IS available.
        // Wrapped in try/catch so a bad listener can't drop us out of cache maintenance.
        if (this.onFoundAnchor) {
            try { this.onFoundAnchor(anchor.id, pose); }
            catch (e) { print("GhostAnchorManager: onFoundAnchor listener threw: " + e); }
        }
    }

    public getCachedAnchors(): {id: string, pose: mat4}[] {
        const result: {id: string, pose: mat4}[] = [];
        for (const entry of this.cachedAnchors) {
            const pose = entry.anchor.toWorldFromAnchor;
            if (pose) {
                result.push({id: entry.id, pose: pose});
            }
        }
        return result;
    }

    public async createAndSaveAnchor(atTransform: mat4): Promise<string | null> {
        if (!this.anchorSession || !this.sessionReady) {
            print("GhostAnchorManager: session not ready, cannot create anchor");
            return null;
        }

        try {
            print("GhostAnchorManager: creating anchor...");
            const anchor = await this.anchorSession.createWorldAnchor(atTransform);
            print("GhostAnchorManager: anchor created, saving...");
            await this.anchorSession.saveAnchor(anchor);
            const anchorId = anchor.id;
            const p = atTransform.column3;
            print("GhostAnchorManager: anchor SAVED at (" + p.x.toFixed(1) + "," + p.y.toFixed(1) + "," + p.z.toFixed(1) + ") id=" + anchorId);

            this.cachedAnchors.push({id: anchorId, anchor: anchor});
            print("GhostAnchorManager: anchor added to cache (total cached: " + this.cachedAnchors.length + ")");

            return anchorId;
        } catch (e) {
            print("GhostAnchorManager: failed to create/save anchor: " + e);
            return null;
        }
    }

    public isReady(): boolean {
        return this.sessionReady;
    }
}
