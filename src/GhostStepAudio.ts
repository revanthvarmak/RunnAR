@component
export class GhostStepAudio extends BaseScriptComponent {
    @input @allowUndefined stepAudioClip?: AudioTrackAsset;

    private audioComponent: AudioComponent | null = null;
    private lastStepTime: number = 0;
    private readonly stepCooldown: number = 0.15;
    private isStepAudioEnabled: boolean = true;

    onAwake() {
        this.audioComponent = this.getSceneObject().getComponent("Component.AudioComponent") as AudioComponent;
        if (this.audioComponent) {
            if (this.stepAudioClip) {
                this.audioComponent.audioTrack = this.stepAudioClip;
            }
            print("GhostStepAudio: ready");
        } else {
            print("GhostStepAudio: no AudioComponent found");
        }
    }

    public onStep(footWorldPos: vec3, speed: number): void {
        if (!this.isStepAudioEnabled || !this.audioComponent) { return; }

        const now = getTime();
        if (now - this.lastStepTime < this.stepCooldown) { return; }
        this.lastStepTime = now;

        this.getSceneObject().getTransform().setWorldPosition(footWorldPos);

        // Volume scales with ghost speed: faster = louder footsteps.
        // 3x multiplier for outdoor audibility on Spectacles' small speakers.
        // Clamped to 3.0 max (Lens Studio allows volume > 1.0 for amplification).
        const volume = Math.min(3.0, Math.max(0.6, (speed / 200) * 3.0));
        this.audioComponent.volume = volume;

        try {
            this.audioComponent.play(1);
        } catch (e) {
            print("GhostStepAudio: play failed: " + e);
        }
    }

    public setEnabled(enabled: boolean): void {
        this.isStepAudioEnabled = enabled;
    }

    public reset(): void {
        this.lastStepTime = 0;
        if (this.audioComponent && this.audioComponent.isPlaying()) {
            try {
                this.audioComponent.stop(false);
            } catch (e) {}
        }
    }
}
