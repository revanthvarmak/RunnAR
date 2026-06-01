interface BurstScaleMultiplier {
    x: number;
    y: number;
    z: number;
}

interface BurstChildConfig {
    namePrefix: string;
    durationSec: number;
    outwardOffsetScale: number;
    startScaleMultiplier: BurstScaleMultiplier;
    endScaleMultiplier: BurstScaleMultiplier;
}

interface BurstChildSnapshot {
    object: SceneObject;
    localPosition: vec3;
    localScale: vec3;
    mainPass: any | null;
    baseColor: vec4 | null;
    config: BurstChildConfig;
}

export class GhostBreakBurst {
    // Name-prefix configs keep the prefab contract readable while letting older shard-only prefabs continue unchanged.
    private static readonly childConfigs: BurstChildConfig[] = [
        {
            namePrefix: "FlashBloom",
            durationSec: 0.4,
            outwardOffsetScale: 1,
            startScaleMultiplier: { x: 0, y: 0, z: 0 },
            endScaleMultiplier: { x: 8, y: 8, z: 8 },
        },
        {
            namePrefix: "SpeedLine",
            durationSec: 0.7,
            outwardOffsetScale: 4,
            startScaleMultiplier: { x: 1, y: 1, z: 1 },
            endScaleMultiplier: { x: 1, y: 4, z: 1 },
        },
        {
            namePrefix: "Shard",
            durationSec: 0.9,
            outwardOffsetScale: 5,
            startScaleMultiplier: { x: 1, y: 1, z: 1 },
            endScaleMultiplier: { x: 6, y: 6, z: 6 },
        },
    ];

    private burstRoot: SceneObject | null = null;
    private snapshots: BurstChildSnapshot[] = [];
    private startTime: number = 0;
    private durationSec: number = 0;
    private active: boolean = false;

    trigger(burstRoot: SceneObject | null): void {
        this.stop();
        this.burstRoot = burstRoot;
        if (!this.burstRoot) { return; }

        this.snapshots = [];
        for (let i = 0; i < this.burstRoot.getChildrenCount(); i++) {
            const child = this.burstRoot.getChild(i);
            const config = this.findConfig(child.name || "");
            if (!config) { continue; }

            const transform = child.getTransform();
            const mainPass = this.findMainPass(child);
            const color = this.cloneColor(mainPass && mainPass.baseColor ? mainPass.baseColor : null);
            this.snapshots.push({
                object: child,
                localPosition: this.cloneVec3(transform.getLocalPosition()),
                localScale: this.cloneVec3(transform.getLocalScale()),
                mainPass: mainPass,
                baseColor: color,
                config: config,
            });
            transform.setLocalScale(this.multiplyScale(transform.getLocalScale(), config.startScaleMultiplier));
            this.setAlpha(mainPass, color, 1);
            this.durationSec = Math.max(this.durationSec, config.durationSec);
        }

        this.burstRoot.enabled = true;
        this.startTime = getTime();
        this.active = true;
    }

    update(): void {
        if (!this.active || !this.burstRoot) { return; }

        const elapsed = getTime() - this.startTime;
        for (let i = 0; i < this.snapshots.length; i++) {
            const snapshot = this.snapshots[i];
            const config = snapshot.config;
            const t = Math.max(0, Math.min(1, elapsed / config.durationSec));
            const transform = snapshot.object.getTransform();
            const targetPos = snapshot.localPosition.uniformScale(config.outwardOffsetScale);
            // Each child owns its timeline so bloom can finish early while shards keep carrying the burst.
            transform.setLocalPosition(vec3.lerp(snapshot.localPosition, targetPos, t));
            transform.setLocalScale(vec3.lerp(
                this.multiplyScale(snapshot.localScale, config.startScaleMultiplier),
                this.multiplyScale(snapshot.localScale, config.endScaleMultiplier),
                t
            ));
            this.setAlpha(snapshot.mainPass, snapshot.baseColor, 1 - t);
        }

        if (elapsed >= this.durationSec) {
            this.restoreSnapshots();
            this.burstRoot.enabled = false;
            this.active = false;
        }
    }

    stop(): void {
        this.restoreSnapshots();
        if (this.burstRoot) { this.burstRoot.enabled = false; }
        this.burstRoot = null;
        this.snapshots = [];
        this.active = false;
        this.startTime = 0;
        this.durationSec = 0;
    }

    private restoreSnapshots(): void {
        for (let i = 0; i < this.snapshots.length; i++) {
            const snapshot = this.snapshots[i];
            const transform = snapshot.object.getTransform();
            transform.setLocalPosition(snapshot.localPosition);
            transform.setLocalScale(snapshot.localScale);
            if (snapshot.mainPass && snapshot.baseColor) {
                snapshot.mainPass.baseColor = snapshot.baseColor;
            }
        }
    }

    private findConfig(name: string): BurstChildConfig | null {
        for (let i = 0; i < GhostBreakBurst.childConfigs.length; i++) {
            const config = GhostBreakBurst.childConfigs[i];
            if (name.indexOf(config.namePrefix) === 0) { return config; }
        }
        return null;
    }

    private multiplyScale(value: vec3, multiplier: BurstScaleMultiplier): vec3 {
        return new vec3(value.x * multiplier.x, value.y * multiplier.y, value.z * multiplier.z);
    }

    private findMainPass(obj: SceneObject): any | null {
        const componentNames = [
            "Component.RenderMeshVisual",
            "Component.Image",
            "Component.Text",
            "Component.Text3D",
        ];
        for (let i = 0; i < componentNames.length; i++) {
            try {
                // Cast to any: getComponent expects keyof ComponentNameMap (a union of literals),
                // not a generic string indexed from an array. Lens Studio's runtime accepts the
                // string at runtime, but the type system requires the cast to compile.
                const component = obj.getComponent(componentNames[i] as any) as any;
                if (component && component.mainPass) { return component.mainPass; }
                if (component && component.mainMaterial && component.mainMaterial.mainPass) {
                    return component.mainMaterial.mainPass;
                }
            } catch (_e) {}
        }
        return null;
    }

    private setAlpha(mainPass: any | null, originalColor: vec4 | null, alpha: number): void {
        if (!mainPass) { return; }
        const source = originalColor || (mainPass.baseColor ? mainPass.baseColor : new vec4(1, 1, 1, 1));
        try {
            mainPass.baseColor = new vec4(source.x, source.y, source.z, alpha);
        } catch (_e) {}
    }

    private cloneVec3(value: vec3): vec3 {
        return new vec3(value.x, value.y, value.z);
    }

    private cloneColor(value: vec4 | null): vec4 | null {
        if (!value) { return null; }
        return new vec4(value.x, value.y, value.z, value.w);
    }
}
