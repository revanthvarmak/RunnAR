// One persisted record per finished race. Created in GhostRunner.finishRace,
// listed in the post-scan Race Selection screen, sorted by RECENT or BEST TIME.
//
// Schema versions:
//   v1 (default — fields below up to `name`): result metadata only.
//   v2 (schemaVersion=2 + optional fields below): includes the player's
//       per-frame pose stream during the race, the matched anchor's world pose
//       at race start, and the player's final world transform. Enables
//       ghost-vs-ghost replay and drift-quality analytics.
//
// v1 records load cleanly as v2 with the optional fields undefined; addAttempt
// always writes v2 going forward.
export interface RaceAttempt {
    id: string;
    runId: string;
    timestamp: number;
    raceTime: number;       // seconds; the player's time for the race
    playerWon: boolean;     // chevron color on the row: green ▲ if true, orange ▼ if false
    isPB: boolean;          // yellow ★ next to time when true
    distanceCm: number;     // route distance, carried through from StoredRun.distance
    name: string;           // user-set (future voice plan) or auto-generated
    // ── v2 fields (all optional for back-compat with v1 records) ──
    schemaVersion?: number;             // 2 for v2 writes; absent on v1 records
    racePoses?: any[];                  // GhostPose[] flattened to JSON. Player's per-frame poses during the race
    anchorPoseAtRaceStart?: number[];   // 16-float column-major mat4 — world pose of the matched anchor at countdown end
    playerEndTransform?: number[];      // 16-float column-major mat4 — final camera VIO transform at finishRace
}

// Auto-name format used when the user skips voice naming (this plan: always).
// Example: 1747600000000 (UTC ms) → "May 18 · 5:42 PM" in local time.
// No leading zero on day or hour; minute zero-padded; uppercase AM/PM.
export function autoName(timestampMs: number): string {
    const d = new Date(timestampMs);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[d.getMonth()];
    const day = d.getDate();
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const suffix = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    if (hours === 0) { hours = 12; }
    const mm = minutes < 10 ? "0" + minutes : "" + minutes;
    return month + " " + day + " · " + hours + ":" + mm + " " + suffix;
}

// Relative-age formatter for the right column of each row.
// Buckets (matching the design mockup):
//   < 60s   → "JUST NOW"
//   < 60m   → "5M AGO"
//   < 24h   → "5H AGO"
//   < 7d    → "2D AGO"
//   < 28d   → "1W AGO" / "2W AGO" / "3W AGO"
//   < 365d  → "1MO AGO"
//   else    → "1Y AGO"
// Returns uppercase form because the row label is rendered uppercase.
export function relativeAge(timestampMs: number, nowMs: number): string {
    const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
    if (diffSec < 60) { return "JUST NOW"; }
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) { return diffMin + "M AGO"; }
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) { return diffHr + "H AGO"; }
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) { return diffDay + "D AGO"; }
    if (diffDay < 28) { return Math.floor(diffDay / 7) + "W AGO"; }
    if (diffDay < 365) { return Math.floor(diffDay / 30) + "MO AGO"; }
    return Math.floor(diffDay / 365) + "Y AGO";
}

// Generates a fresh attempt id. Combines Date.now() base36 with a 4-character
// random suffix so two attempts created in the same ms don't collide.
export function newAttemptId(nowMs: number): string {
    const t = nowMs.toString(36);
    const r = Math.random().toString(36).slice(2, 6);
    return "att_" + t + "_" + r;
}
