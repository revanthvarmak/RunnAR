import {buildArchMesh} from "./ArchMeshBuilder"
import {buildRibbonMesh} from "./RibbonMeshBuilder"

@component
export class GhostBannerInit extends BaseScriptComponent {
    @input @allowUndefined archChild?: SceneObject;
    @input @allowUndefined ribbonChild?: SceneObject;
    @input @allowUndefined poleA?: SceneObject;
    @input @allowUndefined poleB?: SceneObject;
    @input archRadiusLocal: number = 0;
    @input archTubeRadiusLocal: number = 0.25;
    @input ribbonSagLocal: number = 0.6;
    @input ribbonHeightLocal: number = 0.3;
    @input poleHeightMultiplier: number = 2.0;

    onAwake(): void {
        try {
            this.scalePoles();
            this.buildArch();
            this.buildRibbon();
        } catch (e) {
            print("GhostBannerInit: mesh init failed: " + e);
        }
    }

    private buildArch(): void {
        if (!this.archChild) { return; }

        const visual = this.findRenderMeshVisual(this.archChild);
        if (!visual) {
            print("GhostBannerInit: archChild has no RenderMeshVisual");
            return;
        }

        const layout = this.getPoleLayout();
        const radius = this.archRadiusLocal > 0
            ? this.archRadiusLocal
            : (layout ? layout.span * 0.5 : 5);

        this.forceLocalScaleOne(this.archChild);
        if (layout) {
            const archPos = this.archChild.getTransform().getLocalPosition();
            this.archChild.getTransform().setLocalPosition(new vec3(layout.midpoint.x, layout.midpoint.y, archPos.z));
        }

        visual.mesh = buildArchMesh(radius, this.archTubeRadiusLocal);
        print("GhostBannerInit: arch mesh built radius=" + radius.toFixed(2));
    }

    private buildRibbon(): void {
        if (!this.ribbonChild || !this.poleA || !this.poleB) { return; }

        const visual = this.findRenderMeshVisual(this.ribbonChild);
        if (!visual) {
            print("GhostBannerInit: ribbonChild has no RenderMeshVisual");
            return;
        }

        const layout = this.getPoleLayout();
        if (!layout) { return; }

        this.forceLocalScaleOne(this.ribbonChild);
        const ribbonPos = this.ribbonChild.getTransform().getLocalPosition();
        this.ribbonChild.getTransform().setLocalPosition(new vec3(layout.midpoint.x, ribbonPos.y, layout.midpoint.z));

        visual.mesh = buildRibbonMesh(layout.span, this.ribbonSagLocal, this.ribbonHeightLocal);
        print("GhostBannerInit: ribbon mesh built span=" + layout.span.toFixed(2));
    }

    private scalePoles(): void {
        this.scalePole(this.poleA);
        this.scalePole(this.poleB);
    }

    private scalePole(pole: SceneObject | undefined): void {
        if (!pole || this.poleHeightMultiplier <= 0) { return; }

        const transform = pole.getTransform();
        const scale = transform.getLocalScale();
        transform.setLocalScale(new vec3(scale.x, scale.y * this.poleHeightMultiplier, scale.z));
    }

    private findRenderMeshVisual(obj: SceneObject): any | null {
        return obj.getComponent("Component.RenderMeshVisual") as any | null;
    }

    private getPoleLayout(): { a: vec3, b: vec3, midpoint: vec3, span: number } | null {
        if (!this.poleA || !this.poleB) { return null; }

        const a = this.getRootLocalPosition(this.poleA);
        const b = this.getRootLocalPosition(this.poleB);
        const span = this.horizontalDistance(a, b);
        if (span <= 0) {
            print("GhostBannerInit: pole span is zero");
            return null;
        }

        return {
            a,
            b,
            midpoint: new vec3((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5),
            span,
        };
    }

    private getRootLocalPosition(obj: SceneObject): vec3 {
        const root = this.getOwningSceneObject();
        const transform = obj.getTransform();
        if (!root) { return transform.getLocalPosition(); }

        const objAny = obj as any;
        if (typeof objAny.getParent === "function" && objAny.getParent() === root) {
            return transform.getLocalPosition();
        }

        const rootInverse = root.getTransform().getWorldTransform().inverse();
        return rootInverse.multiplyPoint(transform.getWorldPosition());
    }

    private getOwningSceneObject(): SceneObject | null {
        const selfAny = this as any;
        if (typeof selfAny.getSceneObject === "function") {
            return selfAny.getSceneObject() as SceneObject;
        }
        return null;
    }

    private forceLocalScaleOne(obj: SceneObject): void {
        obj.getTransform().setLocalScale(new vec3(1, 1, 1));
    }

    private horizontalDistance(a: vec3, b: vec3): number {
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        return Math.sqrt(dx * dx + dz * dz);
    }
}
