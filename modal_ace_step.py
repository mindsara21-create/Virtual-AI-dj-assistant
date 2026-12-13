import os
import subprocess
import time
import urllib.request

import modal


APP_NAME = "galaxy-mix-ai-ace-step"
PORT = 8001

app = modal.App(APP_NAME)

model_cache = modal.Volume.from_name(
    "galaxy-mix-ai-model-cache",
    create_if_missing=True,
)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "ffmpeg", "libsndfile1")
    .pip_install("uv")
    .run_commands(
        "git clone --depth 1 https://github.com/ACE-Music/ACE-Step-1.5.git /opt/ACE-Step-1.5",
        "cd /opt/ACE-Step-1.5 && uv sync",
    )
)

server_env = {
    "ACESTEP_API_HOST": "0.0.0.0",
    "ACESTEP_API_PORT": str(PORT),
    "ACESTEP_INIT_LLM": "true",
    "ACESTEP_LM_MODEL_PATH": "acestep-5Hz-lm-0.6B",
    "TOKENIZERS_PARALLELISM": "false",
}


@app.server(
    image=image,
    env=server_env,
    secrets=[
        modal.Secret.from_name("ace-step-api-auth")
    ],
    gpu="A10G",
    port=PORT,
    startup_timeout=1800,
    scaledown_window=120,
    max_containers=1,
    unauthenticated=False,
    volumes={
        "/root/.cache/huggingface": model_cache,
    },
)
class AceStepServer:

    @modal.enter()
    def start(self):
        api_key = os.environ.get("ACESTEP_API_KEY", "")

        if not api_key:
            raise RuntimeError(
                "ACESTEP_API_KEY is missing from Modal Secret."
            )

        self.process = subprocess.Popen(
            [
                "uv",
                "run",
                "--no-sync",
                "acestep-api",
                "--host",
                "0.0.0.0",
                "--port",
                str(PORT),
                "--api-key",
                api_key,
                "--init-llm",
                "--lm-model-path",
                "acestep-5Hz-lm-0.6B",
            ],
            cwd="/opt/ACE-Step-1.5",
            env=os.environ.copy(),
        )

        deadline = time.time() + 1700

        while time.time() < deadline:
            if self.process.poll() is not None:
                raise RuntimeError(
                    "ACE-Step API stopped during startup."
                )

            try:
                with urllib.request.urlopen(
                    f"http://127.0.0.1:{PORT}/health",
                    timeout=5,
                ) as response:
                    if response.status == 200:
                        print("ACE-Step API is ready.")
                        return
            except Exception:
                pass

            time.sleep(5)

        raise TimeoutError(
            "ACE-Step API startup timed out."
        )

    @modal.exit()
    def stop(self):
        process = getattr(self, "process", None)

        if process and process.poll() is None:
            process.terminate()

            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
