import {RaceAttempt, newAttemptId} from "./RaceAttempt";

declare const global: {
    persistentStorageSystem?: { store?: any };
};

export class RaceAttemptStore {
    private static readonly KEY_PREFIX: string = "ghost_attempts_";
    // 10 attempts per route, paired with GhostStorage.MAX_RUNS=10 → at worst
    // 100 attempts total on the device. With post-diet pose data ~40 KB per
    // attempt, that's ~4 MB of race history — well under any storage concern.
    // Eviction keeps the PB safe and silently drops the oldest non-PB entry;
    // no toast (per user spec — race history is a background concern, not a
    // celebrated moment).
    private static readonly MAX_ATTEMPTS_PER_RUN: number = 10;

    // Adds a new attempt to the per-run list (newest first). Returns the persisted
    // record so the caller has the assigned id for future renames.
    // `nowMs` is injected for testability; callers should pass `Date.now()`.
    //
    // `extras` (optional) carries the v2 schema data: the player's per-frame pose
    // stream during the race, the matched anchor's world pose at countdown end,
    // and the player's final camera transform at finishRace. All optional so the
    // call site can opt out (legacy v1-style write) on devices where the race
    // recorder isn't running.
    static addAttempt(
        runId: string,
        raceTime: number,
        playerWon: boolean,
        isPB: boolean,
        distanceCm: number,
        name: string,
        nowMs: number,
        extras?: {
            racePoses?: any[];
            anchorPoseAtRaceStart?: number[];
            playerEndTransform?: number[];
        },
    ): RaceAttempt {
        const attempt: RaceAttempt = {
            id: newAttemptId(nowMs),
            runId,
            timestamp: nowMs,
            raceTime,
            playerWon,
            isPB,
            distanceCm,
            name,
            schemaVersion: 2,
        };
        if (extras) {
            if (extras.racePoses && extras.racePoses.length > 0) { attempt.racePoses = extras.racePoses; }
            if (extras.anchorPoseAtRaceStart && extras.anchorPoseAtRaceStart.length === 16) {
                attempt.anchorPoseAtRaceStart = extras.anchorPoseAtRaceStart;
            }
            if (extras.playerEndTransform && extras.playerEndTransform.length === 16) {
                attempt.playerEndTransform = extras.playerEndTransform;
            }
        }
        const list = RaceAttemptStore.getAttemptsForRun(runId);
        // Newest-first sort is recovered on every load, so insertion order here
        // doesn't matter — but pushing to front keeps the eviction predictable.
        list.unshift(attempt);
        RaceAttemptStore.evictIfNeeded(list);
        RaceAttemptStore.save(runId, list);
        return attempt;
    }

    // Returns the per-run attempt list, newest-first. Empty list when nothing
    // saved or when the persistent store is unavailable (LS preview without
    // persistent storage permission, for example).
    static getAttemptsForRun(runId: string): RaceAttempt[] {
        const store = RaceAttemptStore.getStore();
        if (!store) { return []; }
        let raw: string = "";
        try { raw = store.getString(RaceAttemptStore.key(runId)) || ""; } catch (e) { return []; }
        if (!raw) { return []; }
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) { return []; }
            // Filter out corrupt entries instead of throwing the whole list away —
            // one bad record shouldn't break the whole selection screen.
            const safe = parsed.filter(RaceAttemptStore.isValidAttempt);
            safe.sort((a: RaceAttempt, b: RaceAttempt) => b.timestamp - a.timestamp);
            return safe;
        } catch (e) {
            print("RaceAttemptStore: corrupt attempt list for " + runId + ": " + e);
            return [];
        }
    }

    static getAttempt(runId: string, attemptId: string): RaceAttempt | null {
        const list = RaceAttemptStore.getAttemptsForRun(runId);
        for (const a of list) { if (a.id === attemptId) { return a; } }
        return null;
    }

    static renameAttempt(runId: string, attemptId: string, name: string): boolean {
        const list = RaceAttemptStore.getAttemptsForRun(runId);
        let found = false;
        for (const a of list) {
            if (a.id === attemptId) { a.name = name; found = true; break; }
        }
        if (!found) { return false; }
        RaceAttemptStore.save(runId, list);
        return true;
    }

    static deleteAttempt(runId: string, attemptId: string): void {
        const list = RaceAttemptStore.getAttemptsForRun(runId);
        const filtered = list.filter((a) => a.id !== attemptId);
        RaceAttemptStore.save(runId, filtered);
    }

    static clearAttemptsForRun(runId: string): void {
        const store = RaceAttemptStore.getStore();
        if (!store) { return; }
        try {
            if (typeof store.remove === "function") { store.remove(RaceAttemptStore.key(runId)); return; }
            store.putString(RaceAttemptStore.key(runId), "");
        } catch (e) { print("RaceAttemptStore: failed to clear " + runId + ": " + e); }
    }

    private static key(runId: string): string {
        return RaceAttemptStore.KEY_PREFIX + runId;
    }

    private static save(runId: string, list: RaceAttempt[]): void {
        const store = RaceAttemptStore.getStore();
        if (!store) { return; }
        try { store.putString(RaceAttemptStore.key(runId), JSON.stringify(list)); }
        catch (e) { print("RaceAttemptStore: failed to save " + runId + ": " + e); }
    }

    // Drops the oldest non-PB attempts until the list fits MAX_ATTEMPTS_PER_RUN.
    // PB entries are preserved so the user never loses their best time to capacity.
    // Mutates `list` in place; list is newest-first so we evict from the tail.
    private static evictIfNeeded(list: RaceAttempt[]): void {
        while (list.length > RaceAttemptStore.MAX_ATTEMPTS_PER_RUN) {
            let evictIdx = -1;
            for (let i = list.length - 1; i >= 0; i--) {
                if (!list[i].isPB) { evictIdx = i; break; }
            }
            if (evictIdx < 0) { break; } // every remaining attempt is a PB; bail
            list.splice(evictIdx, 1);
        }
    }

    private static getStore(): any | null {
        try {
            if (!global || !global.persistentStorageSystem || !global.persistentStorageSystem.store) { return null; }
            return global.persistentStorageSystem.store;
        } catch (e) { return null; }
    }

    private static isValidAttempt(value: any): value is RaceAttempt {
        return !!value
            && typeof value.id === "string"
            && typeof value.runId === "string"
            && typeof value.timestamp === "number"
            && typeof value.raceTime === "number"
            && typeof value.playerWon === "boolean"
            && typeof value.isPB === "boolean"
            && typeof value.distanceCm === "number"
            && typeof value.name === "string";
    }
}
