@component
export class GhostScanGuide extends BaseScriptComponent {
    @input cameraObject!: SceneObject;
    @input @allowUndefined indFront?: SceneObject;
    @input @allowUndefined indRight?: SceneObject;
    @input @allowUndefined indBack?: SceneObject;
    @input @allowUndefined indLeft?: SceneObject;

    private indicators: SceneObject[] = [];
    private textComponents: Text3D[] = [];
    private active: boolean = false;

    onAwake(): void {
        const inds = [this.indFront, this.indRight, this.indBack, this.indLeft];
        for (let i = 0; i < 4; i++) {
            const obj = inds[i];
            if (!obj) { continue; }
            this.indicators.push(obj);
            try {
                const t3d = obj.getComponent("Component.Text3D") as Text3D;
                this.textComponents.push(t3d);
            } catch (e) {
                this.textComponents.push(null as any);
            }
            obj.enabled = false;
        }
        print("GhostScanGuide: " + this.indicators.length + " indicators ready");
        this.createEvent("UpdateEvent").bind(this.onUpdate.bind(this));
    }

    public beginScan(): void {
        this.active = true;
        for (let i = 0; i < this.indicators.length; i++) {
            this.indicators[i].enabled = true;
            if (this.textComponents[i]) {
                this.textComponents[i].text = "Walk\naround";
                this.textComponents[i].size = 40;
                this.setColor(this.textComponents[i], 0.3, 0.9, 1.0, 0.8);
            }
        }
    }

    public updateScanProgress(movementProgress: number, angleProgress: number, quality: string): void {
        for (let i = 0; i < this.textComponents.length; i++) {
            const t3d = this.textComponents[i];
            if (!t3d) { continue; }

            if (movementProgress >= 1.0 && angleProgress >= 1.0) {
                t3d.text = "✓\n" + quality;
                t3d.size = 48;
                this.setColor(t3d, 0.2, 1.0, 0.4, 0.9);
            } else if (movementProgress < 0.5) {
                t3d.text = "Walk\naround";
                t3d.size = 44;
                this.setColor(t3d, 0.3, 0.9, 1.0, 0.9);
            } else if (angleProgress < 0.5) {
                t3d.text = "Look\naround";
                t3d.size = 44;
                this.setColor(t3d, 1.0, 0.8, 0.2, 0.9);
            } else {
                t3d.text = "Good!\nKeep going";
                t3d.size = 40;
                this.setColor(t3d, 0.2, 1.0, 0.6, 0.8);
            }
        }
    }

    public endScan(): void {
        this.active = false;
        for (const ind of this.indicators) { ind.enabled = false; }
    }

    private onUpdate(): void {
        if (!this.active) { return; }

        const camPos = this.cameraObject.getTransform().getWorldPosition();
        const camFwd = this.cameraObject.getTransform().forward;
        const baseAngle = Math.atan2(camFwd.x, camFwd.z);
        const dist = 250;
        const offsets = [0, 90, 180, -90];

        for (let i = 0; i < this.indicators.length; i++) {
            const rad = baseAngle + offsets[i] * (Math.PI / 180);
            const x = camPos.x + Math.sin(rad) * dist;
            const z = camPos.z + Math.cos(rad) * dist;

            this.indicators[i].getTransform().setWorldPosition(new vec3(x, camPos.y, z));
            const toCamera = camPos.sub(new vec3(x, camPos.y, z)).normalize();
            this.indicators[i].getTransform().setWorldRotation(quat.lookAt(toCamera, vec3.up()));
        }
    }

    private setColor(t3d: Text3D, r: number, g: number, b: number, a: number): void {
        try {
            const mat = t3d.mainMaterial;
            if (mat && mat.mainPass) {
                mat.mainPass.baseColor = new vec4(r, g, b, a);
            }
        } catch (e) {}
    }
}
