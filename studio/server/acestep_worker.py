import argparse
import sys
import torch
import soundfile as sf


def main():
    parser = argparse.ArgumentParser(description="Local ACE-Step 1.5 Music Generator Worker")
    parser.add_argument("--prompt", required=True, help="Music style/instrument prompt")
    parser.add_argument("--lyrics", default="[inst]", help="Optional lyrics or [inst]")
    parser.add_argument("--duration", type=float, default=30.0, help="Duration in seconds")
    parser.add_argument("--steps", type=int, default=8, help="Inference steps (8 for turbo)")
    parser.add_argument("--bpm", type=int, default=96, help="Tempo BPM")
    parser.add_argument("--model", default="ACE-Music/acestep-v15-xl-turbo-diffusers", help="HuggingFace model id")
    parser.add_argument("--out", required=True, help="Output WAV file path")
    args = parser.parse_args()

    try:
        from diffusers import AceStepPipeline
    except ImportError as exc:
        print(f"ERROR: AceStepPipeline not available in installed diffusers: {exc}", file=sys.stderr)
        sys.exit(2)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32

    print(f"[ACE-Step] Loading {args.model} on {device} ({dtype})...", flush=True)
    pipe = AceStepPipeline.from_pretrained(args.model, dtype=dtype)

    if device == "cuda":
        # Use sequential/model CPU offload to stay safely within 12 GB VRAM even on long tracks
        if hasattr(pipe, "enable_model_cpu_offload"):
            pipe.enable_model_cpu_offload()
        else:
            pipe = pipe.to("cuda")

    print(f"[ACE-Step] Generating {args.duration}s audio ({args.steps} steps, {args.bpm} BPM)...", flush=True)
    kwargs = {
        "prompt": args.prompt,
        "lyrics": args.lyrics if args.lyrics is not None else "[inst]",
        "audio_duration": float(args.duration),
        "num_inference_steps": int(args.steps),
    }
    # Pass bpm if supported by the pipeline signature
    import inspect
    sig = inspect.signature(pipe.__call__)
    if "bpm" in sig.parameters:
        kwargs["bpm"] = int(args.bpm)

    output = pipe(**kwargs)
    generated_audio = output.audios[0].detach().cpu().float()
    if generated_audio.ndim == 2:
        # [channels, samples] -> [samples, channels]
        audio_np = generated_audio.T.numpy()
    else:
        audio_np = generated_audio.numpy()

    sample_rate = getattr(pipe, "sample_rate", 48000) or 48000
    sf.write(args.out, audio_np, sample_rate)
    print(f"[ACE-Step] Saved -> {args.out}", flush=True)


if __name__ == "__main__":
    main()
