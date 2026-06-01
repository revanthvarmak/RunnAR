@component
export class GhostAudioCues extends BaseScriptComponent {
    // Audio clips wired in Lens Studio Inspector (drag .mp3 assets into these slots)
    @input @allowUndefined countdownVoiceClip?: AudioTrackAsset;
    @input @allowUndefined scanSoundClip?: AudioTrackAsset;
    @input @allowUndefined menuSelectClip?: AudioTrackAsset;
    @input @allowUndefined recordStartClip?: AudioTrackAsset;
    @input @allowUndefined recordStopClip?: AudioTrackAsset;
    @input @allowUndefined confettiClip?: AudioTrackAsset;
    @input @allowUndefined tapeSnapClip?: AudioTrackAsset;
    @input @allowUndefined tapeCheerClip?: AudioTrackAsset;
    // Race-result voice callouts. youWinClip fires the instant the user breaks the
    // finish ribbon ahead of the ghost; youLostClip fires when the ghost breaks the
    // ribbon first. Kept on separate clip slots from confettiClip so the announcer
    // line and the celebration SFX can layer without the second call stopping the first.
    @input @allowUndefined youWinClip?: AudioTrackAsset;
    @input @allowUndefined youLostClip?: AudioTrackAsset;

    private audioComponent: AudioComponent | null = null;
    // Separate voice channel so the announcer line doesn't get stopped when SFX plays
    // through the main audioComponent (and vice versa). Created lazily when first voice
    // line plays — if the scene only has one AudioComponent we fall back to it.
    private voiceComponent: AudioComponent | null = null;
    // Third channel for layered SFX. At ribbon-break we fire tape-snap, tape-cheer,
    // and the announcer voice simultaneously. Snap goes to audioComponent (short,
    // OK to overwrite when confetti SFX fires 0.6s later), cheer goes here (long,
    // must layer with everything), and voice goes to voiceComponent. Three channels
    // = no clip stomps another for the full 1.5-3s finish moment.
    private sfxComponent: AudioComponent | null = null;
    private countdownVoicePlayed: boolean = false;

    onAwake() {
        this.audioComponent = this.getSceneObject().getComponent("Component.AudioComponent") as AudioComponent;
        if (this.audioComponent) {
            try {
                const audioApi = (globalThis as any).Audio;
                if (audioApi && audioApi.PlaybackMode) {
                    (this.audioComponent as any).playbackMode = audioApi.PlaybackMode.LowLatency;
                }
            } catch (e) {}
            print("GhostAudioCues: ready");
        } else {
            print("GhostAudioCues: no AudioComponent found");
        }
    }

    private playClip(clip: AudioTrackAsset | undefined, volume: number, label: string): void {
        if (!this.audioComponent || !clip) { return; }

        this.audioComponent.audioTrack = clip;
        this.audioComponent.volume = volume;
        try {
            this.audioComponent.play(1);
        } catch (e) {
            print("GhostAudioCues: " + label + " failed: " + e);
        }
    }

    public playCountdownVoice(): void {
        if (this.countdownVoicePlayed) { return; }
        this.countdownVoicePlayed = true;
        this.playClip(this.countdownVoiceClip, 0.9, "countdown voice");
    }

    public playScanSound(): void {
        this.playClip(this.scanSoundClip, 0.8, "scan sound");
    }

    public playMenuSelect(): void {
        this.playClip(this.menuSelectClip, 0.7, "menu select");
    }

    public playRecordStart(): void {
        this.playClip(this.recordStartClip, 0.9, "record start");
    }

    public playRecordStop(): void {
        this.playClip(this.recordStopClip, 0.9, "record stop");
    }

    public playConfetti(): void {
        this.playClip(this.confettiClip, 0.9, "confetti");
    }

    public playTapeSnap(): void {
        this.playClip(this.tapeSnapClip, 1.0, "tape snap");
    }

    public playTapeCheer(): void {
        // Cheer goes through the dedicated SFX channel so it layers OVER tape-snap
        // (which is on audioComponent and fires the same frame). Without this, the
        // synchronous audioTrack reassignment killed the snap clip at ~0ms.
        this.playSfxClip(this.tapeCheerClip, 0.9, "tape cheer");
    }

    // Plays through a dedicated SFX channel so layered effects (e.g. tape-snap + cheer
    // at the moment of ribbon-break) don't stomp each other on the main audioComponent.
    private playSfxClip(clip: AudioTrackAsset | undefined, volume: number, label: string): void {
        if (!clip) { return; }
        const comp = this.getSfxComponent();
        if (!comp) { return; }
        comp.audioTrack = clip;
        comp.volume = volume;
        try { comp.play(1); } catch (e) { print("GhostAudioCues: " + label + " failed: " + e); }
    }

    private getSfxComponent(): AudioComponent | null {
        if (this.sfxComponent) { return this.sfxComponent; }
        try {
            this.sfxComponent = this.getSceneObject().createComponent("Component.AudioComponent") as AudioComponent;
            try {
                const audioApi = (globalThis as any).Audio;
                if (audioApi && audioApi.PlaybackMode) {
                    (this.sfxComponent as any).playbackMode = audioApi.PlaybackMode.LowLatency;
                }
            } catch (e) {}
            return this.sfxComponent;
        } catch (e) {
            // Fallback: reuse primary audio component if a third can't be created.
            this.sfxComponent = this.audioComponent;
            return this.sfxComponent;
        }
    }

    // Plays through a dedicated voice channel so the announcer line layers over the
    // concurrent confetti SFX instead of cutting it off.
    private playVoiceClip(clip: AudioTrackAsset | undefined, label: string): void {
        if (!clip) { return; }
        const comp = this.getVoiceComponent();
        if (!comp) { return; }
        comp.audioTrack = clip;
        comp.volume = 1.0;
        try { comp.play(1); } catch (e) { print("GhostAudioCues: " + label + " failed: " + e); }
    }

    private getVoiceComponent(): AudioComponent | null {
        if (this.voiceComponent) { return this.voiceComponent; }
        try {
            // Add a second AudioComponent so the announcer overlaps with SFX. Lens
            // Studio supports multiple AudioComponents on the same SceneObject.
            this.voiceComponent = this.getSceneObject().createComponent("Component.AudioComponent") as AudioComponent;
            try {
                const audioApi = (globalThis as any).Audio;
                if (audioApi && audioApi.PlaybackMode) {
                    (this.voiceComponent as any).playbackMode = audioApi.PlaybackMode.LowLatency;
                }
            } catch (e) {}
            return this.voiceComponent;
        } catch (e) {
            // Fall back to the primary audio component if a second one cannot be created.
            this.voiceComponent = this.audioComponent;
            return this.voiceComponent;
        }
    }

    public playYouWin(): void {
        this.playVoiceClip(this.youWinClip, "you win");
    }

    public playYouLost(): void {
        this.playVoiceClip(this.youLostClip, "you lost");
    }

    // stopVoice gates whether to interrupt an ongoing announcer line ("YOU WIN / LOST").
    // finishRace calls reset() right after the results screen renders — only ~0.6s after
    // the ribbon-break callback fired the line — so cutting voice there would chop the
    // announcer mid-word. Pass false from finishRace, true from user-canceled paths
    // (stopPlayback / goToMenuOrIdle) where the line is no longer relevant.
    public reset(stopVoice: boolean = true): void {
        this.countdownVoicePlayed = false;
        if (this.audioComponent && this.audioComponent.isPlaying()) {
            try { this.audioComponent.stop(false); } catch (e) {}
        }
        // stopVoice gates the announcer line AND the layered SFX (tape-cheer). Both
        // should keep playing during the results screen but should be killed when the
        // user navigates away (otherwise the 3s cheer/voice tail leaks into the menu).
        if (stopVoice) {
            if (this.voiceComponent && this.voiceComponent !== this.audioComponent && this.voiceComponent.isPlaying()) {
                try { this.voiceComponent.stop(false); } catch (e) {}
            }
            if (this.sfxComponent && this.sfxComponent !== this.audioComponent && this.sfxComponent.isPlaying()) {
                try { this.sfxComponent.stop(false); } catch (e) {}
            }
        }
    }
}
