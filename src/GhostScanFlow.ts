export class GhostScanFlow {
    private scanStartTime: number = 0;
    private readonly scanTimeout: number = 15.0;
    private totalDistanceMoved: number = 0;
    private lastPos: vec3 = vec3.zero();
    private hasLastPos: boolean = false;
    private readonly minDistance: number = 200;
    private angleCoverage: number[] = [];
    private readonly angleBuckets: number = 12;

    beginScan(cameraPos: vec3): void {
        this.scanStartTime = getTime();
        this.totalDistanceMoved = 0;
        this.lastPos = cameraPos;
        this.hasLastPos = true;
        this.angleCoverage = [];
        for (let i = 0; i < this.angleBuckets; i++) { this.angleCoverage.push(0); }
    }

    update(cameraPos: vec3, cameraForward: vec3, dt: number): void {
        if (this.hasLastPos) {
            const moved = cameraPos.sub(this.lastPos);
            const dist = new vec3(moved.x, 0, moved.z).length;
            this.totalDistanceMoved += dist;
        }
        this.lastPos = cameraPos;
        this.hasLastPos = true;

        const flat = new vec3(cameraForward.x, 0, cameraForward.z);
        if (flat.length > 0.001) {
            const norm = flat.normalize();
            let angle = Math.atan2(norm.x, norm.z) * (180 / Math.PI);
            if (angle < 0) { angle += 360; }
            const bucket = Math.floor(angle / (360 / this.angleBuckets)) % this.angleBuckets;
            this.angleCoverage[bucket] = Math.min(1.0, this.angleCoverage[bucket] + dt);
        }
    }

    isTimedOut(): boolean {
        return this.getElapsed() >= this.scanTimeout;
    }

    getElapsed(): number {
        return getTime() - this.scanStartTime;
    }

    getTimeout(): number {
        return this.scanTimeout;
    }

    getDistanceMoved(): number {
        return this.totalDistanceMoved;
    }

    getMovementProgress(): number {
        return Math.min(1.0, this.totalDistanceMoved / this.minDistance);
    }

    getAngleCoverageProgress(): number {
        let covered = 0;
        for (let i = 0; i < this.angleBuckets; i++) {
            if (this.angleCoverage[i] > 0.3) { covered++; }
        }
        return Math.min(1.0, covered / (this.angleBuckets * 0.6));
    }

    getOverallProgress(): number {
        const move = this.getMovementProgress();
        const angle = this.getAngleCoverageProgress();
        return Math.min(1.0, move * 0.5 + angle * 0.5);
    }

    getScanQuality(): string {
        const p = this.getOverallProgress();
        if (p >= 0.9) { return "Excellent"; }
        if (p >= 0.6) { return "Good"; }
        if (p >= 0.3) { return "Fair"; }
        return "Low";
    }
}
