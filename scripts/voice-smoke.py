"""One real transcription with a synthetic microphone, no API keys in the test."""

import argparse
import os
import shutil
import tempfile
import wave
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def microphone(path):
    fixture = Path(__file__).resolve().parents[1] / "tests/fixtures/make-it-blue.wav"
    with wave.open(str(fixture)) as source, wave.open(str(path), "wb") as output:
        output.setparams(source.getparams())
        silence = bytes(2 * source.getframerate())
        # Leave room for the initial greeting and keep the mic live after the command.
        output.writeframes(silence * 8)
        output.writeframes(source.readframes(source.getnframes()))
        output.writeframes(silence * 60)


def mark(step):
    # Only fixed step names and HTTP status codes. No transcripts or cookies.
    if os.environ.get("GITHUB_ACTIONS"):
        print("::notice title=Voice check::" + step, flush=True)


def check(url):
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
        audio = Path(folder) / "mic.wav"
        microphone(audio)
        mark("Launching Chrome")
        browser = p.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=[
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                f"--use-file-for-fake-audio-capture={audio}",
            ],
        )
        page = browser.new_page(viewport={"width": 390, "height": 844})
        calls = []

        def response(result):
            path = urlparse(result.url).path
            if path.startswith(("/api/", "/voice/")):
                if path in ("/api/demo", "/api/transcribe", "/api/speech", "/api/chat",
                            "/voice/hello.mp3", "/voice/blue.mp3"):
                    mark(f"{path} returned HTTP {result.status}")
                print(path, result.status, flush=True)
                if path == "/api/transcribe" and result.status >= 400:
                    messages = {
                        "Voice service credentials were rejected.": "Provider credentials rejected",
                        "The voice service denied access.": "Provider access denied",
                        "The transcription model is unavailable.": "Model unavailable",
                        "The voice service rejected the recording.": "Provider rejected audio",
                        "OpenAI is temporarily unavailable. Please try again.": "Provider unavailable",
                        "Could not transcribe this recording.": "Unclassified transcription error",
                    }
                    mark(messages.get(result.json().get("error"), "Transcription failed"))
                calls.append((path, result.status))

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        page.on("response", response)
        mark("Opening Clitronic")
        result = page.goto(url, wait_until="domcontentloaded", timeout=18000)
        mark(f"Homepage returned HTTP {result.status}")
        expect(button("Tap to talk")).to_be_visible(timeout=10000)
        page.wait_for_load_state("load", timeout=12000)
        mark("Starting the microphone")
        button("Tap to talk").click()
        expect(button("Stop speaking")).to_be_visible(timeout=12000)
        expect(page.get_by_role("timer")).to_be_visible()
        mark("Greeting and timer started")
        expect(page.locator(".breadboard figcaption")).to_contain_text("1.8 mA", timeout=22000)
        expect(button("Stop speaking")).to_be_visible()
        assert calls.count(("/api/transcribe", 200)) == 1
        assert ("/voice/hello.mp3", 200) in calls
        assert ("/voice/blue.mp3", 200) in calls
        assert not any(path in ("/api/speech", "/api/chat") for path, _ in calls)
        button("End").click()
        expect(button("Play example")).to_be_visible()
        browser.close()
        print("PASS: greeting, transcription, blue LED at 1.8 mA, spoken answer and end")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--production", action="store_true")
    try:
        check("https://clitronic.vercel.app/" if args.parse_args().production else "http://localhost:3000/")
    except Exception as exc:
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title=Voice check::{type(exc).__name__} after last checkpoint", flush=True)
        raise
