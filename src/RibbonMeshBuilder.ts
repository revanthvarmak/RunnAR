interface MeshBuilderLike {
    topology: any;
    indexType: any;
    appendVerticesInterleaved(verts: number[]): void;
    appendIndices(indices: number[]): void;
    isValid(): boolean;
    getMesh(): any;
    updateMesh(): void;
}

function resolveLensGlobal(name: string): any {
    const globalValue = (globalThis as any)[name];
    if (globalValue) { return globalValue; }

    try {
        const lensRequire = (globalThis as any).require;
        if (typeof lensRequire === "function") {
            const required = lensRequire(name);
            if (required) { return required[name] || required.default || required; }
        }
    } catch (e) {}

    throw new Error(name + " is unavailable");
}

function createMeshBuilder(): MeshBuilderLike {
    const MeshBuilderCtor = resolveLensGlobal("MeshBuilder");
    const MeshTopologyValue = resolveLensGlobal("MeshTopology");
    const MeshIndexTypeValue = resolveLensGlobal("MeshIndexType");
    const builder = new MeshBuilderCtor([
        { name: "position", components: 3 },
        { name: "normal", components: 3 },
        { name: "texture0", components: 2 },
    ]) as MeshBuilderLike;
    builder.topology = MeshTopologyValue.Triangles;
    builder.indexType = MeshIndexTypeValue.UInt16;
    return builder;
}

export function buildRibbonMesh(span: number, sag: number, ribbonHeight: number, segments: number = 24): any {
    if (span <= 0) { throw new Error("buildRibbonMesh requires span > 0"); }
    if (ribbonHeight <= 0) { throw new Error("buildRibbonMesh requires ribbonHeight > 0"); }

    const segmentCount = Math.max(1, Math.floor(segments));
    const halfSpan = span * 0.5;
    const halfHeight = ribbonHeight * 0.5;
    const vertices: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segmentCount; i++) {
        const t = i / segmentCount;
        const x = -halfSpan + span * t;
        // A parabola anchors at both poles while giving a single smooth max droop at center.
        const y = -sag * 4 * t * (1 - t);
        vertices.push(
            x,
            y + halfHeight,
            0,
            0,
            0,
            -1,
            t,
            1,
            x,
            y - halfHeight,
            0,
            0,
            0,
            -1,
            t,
            0
        );
    }

    for (let i = 0; i < segmentCount; i++) {
        const topA = i * 2;
        const bottomA = topA + 1;
        const topB = topA + 2;
        const bottomB = topA + 3;
        indices.push(topA, topB, bottomB, bottomB, bottomA, topA);
    }

    const builder = createMeshBuilder();
    builder.appendVerticesInterleaved(vertices);
    builder.appendIndices(indices);
    if (!builder.isValid()) {
        throw new Error("buildRibbonMesh generated invalid mesh data");
    }

    const mesh = builder.getMesh();
    builder.updateMesh();
    return mesh;
}
