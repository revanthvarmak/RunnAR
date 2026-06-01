import {GhostPose, HandJointData, QuatObj, Vec3Obj} from "./GhostTypes"
import {RaceAttemptStore} from "./RaceAttemptStore"

declare const global: {
    persistentStorageSystem?: {
        store?: any;
    };
};

export interface StoredRun {
    id: string;
    timestamp: number;
    duration: number;
    poseCount: number;
    distance: number;
    locationId?: string;
    anchorOriginTransform?: number[];
    poses: GhostPose[];
}

interface RunIndexEntry {
    id: string;
    timestamp: number;
    duration: number;
    poseCount: number;
    distance: number;
    locationId?: string;
    anchorId?: string;
    startPos?: Vec3Obj;
    // Personal-best across all races on this recorded route. Updated only when the
    // player crosses the finish line first (true "wins"). undefined = never raced.
    bestRaceTime?: number;
    // Time of the most recent race attempt on this route, regardless of outcome.
    // Updated on every finish; useful for "you ran this 12s slower than last time".
    lastRaceTime?: number;
}

export interface RunIndex {
    runs: RunIndexEntry[];
    bestTime: number;
    bestRunId: string;
}

export class GhostStorage {
    private static readonly RUN_KEY_PREFIX: string = "ghost_run_";
    private static readonly INDEX_KEY: string = "ghost_run_index";
    private static readonly LOC_INDEX_PREFIX: string = "ghost_loc_index_";
    private static readonly MAX_RUNS: number = 10;
    private static readonly STORAGE_WARN_BYTES: number = 50 * 1024 * 1024;

    // Returns the new runId on durable persistence success, or null if the run
    // could not be saved. Callers MUST check for null and surface the failure
    // to the user — earlier behavior of returning the id even when the store
    // was unavailable led to "Run saved!" toasts for runs that didn't survive
    // the session (Codex HIGH finding).
    static saveRun(poses: GhostPose[], totalDistance: number, locationId?: string, anchorId?: string, anchorOriginTransform?: number[]): string | null {
        const timestamp = Date.now();
        const runId = "run_" + timestamp.toString(36);
        const safePoses = GhostStorage.sanitizePoses(poses);
        const storedRun: StoredRun = {
            id: runId,
            timestamp: timestamp,
            duration: safePoses.length > 0 ? safePoses[safePoses.length - 1].t : 0,
            poseCount: safePoses.length,
            distance: GhostStorage.sanitizeNumber(totalDistance),
            poses: safePoses,
        };
        if (locationId) { storedRun.locationId = locationId; }
        if (anchorOriginTransform) { storedRun.anchorOriginTransform = anchorOriginTransform; }

        const store = GhostStorage.getStore();
        if (!store) {
            print("GhostStorage: persistentStorageSystem.store unavailable, save FAILED (returning null)");
            return null;
        }

        try {
            store.putString(GhostStorage.getRunKey(runId), JSON.stringify(storedRun));
        } catch (e) {
            print("GhostStorage: failed to save run blob " + runId + ": " + e);
            return null;
        }

        const indexEntry: RunIndexEntry = {
            id: storedRun.id,
            timestamp: storedRun.timestamp,
            duration: storedRun.duration,
            poseCount: storedRun.poseCount,
            distance: storedRun.distance,
            startPos: safePoses.length > 0 ? { x: safePoses[0].p.x, y: safePoses[0].p.y, z: safePoses[0].p.z } : undefined,
        };
        if (locationId) { indexEntry.locationId = locationId; }
        if (anchorId) { indexEntry.anchorId = anchorId; }

        // Update global index
        const index = GhostStorage.getRunIndex();
        index.runs = index.runs.filter((run) => run.id !== runId);
        index.runs.push(indexEntry);
        index.runs.sort((a, b) => b.timestamp - a.timestamp);
        GhostStorage.updateBestRun(index);

        // Prune oldest non-PR runs if over limit. CRITICAL: collect victims
        // here but defer the actual delete operations until AFTER saveIndex
        // succeeds. The earlier ordering (delete first, then saveIndex) was a
        // data-loss bug: a quota-throw on saveIndex would only roll back the
        // new run blob, leaving the prune-victims permanently destroyed even
        // though the save they enabled never actually committed.
        const victims: { id: string; locId?: string }[] = [];
        while (index.runs.length > GhostStorage.MAX_RUNS) {
            // runs are sorted newest-first, so oldest is at end
            let victimIdx = -1;
            for (let i = index.runs.length - 1; i >= 0; i--) {
                if (index.runs[i].id !== index.bestRunId) {
                    victimIdx = i;
                    break;
                }
            }
            if (victimIdx < 0) { break; }
            const victim = index.runs[victimIdx];
            // Remove only from the in-memory index. Actual storage deletes happen
            // post-saveIndex below.
            index.runs.splice(victimIdx, 1);
            victims.push({ id: victim.id, locId: victim.locationId });
        }
        // If the index write fails (quota exceeded, transient putString error) the
        // run blob written at line 72 would otherwise orphan — present in storage
        // forever, invisible to getRunIndex, never reclaimed by MAX_RUNS pruning
        // (pruning iterates the index, not the blob keys). Roll back the blob so
        // the user's storage budget isn't silently consumed by every failed save.
        // Victims are intact at this point — if saveIndex throws we abort without
        // having deleted any of them, preserving prior data.
        try {
            GhostStorage.saveIndex(index);
        } catch (e) {
            print("GhostStorage: saveIndex failed for " + runId + " — rolling back run blob (no prune victims touched): " + e);
            try { GhostStorage.removeKey(store, GhostStorage.getRunKey(runId)); }
            catch (e2) { print("GhostStorage: rollback removeKey also failed: " + e2); }
            throw e;
        }
        // saveIndex succeeded — NOW it's safe to delete victim blobs + their
        // race-attempt payloads + their location-index entries. Each victim is
        // best-effort: a per-victim failure here only leaks that one victim's
        // blob, doesn't corrupt the global index.
        for (const v of victims) {
            const pStore = GhostStorage.getStore();
            if (pStore) {
                try { GhostStorage.removeKey(pStore, GhostStorage.getRunKey(v.id)); }
                catch (e) { print("GhostStorage: failed to remove pruned blob " + v.id + ": " + e); }
            }
            try { RaceAttemptStore.clearAttemptsForRun(v.id); }
            catch (e) { print("GhostStorage: failed to clear attempts for pruned run " + v.id + ": " + e); }
            if (v.locId) {
                try {
                    const locIdx = GhostStorage.getRunIndex(v.locId);
                    locIdx.runs = locIdx.runs.filter((r: any) => r.id !== v.id);
                    GhostStorage.updateBestRun(locIdx);
                    GhostStorage.saveIndex(locIdx, v.locId);
                } catch (e) { print("GhostStorage: location-index prune failed for " + v.id + ": " + e); }
            }
            print("GhostStorage: pruned old run " + v.id);
        }

        // Update location-specific index
        if (locationId) {
            const locIndex = GhostStorage.getRunIndex(locationId);
            locIndex.runs = locIndex.runs.filter((run) => run.id !== runId);
            locIndex.runs.push(indexEntry);
            locIndex.runs.sort((a, b) => b.timestamp - a.timestamp);
            GhostStorage.updateBestRun(locIndex);
            // Best-effort — the global index above is the source of truth for
            // findRunByAnchorId / getBestRunId, so a location-index failure here
            // doesn't strand the run. Don't re-throw.
            try { GhostStorage.saveIndex(locIndex, locationId); }
            catch (e) { print("GhostStorage: location-index saveIndex failed (non-fatal): " + e); }
        }

        const usage = GhostStorage.getStorageUsage();
        if (usage > GhostStorage.STORAGE_WARN_BYTES) {
            print("GhostStorage: warning - ghost data using about " + usage + " bytes");
        }

        return runId;
    }

    static loadRun(runId: string): StoredRun | null {
        if (!runId) {
            return null;
        }

        const store = GhostStorage.getStore();
        if (!store) {
            return null;
        }

        let raw: string | null = null;
        try {
            raw = GhostStorage.normalizeStoredString(store.getString(GhostStorage.getRunKey(runId)));
        } catch (e) {
            print("GhostStorage: failed to load run " + runId + ": " + e);
            return null;
        }

        if (!raw) {
            return null;
        }

        try {
            const parsed = JSON.parse(raw);
            if (!GhostStorage.isValidStoredRun(parsed)) {
                print("GhostStorage: corrupt run data for " + runId);
                return null;
            }

            parsed.poses = GhostStorage.sanitizePoses(parsed.poses);
            parsed.poseCount = parsed.poses.length;
            parsed.duration = parsed.poses.length > 0 ? parsed.poses[parsed.poses.length - 1].t : 0;
            parsed.distance = GhostStorage.sanitizeNumber(parsed.distance);
            return parsed;
        } catch (e) {
            print("GhostStorage: corrupt JSON for run " + runId + ": " + e);
            return null;
        }
    }

    static findRunByAnchorId(anchorId: string): string | null {
        const index = GhostStorage.getRunIndex();
        print("GhostStorage: findRunByAnchorId looking for '" + anchorId + "' in " + index.runs.length + " runs");
        for (const entry of index.runs) {
            print("GhostStorage:   run=" + entry.id + " anchorId=" + (entry.anchorId || "NONE"));
            if (entry.anchorId === anchorId) { return entry.id; }
        }
        print("GhostStorage: NO MATCH for anchor " + anchorId);
        return null;
    }

    // Lookup the bestRaceTime for a runId. Used by the anchor-selection sweep to
    // prefer the run with the lowest PB time when multiple anchors are in range,
    // so race-again on a route the user has improved races against their PB
    // recording instead of just whichever anchor was closest. Returns Infinity
    // for runs that haven't been raced yet (so they sort last vs raced runs).
    static getBestRaceTime(runId: string): number {
        const index = GhostStorage.getRunIndex();
        for (const entry of index.runs) {
            if (entry.id === runId) {
                return (typeof entry.bestRaceTime === "number" && entry.bestRaceTime > 0)
                    ? entry.bestRaceTime
                    : Number.POSITIVE_INFINITY;
            }
        }
        return Number.POSITIVE_INFINITY;
    }

    static getRunIndex(locationId?: string): RunIndex {
        const emptyIndex = GhostStorage.createEmptyIndex();
        const store = GhostStorage.getStore();
        if (!store) {
            return emptyIndex;
        }

        const indexKey = locationId ? GhostStorage.LOC_INDEX_PREFIX + locationId : GhostStorage.INDEX_KEY;
        let raw: string | null = null;
        try {
            raw = GhostStorage.normalizeStoredString(store.getString(indexKey));
        } catch (e) {
            print("GhostStorage: failed to load run index: " + e);
            return emptyIndex;
        }

        if (!raw) {
            return emptyIndex;
        }

        try {
            const parsed = JSON.parse(raw);
            if (!GhostStorage.isValidRunIndex(parsed)) {
                print("GhostStorage: corrupt run index");
                return emptyIndex;
            }

            const sanitized: RunIndex = {
                runs: parsed.runs.map((run: RunIndexEntry) => {
                    const entry: RunIndexEntry = {
                        id: run.id,
                        timestamp: GhostStorage.sanitizeNumber(run.timestamp),
                        duration: GhostStorage.sanitizeNumber(run.duration),
                        poseCount: GhostStorage.sanitizeNumber(run.poseCount),
                        distance: GhostStorage.sanitizeNumber(run.distance),
                    };
                    if (run.startPos && GhostStorage.isValidVec3(run.startPos)) {
                        entry.startPos = GhostStorage.cloneVec3(run.startPos);
                    }
                    if (run.locationId) { entry.locationId = run.locationId; }
                    if (run.anchorId) { entry.anchorId = run.anchorId; }
                    if (typeof run.bestRaceTime === "number") { entry.bestRaceTime = run.bestRaceTime; }
                    if (typeof run.lastRaceTime === "number") { entry.lastRaceTime = run.lastRaceTime; }
                    return entry;
                }),
                bestTime: GhostStorage.sanitizeNumber(parsed.bestTime),
                bestRunId: parsed.bestRunId,
            };

            sanitized.runs.sort((a, b) => b.timestamp - a.timestamp);
            GhostStorage.updateBestRun(sanitized);
            return sanitized;
        } catch (e) {
            print("GhostStorage: corrupt run index JSON: " + e);
            return emptyIndex;
        }
    }

    static deleteRun(runId: string): void {
        if (!runId) {
            return;
        }

        const index = GhostStorage.getRunIndex();
        if (runId === index.bestRunId) {
            print("GhostStorage: refusing to delete PR run " + runId);
            return;
        }

        const store = GhostStorage.getStore();
        if (!store) {
            return;
        }

        GhostStorage.removeKey(store, GhostStorage.getRunKey(runId));
        // Drop the run's race attempts in lockstep — see prune path above.
        try { RaceAttemptStore.clearAttemptsForRun(runId); } catch (e) { print("GhostStorage: failed to clear attempts for deleted run " + runId + ": " + e); }

        index.runs = index.runs.filter((run) => run.id !== runId);
        GhostStorage.updateBestRun(index);
        GhostStorage.saveIndex(index);
    }

    // playerCrossed=true counts this race toward PB. Loss times (player didn't
    // finish) still update lastRaceTime for trend tracking, but never overwrite
    // bestRaceTime — losses can't be PBs.
    static updateRaceTime(runId: string, raceTime: number, playerCrossed: boolean = true): { isNewPB: boolean; prevBest?: number } {
        const index = GhostStorage.getRunIndex();
        const entry = index.runs.find((r) => r.id === runId);
        if (!entry) {
            print("GhostStorage.updateRaceTime: run " + runId + " not in index");
            return { isNewPB: false };
        }
        // PB comparison uses a small epsilon (10ms) instead of tenths-quantization.
        // Previous quantize-to-tenths approach hid legitimate improvements within
        // the same displayed tenth (e.g. 12.49→12.45 didn't count as PB even though
        // it was a real 40ms improvement). Epsilon filters float-precision noise
        // (typically <1ms) without rejecting real-world improvements. (Codex round 2
        // bug #C6.)
        const PB_EPSILON_SECONDS = 0.01;
        const rawPrev = entry.bestRaceTime;
        let isNewPB = false;
        entry.lastRaceTime = raceTime;
        if (playerCrossed && (rawPrev === undefined || raceTime < rawPrev - PB_EPSILON_SECONDS)) {
            entry.bestRaceTime = raceTime;
            isNewPB = true;
        }
        GhostStorage.saveIndex(index);
        if (entry.locationId) {
            const locIdx = GhostStorage.getRunIndex(entry.locationId);
            const locEntry = locIdx.runs.find((r: any) => r.id === runId);
            if (locEntry) {
                locEntry.lastRaceTime = raceTime;
                if (isNewPB) { locEntry.bestRaceTime = raceTime; }
                GhostStorage.saveIndex(locIdx, entry.locationId);
            }
        }
        print("GhostStorage.updateRaceTime: " + runId + " raceTime=" + raceTime.toFixed(2) + " prevBest=" + (rawPrev !== undefined ? rawPrev.toFixed(2) : "-") + " isNewPB=" + isNewPB);
        return { isNewPB, prevBest: rawPrev };
    }

    // Link a cross-session anchorId to an already-saved run. Used when the run was
    // persisted FIRST (instant, offline-safe) and the cloud anchor save happens after
    // in the background. Without this, runs saved while the anchor is pending stay
    // same-session-only even when the anchor eventually succeeds.
    static attachAnchor(runId: string, anchorId: string): boolean {
        const index = GhostStorage.getRunIndex();
        const entry = index.runs.find((r) => r.id === runId);
        if (!entry) {
            print("GhostStorage.attachAnchor: run " + runId + " not in index");
            return false;
        }
        entry.anchorId = anchorId;
        GhostStorage.updateBestRun(index);
        GhostStorage.saveIndex(index);
        if (entry.locationId) {
            const locIdx = GhostStorage.getRunIndex(entry.locationId);
            const locEntry = locIdx.runs.find((r: any) => r.id === runId);
            if (locEntry) {
                locEntry.anchorId = anchorId;
                GhostStorage.saveIndex(locIdx, entry.locationId);
            }
        }
        print("GhostStorage.attachAnchor: run " + runId + " -> anchor " + anchorId);
        return true;
    }

    static clearAllRuns(): void {
        const store = GhostStorage.getStore();
        if (!store) { return; }
        const index = GhostStorage.getRunIndex();
        print("GhostStorage: clearing ALL " + index.runs.length + " runs");
        for (const entry of index.runs) {
            GhostStorage.removeKey(store, GhostStorage.getRunKey(entry.id));
            // Drop the run's race attempts in lockstep so CLEAR truly wipes
            // everything, not just route blobs.
            try { RaceAttemptStore.clearAttemptsForRun(entry.id); } catch (e) { print("GhostStorage: failed to clear attempts for " + entry.id + ": " + e); }
            print("GhostStorage:   deleted " + entry.id);
        }
        const emptyIndex = GhostStorage.createEmptyIndex();
        GhostStorage.saveIndex(emptyIndex);
        print("GhostStorage: all runs cleared");
    }

    static getLastRunId(locationId?: string): string | null {
        const index = GhostStorage.getRunIndex(locationId);
        return index.runs.length > 0 ? index.runs[0].id : null;
    }

    static getBestRunId(locationId?: string): string | null {
        const index = GhostStorage.getRunIndex(locationId);
        return index.bestRunId || null;
    }

    static getBestTime(locationId?: string): number {
        const index = GhostStorage.getRunIndex(locationId);
        return index.bestTime;
    }

    static getBestDistance(locationId?: string): number {
        const index = GhostStorage.getRunIndex(locationId);
        if (!index.bestRunId) { return 0; }
        for (let i = 0; i < index.runs.length; i++) {
            if (index.runs[i].id === index.bestRunId) { return index.runs[i].distance; }
        }
        return 0;
    }

    static findNearbyRun(x: number, y: number, z: number, threshold: number, maxAgeMs?: number): string | null {
        const index = GhostStorage.getRunIndex();
        const now = Date.now();
        let bestId: string | null = null;
        let bestDist = threshold;
        for (const entry of index.runs) {
            if (!entry.startPos) { continue; }
            if (maxAgeMs !== undefined && (now - entry.timestamp) > maxAgeMs) { continue; }
            const dx = entry.startPos.x - x;
            const dy = entry.startPos.y - y;
            const dz = entry.startPos.z - z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist < bestDist) {
                bestDist = dist;
                bestId = entry.id;
            }
        }
        return bestId;
    }

    static getStorageUsage(): number {
        const index = GhostStorage.getRunIndex();
        let totalBytes = GhostStorage.estimateBytes(JSON.stringify(index));

        for (let i = 0; i < index.runs.length; i++) {
            const run = GhostStorage.loadRun(index.runs[i].id);
            if (!run) {
                continue;
            }
            totalBytes += GhostStorage.estimateBytes(JSON.stringify(run));
        }

        return totalBytes;
    }

    private static createEmptyIndex(): RunIndex {
        return {
            runs: [],
            bestTime: 0,
            bestRunId: "",
        };
    }

    private static getStore(): any | null {
        try {
            if (!global || !global.persistentStorageSystem || !global.persistentStorageSystem.store) {
                return null;
            }
            return global.persistentStorageSystem.store;
        } catch (e) {
            print("GhostStorage: persistent storage unavailable: " + e);
            return null;
        }
    }

    private static saveIndex(index: RunIndex, locationId?: string): void {
        const store = GhostStorage.getStore();
        if (!store) {
            return;
        }

        const indexKey = locationId ? GhostStorage.LOC_INDEX_PREFIX + locationId : GhostStorage.INDEX_KEY;
        try {
            store.putString(indexKey, JSON.stringify(index));
        } catch (e) {
            print("GhostStorage: failed to save run index: " + e);
        }
    }

    private static removeKey(store: any, key: string): void {
        try {
            if (typeof store.remove === "function") {
                store.remove(key);
                return;
            }
            if (typeof store.removeString === "function") {
                store.removeString(key);
                return;
            }
            store.putString(key, "");
        } catch (e) {
            print("GhostStorage: failed to delete key " + key + ": " + e);
        }
    }

    private static updateBestRun(index: RunIndex): void {
        index.bestTime = 0;
        index.bestRunId = "";

        // Two-pass selection: prefer runs the user has actually raced (lowest
        // bestRaceTime wins) over runs known only by their recording duration.
        // The PB-stripped menu BEST and loadAndRaceBestRun both consume bestRunId,
        // so the user's *raced* best appears in the UI and gets selected by the
        // race-again flow when multiple anchors are near. Falls back to the
        // shortest recording duration only when nothing has been raced yet.
        let bestRaceTime = 0;
        let bestRaceRunId = "";
        for (let i = 0; i < index.runs.length; i++) {
            const run = index.runs[i];
            if (typeof run.bestRaceTime === "number" && run.bestRaceTime > 0) {
                if (bestRaceTime === 0 || run.bestRaceTime < bestRaceTime) {
                    bestRaceTime = run.bestRaceTime;
                    bestRaceRunId = run.id;
                }
            }
        }
        if (bestRaceRunId) {
            index.bestTime = bestRaceTime;
            index.bestRunId = bestRaceRunId;
            return;
        }

        // No raced runs yet — fall back to the shortest recording duration.
        for (let i = 0; i < index.runs.length; i++) {
            const run = index.runs[i];
            if (index.bestTime === 0 || run.duration < index.bestTime) {
                index.bestTime = run.duration;
                index.bestRunId = run.id;
            }
        }
    }

    private static getRunKey(runId: string): string {
        return GhostStorage.RUN_KEY_PREFIX + runId;
    }

    private static normalizeStoredString(value: any): string | null {
        if (value === null || value === undefined || value === "") {
            return null;
        }
        return String(value);
    }

    private static sanitizePoses(poses: GhostPose[]): GhostPose[] {
        if (!Array.isArray(poses)) {
            return [];
        }

        const sanitized: GhostPose[] = [];
        for (let i = 0; i < poses.length; i++) {
            const pose = poses[i];
            if (!GhostStorage.isValidGhostPose(pose)) {
                continue;
            }

            // Hand-joint data (pose.lh / pose.rh) was historically captured per
            // pose but never consumed. Sanitize layer no longer writes them so
            // new saves carry only {t, p, r} — ~75% per-pose size cut. Old loaded
            // poses may still contain the legacy fields; we just don't propagate.
            sanitized.push({
                t: GhostStorage.sanitizeNumber(pose.t),
                p: GhostStorage.cloneVec3(pose.p),
                r: GhostStorage.cloneQuat(pose.r),
            });
        }

        sanitized.sort((a, b) => a.t - b.t);
        return sanitized;
    }

    private static cloneVec3(value: Vec3Obj): Vec3Obj {
        return {
            x: GhostStorage.sanitizeNumber(value.x),
            y: GhostStorage.sanitizeNumber(value.y),
            z: GhostStorage.sanitizeNumber(value.z),
        };
    }

    private static cloneQuat(value: QuatObj): QuatObj {
        return {
            x: GhostStorage.sanitizeNumber(value.x),
            y: GhostStorage.sanitizeNumber(value.y),
            z: GhostStorage.sanitizeNumber(value.z),
            w: GhostStorage.sanitizeNumber(value.w),
        };
    }

    private static cloneHandJointData(value: HandJointData | null): HandJointData | null {
        if (value === null) {
            return null;
        }

        return {
            tracked: !!value.tracked,
            joints: Array.isArray(value.joints)
                ? value.joints
                    .filter((joint) => GhostStorage.isValidVec3(joint))
                    .map((joint) => GhostStorage.cloneVec3(joint))
                : [],
        };
    }

    private static sanitizeNumber(value: number): number {
        return typeof value === "number" && isFinite(value) ? value : 0;
    }

    private static estimateBytes(value: string): number {
        let bytes = 0;
        for (let i = 0; i < value.length; i++) {
            const code = value.charCodeAt(i);
            if (code <= 0x7f) {
                bytes += 1;
            } else if (code <= 0x7ff) {
                bytes += 2;
            } else {
                bytes += 3;
            }
        }
        return bytes;
    }

    private static isValidStoredRun(value: any): value is StoredRun {
        return !!value
            && typeof value.id === "string"
            && typeof value.timestamp === "number"
            && typeof value.duration === "number"
            && typeof value.poseCount === "number"
            && typeof value.distance === "number"
            && Array.isArray(value.poses);
    }

    private static isValidRunIndex(value: any): value is RunIndex {
        if (!value || !Array.isArray(value.runs) || typeof value.bestTime !== "number" || typeof value.bestRunId !== "string") {
            return false;
        }

        for (let i = 0; i < value.runs.length; i++) {
            const run = value.runs[i];
            if (!run
                || typeof run.id !== "string"
                || typeof run.timestamp !== "number"
                || typeof run.duration !== "number"
                || typeof run.poseCount !== "number"
                || typeof run.distance !== "number") {
                return false;
            }
        }

        return true;
    }

    private static isValidGhostPose(value: any): value is GhostPose {
        // lh/rh are no longer required. Old persisted poses may still carry
        // them (validated when present for shape correctness); new poses omit
        // them entirely. Missing fields are accepted — undefined satisfies the
        // optional schema.
        return !!value
            && typeof value.t === "number"
            && GhostStorage.isValidVec3(value.p)
            && GhostStorage.isValidQuat(value.r)
            && (value.lh === undefined || GhostStorage.isValidHandJointData(value.lh))
            && (value.rh === undefined || GhostStorage.isValidHandJointData(value.rh));
    }

    private static isValidHandJointData(value: any): value is HandJointData | null {
        if (value === null) {
            return true;
        }

        if (!value || typeof value.tracked !== "boolean" || !Array.isArray(value.joints)) {
            return false;
        }

        for (let i = 0; i < value.joints.length; i++) {
            if (!GhostStorage.isValidVec3(value.joints[i])) {
                return false;
            }
        }

        return true;
    }

    private static isValidVec3(value: any): boolean {
        return !!value
            && typeof value.x === "number"
            && typeof value.y === "number"
            && typeof value.z === "number";
    }

    private static isValidQuat(value: any): boolean {
        return !!value
            && typeof value.x === "number"
            && typeof value.y === "number"
            && typeof value.z === "number"
            && typeof value.w === "number";
    }
}
