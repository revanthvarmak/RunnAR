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

export function buildArchMesh(radius: number, tubeRadius: number, archSegments: number = 32, tubeSides: number = 12): any {
    if (radius <= 0) { throw new Error("buildArchMesh requires radius > 0"); }
    if (tubeRadius <= 0) { throw new Error("buildArchMesh requires tubeRadius > 0"); }

    const segmentCount = Math.max(1, Math.floor(archSegments));
    const sideCount = Math.max(3, Math.floor(tubeSides));
    const vertices: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segmentCount; i++) {
        const u = i / segmentCount;
        // Uniform theta steps preserve exact left/right symmetry and keep UV distance predictable across the arch.
        const theta = Math.PI * u;
        const cosTheta = Math.cos(theta);
        const sinTheta = Math.sin(theta);
        const centerX = -radius * cosTheta;
        const centerY = radius * sinTheta;
        const arcNormalX = -cosTheta;
        const arcNormalY = sinTheta;

        for (let side = 0; side < sideCount; side++) {
            const v = side / sideCount;
            const phi = Math.PI * 2 * v;
            const cosPhi = Math.cos(phi);
            const sinPhi = Math.sin(phi);
            const normalX = arcNormalX * cosPhi;
            const normalY = arcNormalY * cosPhi;
            const normalZ = sinPhi;

            vertices.push(
                centerX + normalX * tubeRadius,
                centerY + normalY * tubeRadius,
                normalZ * tubeRadius,
                normalX,
                normalY,
                normalZ,
                u,
                v
            );
        }
    }

    for (let i = 0; i < segmentCount; i++) {
        const ring = i * sideCount;
        const nextRing = (i + 1) * sideCount;
        for (let side = 0; side < sideCount; side++) {
            const nextSide = (side + 1) % sideCount;
            const a = ring + side;
            const b = nextRing + side;
            const c = nextRing + nextSide;
            const d = ring + nextSide;
            indices.push(a, d, c, c, b, a);
        }
    }

    const builder = createMeshBuilder();
    builder.appendVerticesInterleaved(vertices);
    builder.appendIndices(indices);
    if (!builder.isValid()) {
        throw new Error("buildArchMesh generated invalid mesh data");
    }

    const mesh = builder.getMesh();
    builder.updateMesh();
    return mesh;
}
