// ═══ FLASHBACK PURE MATH FUNCTIONS ═══
// Extracted for testability — these functions have ZERO Lens Studio dependencies.
// They can be tested in Node.js, CI/CD pipelines, or any JavaScript runtime.

/** Horizontal-only distance between two 3D points (ignores Y axis).
 * Running apps measure ground distance, not 3D distance including elevation. */
export function horizontalDistance(x1: number, z1: number, x2: number, z2: number): number {
    const dx = x2 - x1;
    const dz = z2 - z1;
    return Math.sqrt(dx * dx + dz * dz);
}

/** Calculate running pace in min/km from speed in cm/s.
 * Returns null if speed below threshold (0.5 m/s = 50 cm/s). */
export function calculatePace(speedCmPerSec: number, threshold: number = 50): string | null {
    if (speedCmPerSec <= threshold) return null;
    const paceMinPerKm = 100000 / (speedCmPerSec * 60);
    const mins = Math.floor(paceMinPerKm);
    const secs = Math.floor((paceMinPerKm - mins) * 60);
    return mins + ':' + (secs < 10 ? '0' : '') + secs;
}

/** Format seconds into MM:SS string */
export function formatTime(totalSeconds: number): string {
    const mins = Math.floor(totalSeconds / 60);
    const secs = Math.floor(totalSeconds % 60);
    return (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs;
}

/** Determine gap label and sign from distance in cm.
 * Positive = user ahead, negative = ghost ahead. */
export function gapLabel(gapCm: number): { sign: string; label: string; meters: number } {
    const isAhead = gapCm >= 0;
    return {
        sign: isAhead ? '+' : '-',
        label: isAhead ? 'AHEAD OF GHOST' : 'BEHIND GHOST',
        meters: Math.abs(gapCm) / 100
    };
}

/** EMA (Exponential Moving Average) smoothing.
 * alpha closer to 1 = more responsive, closer to 0 = more smooth. */
export function emaSmooth(prev: number, current: number, alpha: number): number {
    return prev * (1 - alpha) + current * alpha;
}

/** Footprint fade alpha based on age.
 * Returns 1.0 for young footprints, fades to 0 after lifetime. */
export function footprintFadeAlpha(age: number, fadeStart: number = 5.0, fadeDuration: number = 3.0): number {
    if (age <= fadeStart) return 1.0;
    const fadeProgress = (age - fadeStart) / fadeDuration;
    return Math.max(0, Math.min(1, 1 - fadeProgress));
}

/** Footprint scale-in during spawn animation.
 * Pops from 0.1 to targetScale over duration seconds. */
export function footprintScaleIn(age: number, targetScale: number = 15, duration: number = 0.2): number {
    if (age >= duration) return targetScale;
    const t = age / duration;
    // easeOutBack for pop effect
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const ease = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    return 0.1 + (targetScale - 0.1) * ease;
}

/** Determine face expression from gap in cm.
 * Positive gapCm = ghost is behind user (Sad).
 * Negative gapCm = ghost is ahead of user (Laughing). */
export function faceExpressionForGap(gapCm: number, threshold: number = 100): string {
    if (gapCm < -threshold) return 'Laughing';
    if (gapCm > threshold) return 'Sad';
    return 'Idle';
}

/** Determine result face expression.
 * isUserAhead = true means user won (ghost lost → Crying).
 * isUserAhead = false means ghost won (ghost happy → Happy). */
export function resultFaceExpression(isUserAhead: boolean): string {
    return isUserAhead ? 'Crying' : 'Happy';
}

/** Clamp value between 0 and 1 */
export function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

/** Linear interpolation */
export function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

export interface PlainVec3 { x: number; y: number; z: number; }
export interface PlainQuat { x: number; y: number; z: number; w: number; }
export interface PlainPose {
    t: number;
    p: PlainVec3;
    r: PlainQuat;
    lh?: { tracked: boolean; joints: PlainVec3[] } | null;
    rh?: { tracked: boolean; joints: PlainVec3[] } | null;
}

export interface PlainRunIndexEntry {
    id: string;
    timestamp: number;
    duration: number;
    poseCount: number;
    distance: number;
    locationId?: string;
    anchorId?: string;
    startPos?: PlainVec3;
}

export interface PlainRunIndex {
    runs: PlainRunIndexEntry[];
    bestTime: number;
    bestRunId: string;
}

export type RunnARState = "Menu" | "ScanForRecord" | "ScanForRace" | "Idle" | "Recording" | "Countdown" | "Playing";

export function sanitizeNumber(value: unknown): number {
    return typeof value === "number" && isFinite(value) ? value : 0;
}

export function clonePlainVec3(v: PlainVec3): PlainVec3 {
    return { x: sanitizeNumber(v.x), y: sanitizeNumber(v.y), z: sanitizeNumber(v.z) };
}

export function clonePlainQuat(q: PlainQuat): PlainQuat {
    return { x: sanitizeNumber(q.x), y: sanitizeNumber(q.y), z: sanitizeNumber(q.z), w: sanitizeNumber(q.w) };
}

export function isValidPlainVec3(value: any): value is PlainVec3 {
    return !!value && typeof value.x === "number" && typeof value.y === "number" && typeof value.z === "number";
}

export function isValidPlainQuat(value: any): value is PlainQuat {
    return !!value && typeof value.x === "number" && typeof value.y === "number" && typeof value.z === "number" && typeof value.w === "number";
}

export function horizontalDistanceVec(a: PlainVec3, b: PlainVec3): number {
    return horizontalDistance(a.x, a.z, b.x, b.z);
}

export function distance3(a: PlainVec3, b: PlainVec3): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function addVec3(a: PlainVec3, b: PlainVec3): PlainVec3 {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: PlainVec3, b: PlainVec3): PlainVec3 {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(v: PlainVec3, s: number): PlainVec3 {
    return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function dotVec3(a: PlainVec3, b: PlainVec3): number {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function normalizeVec3(v: PlainVec3, fallback: PlainVec3 = { x: 0, y: 0, z: 0 }): PlainVec3 {
    const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    return len > 0.000001 ? scaleVec3(v, 1 / len) : clonePlainVec3(fallback);
}

export function lerpVec3(a: PlainVec3, b: PlainVec3, t: number): PlainVec3 {
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

export function shouldSamplePose(
    sampleAccumulator: number,
    timeSinceLast: number,
    rotationDeltaDeg: number,
    sampleInterval: number = 0.1,
    minSampleInterval: number = 0.033,
    rotationThresholdDeg: number = 15
): boolean {
    return sampleAccumulator >= sampleInterval || (timeSinceLast >= minSampleInterval && rotationDeltaDeg > rotationThresholdDeg);
}

export function updateRecorderMetrics(
    prevPos: PlainVec3,
    curPos: PlainVec3,
    dt: number,
    previousSmoothSpeed: number,
    previousPaceSpeed: number
): { moved: number; instantSpeed: number; smoothSpeed: number; paceSpeed: number } {
    const moved = horizontalDistanceVec(prevPos, curPos);
    const instantSpeed = dt > 0 ? moved / dt : 0;
    const smoothSpeed = previousSmoothSpeed * 0.8 + instantSpeed * 0.2;
    const paceAlpha = Math.min(1.0, Math.max(0, dt) / 1.0);
    const paceSpeed = previousPaceSpeed * (1.0 - paceAlpha) + instantSpeed * paceAlpha;
    return { moved, instantSpeed, smoothSpeed, paceSpeed };
}

export function accumulateRouteDistance(poses: PlainPose[]): number {
    let total = 0;
    for (let i = 1; i < poses.length; i++) {
        total += horizontalDistanceVec(poses[i - 1].p, poses[i].p);
    }
    return total;
}

export function isRecordingLongEnough(poseCount: number, totalRouteDistance: number, minPoseCount: number = 5, minDistance: number = 50): boolean {
    return poseCount >= minPoseCount && totalRouteDistance >= minDistance;
}

export function rebuildRouteDistances(poses: PlainPose[]): { cumulative: number[]; total: number } {
    if (poses.length === 0) { return { cumulative: [], total: 0 }; }
    const cumulative = [0];
    let total = 0;
    for (let i = 1; i < poses.length; i++) {
        total += horizontalDistanceVec(poses[i - 1].p, poses[i].p);
        cumulative.push(total);
    }
    return { cumulative, total };
}

export function getPlaybackSegmentIndex(poses: PlainPose[], elapsed: number, currentIndex: number = 0): number {
    let index = Math.max(0, currentIndex);
    while (index < poses.length - 2 && poses[index + 1].t < elapsed) {
        index++;
    }
    return index;
}

export function interpolatePoseAt(poses: PlainPose[], elapsed: number): { position: PlainVec3; segmentIndex: number; alpha: number; finished: boolean } | null {
    if (poses.length < 2) { return null; }
    if (elapsed >= poses[poses.length - 1].t) {
        return { position: clonePlainVec3(poses[poses.length - 1].p), segmentIndex: poses.length - 2, alpha: 1, finished: true };
    }
    const segmentIndex = getPlaybackSegmentIndex(poses, elapsed, 0);
    const from = poses[segmentIndex];
    const to = poses[segmentIndex + 1];
    const duration = to.t - from.t;
    const alpha = clamp01(duration > 0 ? (elapsed - from.t) / duration : 0);
    return { position: lerpVec3(from.p, to.p, alpha), segmentIndex, alpha, finished: false };
}

export function projectPointOntoRoute(point: PlainVec3, poses: PlainPose[]): {
    segmentIndex: number;
    alpha: number;
    closestPoint: PlainVec3;
    distanceAlongRoute: number;
    timestamp: number;
} {
    if (poses.length === 0) {
        return { segmentIndex: 0, alpha: 0, closestPoint: clonePlainVec3(point), distanceAlongRoute: 0, timestamp: 0 };
    }
    if (poses.length === 1) {
        return { segmentIndex: 0, alpha: 0, closestPoint: clonePlainVec3(poses[0].p), distanceAlongRoute: 0, timestamp: poses[0].t };
    }

    const cache = rebuildRouteDistances(poses);
    let best = {
        segmentIndex: 0,
        alpha: 0,
        closestPoint: clonePlainVec3(poses[0].p),
        distanceAlongRoute: 0,
        timestamp: poses[0].t,
    };
    let bestDistanceSq = Number.MAX_VALUE;

    for (let i = 0; i < poses.length - 1; i++) {
        const start = poses[i].p;
        const end = poses[i + 1].p;
        const segment = subVec3(end, start);
        const segmentLengthSq = dotVec3(segment, segment);
        let alpha = 0;
        if (segmentLengthSq > 0) {
            alpha = clamp01(dotVec3(subVec3(point, start), segment) / segmentLengthSq);
        }
        const closestPoint = addVec3(start, scaleVec3(segment, alpha));
        const delta = subVec3(point, closestPoint);
        const distanceSq = dotVec3(delta, delta);
        if (distanceSq < bestDistanceSq) {
            bestDistanceSq = distanceSq;
            const segmentLength = Math.sqrt(segmentLengthSq);
            best = {
                segmentIndex: i,
                alpha,
                closestPoint,
                distanceAlongRoute: cache.cumulative[i] + segmentLength * alpha,
                timestamp: poses[i].t + (poses[i + 1].t - poses[i].t) * alpha,
            };
        }
    }

    return best;
}

export function updatePlaybackSpeed(prevGhostPos: PlainVec3, newGhostPos: PlainVec3, dt: number, previousSmoothSpeed: number): { moveDir: PlainVec3; instantSpeed: number; smoothSpeed: number } {
    const move = subVec3(newGhostPos, prevGhostPos);
    const horizontal = { x: move.x, y: 0, z: move.z };
    const instantSpeed = dt > 0 ? Math.sqrt(horizontal.x * horizontal.x + horizontal.z * horizontal.z) / dt : 0;
    return { moveDir: horizontal, instantSpeed, smoothSpeed: previousSmoothSpeed * 0.85 + instantSpeed * 0.15 };
}

export function detectFootStep(prevY: number, prevVelY: number, currentY: number): { detected: boolean; velY: number } {
    const velY = currentY - prevY;
    return { detected: velY <= 0 && prevVelY > 0 && prevY !== 0, velY };
}

export function sanitizePoseArray(poses: any[]): PlainPose[] {
    if (!Array.isArray(poses)) { return []; }
    const clean: PlainPose[] = [];
    for (const pose of poses) {
        if (!pose || typeof pose.t !== "number" || !isValidPlainVec3(pose.p) || !isValidPlainQuat(pose.r)) { continue; }
        const cleanPose: PlainPose = {
            t: sanitizeNumber(pose.t),
            p: clonePlainVec3(pose.p),
            r: clonePlainQuat(pose.r),
            lh: sanitizeHandData(pose.lh),
            rh: sanitizeHandData(pose.rh),
        };
        clean.push(cleanPose);
    }
    clean.sort((a, b) => a.t - b.t);
    return clean;
}

export function sanitizeHandData(value: any): { tracked: boolean; joints: PlainVec3[] } | null {
    if (value === null || value === undefined) { return null; }
    if (typeof value.tracked !== "boolean" || !Array.isArray(value.joints)) { return null; }
    return {
        tracked: value.tracked,
        joints: value.joints.filter((joint: any) => isValidPlainVec3(joint)).map((joint: PlainVec3) => clonePlainVec3(joint)),
    };
}

export function updateBestRun(index: PlainRunIndex): PlainRunIndex {
    const copy: PlainRunIndex = { runs: index.runs.slice(), bestTime: 0, bestRunId: "" };
    for (const run of copy.runs) {
        if (copy.bestTime === 0 || run.duration < copy.bestTime) {
            copy.bestTime = run.duration;
            copy.bestRunId = run.id;
        }
    }
    return copy;
}

export function addRunToIndex(index: PlainRunIndex, entry: PlainRunIndexEntry, maxRuns: number = 10): PlainRunIndex {
    let runs = index.runs.filter((run) => run.id !== entry.id);
    runs.push({ ...entry, startPos: entry.startPos ? clonePlainVec3(entry.startPos) : undefined });
    runs.sort((a, b) => b.timestamp - a.timestamp);
    let updated = updateBestRun({ runs, bestTime: 0, bestRunId: "" });
    while (updated.runs.length > maxRuns) {
        const victimIndex = findPrunableRunIndex(updated);
        if (victimIndex < 0) { break; }
        updated.runs.splice(victimIndex, 1);
        updated = updateBestRun(updated);
    }
    return updated;
}

export function findPrunableRunIndex(index: PlainRunIndex): number {
    for (let i = index.runs.length - 1; i >= 0; i--) {
        if (index.runs[i].id !== index.bestRunId) { return i; }
    }
    return -1;
}

export function findRunByAnchorIdInIndex(index: PlainRunIndex, anchorId: string): string | null {
    for (const entry of index.runs) {
        if (entry.anchorId === anchorId) { return entry.id; }
    }
    return null;
}

export function findNearbyRunInIndex(index: PlainRunIndex, point: PlainVec3, threshold: number, now: number, maxAgeMs?: number): string | null {
    let bestId: string | null = null;
    let bestDist = threshold;
    for (const entry of index.runs) {
        if (!entry.startPos) { continue; }
        if (maxAgeMs !== undefined && now - entry.timestamp > maxAgeMs) { continue; }
        const dist = distance3(entry.startPos, point);
        if (dist < bestDist) {
            bestDist = dist;
            bestId = entry.id;
        }
    }
    return bestId;
}

export function estimateUtf8Bytes(value: string): number {
    let bytes = 0;
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code <= 0x7f) { bytes += 1; }
        else if (code <= 0x7ff) { bytes += 2; }
        else { bytes += 3; }
    }
    return bytes;
}

export function shouldSpawnDistanceFootprint(currentPos: PlainVec3, lastFootprintPos: PlainVec3, spacing: number = 75): boolean {
    return distance3(currentPos, lastFootprintPos) >= spacing;
}

export function distanceFootprintPosition(pos: PlainVec3, moveDir: PlainVec3, isLeft: boolean, groundYOffset: number = -155): PlainVec3 {
    const flatMove = normalizeVec3({ x: moveDir.x, y: 0, z: moveDir.z }, { x: 0, y: 0, z: 1 });
    const behind = scaleVec3(flatMove, -30);
    const right = normalizeVec3({ x: flatMove.z, y: 0, z: -flatMove.x }, { x: 1, y: 0, z: 0 });
    const offset = scaleVec3(right, isLeft ? -10 : 10);
    return { x: pos.x + behind.x + offset.x, y: pos.y + groundYOffset, z: pos.z + behind.z + offset.z };
}

export function enforceMaxFootprintCap<T>(items: T[], maxFootprints: number = 200): T[] {
    return items.length <= maxFootprints ? items.slice() : items.slice(items.length - maxFootprints);
}

export function isFootprintExpired(age: number, lifetime: number = 8): boolean {
    return age > lifetime;
}

export function scanAngleBucket(forward: PlainVec3, bucketCount: number = 12): number | null {
    const flat = { x: forward.x, y: 0, z: forward.z };
    const norm = normalizeVec3(flat);
    if (distance3(norm, { x: 0, y: 0, z: 0 }) <= 0.001) { return null; }
    let angle = Math.atan2(norm.x, norm.z) * (180 / Math.PI);
    if (angle < 0) { angle += 360; }
    return Math.floor(angle / (360 / bucketCount)) % bucketCount;
}

export function updateAngleCoverage(coverage: number[], bucket: number | null, dt: number): number[] {
    const next = coverage.slice();
    if (bucket !== null && bucket >= 0 && bucket < next.length) {
        next[bucket] = Math.min(1.0, next[bucket] + dt);
    }
    return next;
}

export function scanMovementProgress(distanceMoved: number, minDistance: number = 200): number {
    return Math.min(1.0, Math.max(0, distanceMoved) / minDistance);
}

export function scanAngleCoverageProgress(coverage: number[], bucketCount: number = 12, coveredSeconds: number = 0.3, requiredFraction: number = 0.6): number {
    let covered = 0;
    for (const value of coverage) {
        if (value > coveredSeconds) { covered++; }
    }
    return Math.min(1.0, covered / (bucketCount * requiredFraction));
}

export function scanOverallProgress(moveProgress: number, angleProgress: number): number {
    return Math.min(1.0, moveProgress * 0.5 + angleProgress * 0.5);
}

export function scanQuality(progress: number): string {
    if (progress >= 0.9) { return "Excellent"; }
    if (progress >= 0.6) { return "Good"; }
    if (progress >= 0.3) { return "Fair"; }
    return "Low";
}

export function scanTimedOut(elapsed: number, timeout: number = 15): boolean {
    return elapsed >= timeout;
}

export function avatarRunSpeedScale(smoothSpeed: number, baseRunSpeed: number = 150): number {
    if (smoothSpeed < 5) { return 0; }
    if (smoothSpeed < 80) { return Math.max(0.3, smoothSpeed / baseRunSpeed); }
    return Math.min(2.0, smoothSpeed / baseRunSpeed);
}

export function bitmojiScaleForHeight(userHeight: number, defaultHeight: number = 175): number {
    return userHeight / defaultHeight;
}

export function fallbackGroundOffsetY(userHeight: number): number {
    return -userHeight;
}

export function measuredGroundOffsetY(bitmojiBaseMaxY: number, measuredScale: number): number {
    return -(bitmojiBaseMaxY * measuredScale);
}

export function leanFromMotion(speed: number, prevSpeed: number, moveDir: PlainVec3, prevMoveDir: PlainVec3, dt: number): { forwardLean: number; lateralLean: number; nextMoveDir: PlainVec3 } {
    const accel = dt > 0 ? (speed - prevSpeed) / dt : 0;
    const forwardLean = Math.max(-10, Math.min(10, accel * 0.015));
    let lateralLean = 0;
    let nextMoveDir = clonePlainVec3(prevMoveDir);
    const flat = { x: moveDir.x, y: 0, z: moveDir.z };
    if (distance3(flat, { x: 0, y: 0, z: 0 }) > 0.5) {
        const nd = normalizeVec3(flat);
        const crossY = prevMoveDir.z * nd.x - prevMoveDir.x * nd.z;
        const turnRate = dt > 0 ? crossY / dt : 0;
        lateralLean = Math.max(-8, Math.min(8, turnRate * 2.0));
        nextMoveDir = nd;
    }
    return { forwardLean, lateralLean, nextMoveDir };
}

export function lookBackNextState(enabled: boolean, active: boolean, timer: number, dt: number, onDuration: number = 2, offDuration: number = 3): { active: boolean; timer: number } {
    if (!enabled) { return { active: false, timer }; }
    let nextTimer = timer - dt;
    let nextActive = active;
    if (nextTimer <= 0) {
        nextActive = !nextActive;
        nextTimer = nextActive ? onDuration : offDuration;
    }
    return { active: nextActive, timer: nextTimer };
}

export function lookBackBlendNext(currentBlend: number, enabled: boolean, active: boolean, rate: number = 0.08): number {
    const target = enabled && active ? 1.0 : 0.0;
    return currentBlend + (target - currentBlend) * rate;
}

export function colorHasVisibleAlpha(color: { w: number }): boolean {
    return color.w > 0;
}

export function isBrightEnoughForText(color: { x: number; y: number; z: number }, minChannel: number = 0.3): boolean {
    return color.x >= minChannel || color.y >= minChannel || color.z >= minChannel;
}

export function scanRingSectorIndex(forward: PlainVec3, sectorCount: number = 36): number {
    const currentAngle = Math.atan2(forward.x, -forward.z);
    const degrees = ((currentAngle * 180 / Math.PI) + 360) % 360;
    return Math.floor(degrees / (360 / sectorCount)) % sectorCount;
}

export function scanRingCoverage(sectors: boolean[]): number {
    if (sectors.length === 0) { return 0; }
    return sectors.filter((sector) => sector).length / sectors.length;
}

export function scanRingShouldComplete(coverage: number, elapsed: number, minSeconds: number = 3, maxSeconds: number = 15): boolean {
    return (coverage >= 1.0 && elapsed >= minSeconds) || elapsed >= maxSeconds;
}

export function mixColor(from: { x: number; y: number; z: number; w: number }, to: { x: number; y: number; z: number; w: number }, t: number): { x: number; y: number; z: number; w: number } {
    const c = clamp01(t);
    return { x: lerp(from.x, to.x, c), y: lerp(from.y, to.y, c), z: lerp(from.z, to.z, c), w: lerp(from.w, to.w, c) };
}

export function formatSecondsTenths(seconds: number): string {
    return (Math.floor(seconds * 10) / 10).toFixed(1);
}

export function selectClosestMatchingAnchor(
    anchors: { id: string; position: PlainVec3 }[],
    cameraPos: PlainVec3,
    hasRunForAnchor: (anchorId: string) => boolean,
    threshold: number = 500
): { id: string; distance: number } | null {
    let closest: { id: string; distance: number } | null = null;
    let bestDistance = threshold;
    for (const anchor of anchors) {
        const dist = distance3(anchor.position, cameraPos);
        if (dist < bestDistance && hasRunForAnchor(anchor.id)) {
            bestDistance = dist;
            closest = { id: anchor.id, distance: dist };
        }
    }
    return closest;
}

export function markerGroundPosition(pos: PlainVec3, groundYOffset: number = -155): PlainVec3 {
    return { x: pos.x, y: pos.y + groundYOffset, z: pos.z };
}

export function markerDirection(from: PlainVec3, to: PlainVec3): PlainVec3 {
    return normalizeVec3({ x: to.x - from.x, y: 0, z: to.z - from.z });
}

export const VALID_STATE_TRANSITIONS: {[key in RunnARState]: RunnARState[]} = {
    Menu: ["ScanForRecord", "ScanForRace", "Menu"],
    ScanForRecord: ["Recording", "Menu"],
    ScanForRace: ["Countdown", "Menu"],
    Idle: ["Menu", "ScanForRace", "Idle"],
    Recording: ["Menu"],
    Countdown: ["Playing", "Menu"],
    Playing: ["Idle", "Menu"],
};

export function isValidStateTransition(from: RunnARState, to: RunnARState): boolean {
    return VALID_STATE_TRANSITIONS[from].indexOf(to) >= 0;
}

export function stepAudioVolume(speed: number): number {
    return Math.min(3.0, Math.max(0.6, (speed / 200) * 3.0));
}

export function shouldPlayStep(now: number, lastStepTime: number, cooldown: number = 0.15): boolean {
    return now - lastStepTime >= cooldown;
}

export function shouldPlayCountdownVoice(alreadyPlayed: boolean): boolean {
    return !alreadyPlayed;
}

export function scanGuideText(movementProgress: number, angleProgress: number, quality: string): { text: string; size: number } {
    if (movementProgress >= 1.0 && angleProgress >= 1.0) { return { text: "OK\n" + quality, size: 48 }; }
    if (movementProgress < 0.5) { return { text: "Walk\naround", size: 44 }; }
    if (angleProgress < 0.5) { return { text: "Look\naround", size: 44 }; }
    return { text: "Good!\nKeep going", size: 40 };
}

export function scanGuideIndicatorPosition(cameraPos: PlainVec3, cameraForward: PlainVec3, offsetDegrees: number, distance: number = 250): PlainVec3 {
    const baseAngle = Math.atan2(cameraForward.x, cameraForward.z);
    const rad = baseAngle + offsetDegrees * (Math.PI / 180);
    return { x: cameraPos.x + Math.sin(rad) * distance, y: cameraPos.y, z: cameraPos.z + Math.cos(rad) * distance };
}

export function recordingHudTime(elapsed: number): string {
    const mins = Math.floor(elapsed / 60);
    const secs = Math.floor(elapsed % 60);
    return (mins < 10 ? "0" : "") + mins + ":" + (secs < 10 ? "0" : "") + secs;
}

export function raceHudGap(gapMeters: number): { sign: string; status: string; value: string } {
    return {
        sign: gapMeters >= 0 ? "+" : "-",
        status: gapMeters >= 0 ? "AHEAD" : "BEHIND",
        value: Math.abs(gapMeters).toFixed(1) + "m",
    };
}

export function countdownNumberAtElapsed(elapsed: number, duration: number = 3): number {
    return Math.max(1, Math.ceil(duration - elapsed));
}

export function easeOutElastic(t: number): number {
    if (t <= 0) { return 0; }
    if (t >= 1) { return 1; }
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
}

export function moduleTestabilityInventory(): { module: string; node: string[]; engine: string[] }[] {
    return [
        { module: "FlashMath", node: ["all exported math/format helpers"], engine: [] },
        { module: "GhostTypes", node: ["plain pose/vector/quat data shape"], engine: ["vec3/quat conversion constructors"] },
        { module: "GhostRecorder", node: ["sample timing", "distance accumulation", "speed EMA", "minimum recording threshold"], engine: ["camera transform reads", "hand tracking reads", "getTime integration"] },
        { module: "GhostPlayback", node: ["interpolation", "route cache", "projection", "speed smoothing", "step detection"], engine: ["SceneObject transforms", "mat4 anchor transforms"] },
        { module: "GhostStorage", node: ["pose sanitization", "index sorting", "best run", "anchor lookup", "nearby lookup", "byte estimation"], engine: ["persistentStorageSystem store IO"] },
        { module: "GhostFootprints", node: ["fade alpha", "scale-in", "spawn spacing", "fallback footprint position", "max cap"], engine: ["prefab instantiate", "material alpha updates", "object destruction"] },
        { module: "GhostHud", node: ["all text formatting"], engine: [] },
        { module: "GhostScanFlow", node: ["movement distance", "angle buckets", "coverage progress", "quality", "timeout"], engine: ["camera transform reads", "getTime integration"] },
        { module: "GhostAvatar", node: ["face thresholds", "result mapping", "speed-to-animation scale", "height scale", "lean", "look-back timers"], engine: ["AnimationPlayer", "Bitmoji loader", "bone traversal", "face animator component"] },
        { module: "UIColors", node: ["palette visibility invariants"], engine: ["vec4 constructor only"] },
        { module: "ScanRingUI", node: ["sector index", "coverage", "completion threshold", "color mixing", "time formatting"], engine: ["text object creation", "event binding", "glow styling"] },
        { module: "GhostAnchorManager", node: ["closest matching anchor selection"], engine: ["Spatial Anchors package session lifecycle"] },
        { module: "GhostMarkers", node: ["ground offset", "start/finish direction"], engine: ["prefab instantiate", "SceneObject cleanup", "route mat4 transforms"] },
        { module: "GhostRunner", node: ["state transition validity", "countdown math", "race gap decisions"], engine: ["SIK input", "subsystem orchestration", "scene state"] },
        { module: "GhostStepAudio", node: ["cooldown", "speed volume curve"], engine: ["AudioComponent placement/playback"] },
        { module: "GhostAudioCues", node: ["countdown one-shot decision"], engine: ["AudioComponent clip assignment/playback"] },
        { module: "GhostScanGuide", node: ["indicator text state", "indicator world positions"], engine: ["Text3D material color", "SceneObject rotation"] },
        { module: "UIHelpers", node: ["clamp", "lerp", "elastic ease"], engine: ["Text/plate component styling"] },
        { module: "UIManager", node: ["HUD time/gap/countdown formatting", "confetti alpha math"], engine: ["SIK buttons", "scene UI creation", "event updates"] },
    ];
}
