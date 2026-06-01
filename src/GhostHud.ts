import {RouteProjection} from "./GhostTypes"

export class GhostHud {
    static buildPlaybackText(
        userProj: RouteProjection,
        ghostProj: RouteProjection,
        smoothSpeed: number,
        elapsed: number,
        totalTime: number,
        totalDistance: number
    ): string {
        const routeDeltaCm = userProj.distanceAlongRoute - ghostProj.distanceAlongRoute;
        const timeDeltaSec = userProj.timestamp - ghostProj.timestamp;
        const isAhead = routeDeltaCm >= 0;
        const statusArrow = isAhead ? "▲" : "▼";
        const statusLabel = isAhead ? "AHEAD" : "BEHIND";
        const distanceMeters = Math.abs(routeDeltaCm) / 100.0;
        const timePrefix = timeDeltaSec >= 0 ? "+" : "-";

        let paceStr = "--:--";
        // Threshold: 50 cm/s = 0.5 m/s - below this pace is meaningless (>33 min/km).
        // Real running apps (Strava, Garmin) use similar dead zones.
        // Formula: 100000cm = 1km, so pace_min_per_km = 100000 / (speed_cm_s * 60)
        if (smoothSpeed > 50) {
            const paceMinPerKm = 100000 / (smoothSpeed * 60);
            const paceMin = Math.floor(paceMinPerKm);
            const paceSec = Math.floor((paceMinPerKm - paceMin) * 60);
            paceStr = paceMin + ":" + (paceSec < 10 ? "0" : "") + paceSec;
        }

        const routeDistM = (totalDistance / 100).toFixed(1);
        return statusArrow + " " + statusLabel + " " + distanceMeters.toFixed(1) + "m | "
            + timePrefix + Math.abs(timeDeltaSec).toFixed(1) + "s\n"
            + elapsed.toFixed(1) + "s / " + totalTime.toFixed(1) + "s | " + routeDistM + "m\n"
            + "Pace: " + paceStr + " min/km";
    }

    static buildMenuText(hasSavedRuns: boolean, bestTime: number, bestDist: number): string {
        if (!hasSavedRuns) {
            return "FLASHBACK\nNo runs yet";
        }

        let prLine = "";
        if (bestTime > 0) {
            prLine = "\nPR: " + bestTime.toFixed(1) + "s";
            if (bestDist > 0) { prLine += " | " + (bestDist / 100).toFixed(1) + "m"; }
        }

        return "FLASHBACK" + prLine;
    }

    static buildIdleText(poseCount: number): string {
        return poseCount > 0
            ? "Idle | " + poseCount + " poses\nPinch to record"
            : "Ghost Runner\nPinch to start";
    }

    static buildRecordingText(elapsed: number, distanceM: number, speed: number): string {
        let tip = "";
        if (speed < 5) {
            tip = "\nStart walking!";
        } else if (speed < 30) {
            tip = "\nGood pace — keep going";
        } else {
            tip = "\nGreat speed!";
        }
        return "● REC " + elapsed.toFixed(1) + "s | " + distanceM.toFixed(1) + "m" + tip;
    }

    static buildRaceResultText(isAhead: boolean, distanceMeters: number, ghostTime: number, routeDistM: string): string {
        if (isAhead) {
            return "YOU WIN!\nAHEAD by " + distanceMeters.toFixed(1) + "m\nGhost: " + ghostTime.toFixed(1) + "s | " + routeDistM + "m";
        }
        return "YOU LOST\nBEHIND by " + distanceMeters.toFixed(1) + "m\nGhost: " + ghostTime.toFixed(1) + "s | " + routeDistM + "m";
    }

    private static buildProgressBar(progress: number, width: number): string {
        const filled = Math.round(progress * width);
        let bar = "";
        for (let i = 0; i < width; i++) {
            bar += i < filled ? "█" : "░";
        }
        return bar;
    }

    static buildScanGuidanceText(
        purpose: string,
        moveProgress: number,
        angleProgress: number,
        quality: string,
        elapsed: number,
        timeout: number
    ): string {
        const remaining = Math.max(0, Math.ceil(timeout - elapsed));
        const title = purpose === "record" ? "SCANNING AREA" : "LOOKING FOR GHOST";
        const overall = Math.min(1.0, moveProgress * 0.5 + angleProgress * 0.5);
        const overallPct = Math.round(overall * 100);

        let instruction = "";
        if (moveProgress < 0.5) {
            instruction = "Walk in a figure-8 pattern";
        } else if (angleProgress < 0.5) {
            instruction = "Look around as you walk";
        } else if (overall < 0.9) {
            instruction = "Keep going — almost done!";
        } else {
            instruction = "Great coverage!";
        }

        const moveBar = GhostHud.buildProgressBar(moveProgress, 10);
        const lookBar = GhostHud.buildProgressBar(angleProgress, 10);

        return title + " | " + remaining + "s\n"
            + instruction + "\n"
            + "Walk  " + moveBar + "\n"
            + "Look  " + lookBar + "\n"
            + "Quality: " + quality + " (" + overallPct + "%)";
    }
}
