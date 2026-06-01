export interface Vec3Obj { x: number; y: number; z: number; }
export interface QuatObj { x: number; y: number; z: number; w: number; }

export interface HandJointData {
    joints: Vec3Obj[];
    tracked: boolean;
}

export interface GhostPose {
    t: number;
    p: Vec3Obj;
    r: QuatObj;
    // lh/rh are LEGACY fields — they were captured per-pose from hand tracking
    // but never consumed (no avatar rig reads them; setHandSpheresVisible(true) is
    // never invoked anywhere in the app). Recorder stopped writing them as of the
    // pose-storage diet (saves ~75% per pose). Kept optional on the type so old
    // persisted runs (recorded with the fields populated) still satisfy the
    // interface when loaded by GhostStorage.
    lh?: HandJointData | null;
    rh?: HandJointData | null;
}

export interface RouteProjection {
    segmentIndex: number;
    alpha: number;
    closestPoint: vec3;
    distanceAlongRoute: number;
    timestamp: number;
}

export type GhostRunnerState = "Menu" | "ScanForRecord" | "ScanForRace" | "Selection" | "NameRace" | "Idle" | "Recording" | "Paused" | "Countdown" | "Playing";

export function toV3(v: Vec3Obj): vec3 { return new vec3(v.x, v.y, v.z); }
export function toQ(q: QuatObj): quat { return new quat(q.w, q.x, q.y, q.z); }
export function v3Obj(v: vec3): Vec3Obj { return { x: v.x, y: v.y, z: v.z }; }
