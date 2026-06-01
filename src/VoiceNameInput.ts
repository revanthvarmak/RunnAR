// Voice-dictation wrapper around LensStudio:AsrModule. Exposes a simple state
// machine for the Name This Race screen: idle → listening → transcribing →
// confirm. cancel() / stop() return to idle (cancel discards, stop commits
// if any text was captured).
//
// ASR module is injected via the constructor so tests can swap a mock without
// touching `require("LensStudio:AsrModule")`. Production callers should pass
// `() => require("LensStudio:AsrModule")`.

export type VoiceState = "idle" | "listening" | "transcribing" | "confirm";

export interface VoiceCallbacks {
    onState: (state: VoiceState) => void;
    onPartial: (text: string) => void;
    onFinal: (text: string) => void;
    onError: (code: number) => void;
}

declare const AsrModule: any;

// Cap on the dictated name length. The Race Selection screen truncates row
// names at 18 chars for display; allowing 26 gives the user a comfortable
// buffer for slightly-too-long dictations without bloating storage.
const MAX_NAME_CHARS: number = 26;
// Auto-stop after this many ms of silence — matches the ASR module's
// silenceUntilTerminationMs default per the Snap docs.
const SILENCE_TIMEOUT_MS: number = 1200;

export class VoiceNameInput {
    private state: VoiceState = "idle";
    private finalText: string = "";
    private asrModule: any = null;
    private asrLoader: () => any;
    private callbacks: VoiceCallbacks;
    // Set to true the moment the ASR session reaches a terminal outcome
    // (final transcript OR error). Guards against the ASR module firing
    // both onTranscriptionUpdateEvent(isFinal=true) AND onTranscriptionErrorEvent
    // for the same session — observed on Spectacles when the silence timeout
    // and a transport error race. Reset on the next startListening/reset call.
    private settled: boolean = false;

    constructor(asrLoader: () => any, callbacks: VoiceCallbacks) {
        this.asrLoader = asrLoader;
        this.callbacks = callbacks;
    }

    getState(): VoiceState { return this.state; }
    getFinalText(): string { return this.finalText; }

    startListening(): void {
        if (this.state !== "idle") { return; }
        this.finalText = "";
        this.settled = false;
        try {
            if (!this.asrModule) { this.asrModule = this.asrLoader(); }
            const options = AsrModule.AsrTranscriptionOptions.create();
            options.silenceUntilTerminationMs = SILENCE_TIMEOUT_MS;
            options.mode = AsrModule.AsrMode.HighAccuracy;
            options.onTranscriptionUpdateEvent.add((args: { text: string; isFinal: boolean }) => {
                this.handleTranscription(args.text, args.isFinal);
            });
            options.onTranscriptionErrorEvent.add((code: number) => {
                this.handleError(code);
            });
            this.setState("listening");
            this.asrModule.startTranscribing(options);
        } catch (e) {
            print("VoiceNameInput: failed to start ASR: " + e);
            this.setState("idle");
        }
    }

    // User taps Stop. Commit whatever's been captured so far.
    // If nothing was captured (silent stop), return to idle silently.
    stop(): void {
        if (this.state === "idle" || this.state === "confirm") { return; }
        this.safeStopAsr();
        if (this.finalText.length > 0) {
            this.setState("confirm");
        } else {
            this.setState("idle");
        }
    }

    // User taps Cancel. Discard everything and return to idle.
    cancel(): void {
        if (this.state === "idle") { return; }
        this.finalText = "";
        this.settled = true;
        this.safeStopAsr();
        this.setState("idle");
    }

    // Called from Retry on the Confirm card — discard and start over.
    reset(): void {
        this.finalText = "";
        this.settled = false;
        this.safeStopAsr();
        this.setState("idle");
    }

    private handleTranscription(text: string, isFinal: boolean): void {
        // Reject any callback that arrives after the session was settled
        // (e.g. by an earlier error event in the same listen window).
        if (this.settled) { return; }
        const clean = VoiceNameInput.sanitize(text);
        print("VoiceNameInput: " + (isFinal ? "final" : "partial") + " text='" + clean + "' (len=" + clean.length + ")");
        if (isFinal) {
            // Empty final transcript means the user was silent or only spoke
            // unintelligible noise. Stay in transcribing so the user can hit
            // Stop/Cancel rather than landing on a blank Confirm card.
            if (clean.length === 0) {
                if (this.state === "listening") { this.setState("transcribing"); }
                return;
            }
            this.settled = true;
            this.finalText = clean;
            this.callbacks.onFinal(clean);
            this.setState("confirm");
        } else {
            // Only overwrite finalText with NON-EMPTY partials. An empty
            // post-sanitize partial otherwise clobbered the previously-captured
            // text, causing the transcribing screen to flash to its "…"
            // fallback even though earlier partials had real content (device
            // bug 2026-05-24: user said "kitchen", saw "...", saved as "kitchen").
            if (clean.length > 0) { this.finalText = clean; }
            if (this.state === "listening") { this.setState("transcribing"); }
            this.callbacks.onPartial(clean);
        }
    }

    private handleError(code: number): void {
        if (this.settled) { return; }
        this.settled = true;
        this.callbacks.onError(code);
        this.safeStopAsr();
        this.setState("idle");
    }

    private setState(s: VoiceState): void {
        if (s === this.state) { return; }
        this.state = s;
        this.callbacks.onState(s);
    }

    private safeStopAsr(): void {
        try {
            if (this.asrModule && typeof this.asrModule.stopTranscribing === "function") {
                this.asrModule.stopTranscribing();
            }
        } catch (e) { print("VoiceNameInput: stopTranscribing error: " + e); }
    }

    private static sanitize(text: string): string {
        // 1. Strip outer whitespace.
        // 2. Collapse interior whitespace runs.
        // 3. Strip trailing sentence punctuation. ASR commonly returns
        //    sentence-final ".", "!", "?" (and sometimes "," / ":") which
        //    looked weird on saved names ("kitchen." vs the intended "kitchen").
        //    Only trailing — interior punctuation (e.g. "morning, fast") and
        //    apostrophes (e.g. "Mo's run") are preserved.
        const trimmed = (text || "")
            .replace(/^\s+|\s+$/g, "")
            .replace(/\s+/g, " ")
            .replace(/[.!?,;:]+$/g, "");
        return trimmed.length > MAX_NAME_CHARS ? trimmed.substring(0, MAX_NAME_CHARS) : trimmed;
    }
}
