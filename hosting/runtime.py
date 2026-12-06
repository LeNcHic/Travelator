"""Build the repository once at startup and connect Streamlit to its private Node server."""
import asyncio
import os
import shutil
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
import nodejs_wheel
import streamlit as st
from starlette.requests import Request
from starlette.responses import JSONResponse, StreamingResponse

ROOT = Path(__file__).resolve().parents[1]
PROVIDER_KEYS = ("FLYAI_API_KEY", "YANDEX_GPT_API_KEY", "YANDEX_FOLDER_ID")


def build(directory: Path, env: dict[str, str]) -> None:
    for name in ("src", "server", "shared", "public"):
        shutil.copytree(ROOT / name, directory / name)
    for name in ("package.json", "package-lock.json", "index.html", "tsconfig.json", "vite.config.ts"):
        shutil.copyfile(ROOT / name, directory / name)
    nodejs_wheel.npm(
        ["ci", "--include=dev", "--no-fund", "--no-audit"],
        cwd=directory, env=env, check=True, timeout=300,
    )
    nodejs_wheel.npm(["run", "build"], cwd=directory, env=env, check=True, timeout=180)


@asynccontextmanager
async def lifespan(_app):
    with TemporaryDirectory(prefix="travelator-") as temp:
        directory = Path(temp)
        socket_path = str(directory / "node.sock")
        env = os.environ.copy()
        env["PATH"] = str(Path(nodejs_wheel.__file__).parent / "bin") + os.pathsep + env.get("PATH", "")
        for key in PROVIDER_KEYS:
            env.pop(key, None)
        await asyncio.to_thread(build, directory, env)
        try:
            secrets = st.secrets.to_dict()
        except FileNotFoundError:
            secrets = {}
        for key in PROVIDER_KEYS:
            value = secrets.get(key) or os.environ.get(key)
            if value:
                env[key] = str(value)
        env.update(TRAVELATOR_SOCKET=socket_path, NODE_ENV="production")
        node = await asyncio.create_subprocess_exec(
            "node", "dist-server/start.mjs", cwd=directory, env=env,
        )
        try:
            async with httpx.AsyncClient(
                transport=httpx.AsyncHTTPTransport(uds=socket_path),
                base_url="http://travelator", timeout=httpx.Timeout(120.0, connect=5.0),
            ) as client:
                async with asyncio.timeout(20):
                    while True:
                        if node.returncode is not None:
                            raise RuntimeError(f"Travelator stopped during startup (exit {node.returncode})")
                        try:
                            response = await client.get("/api/hotels/providers")
                            response.raise_for_status()
                            break
                        except httpx.ConnectError:
                            await asyncio.sleep(0.1)
                yield {"travelator": client}
        finally:
            if node.returncode is None:
                node.terminate()
                try:
                    await asyncio.wait_for(node.wait(), timeout=5)
                except TimeoutError:
                    node.kill()
                    await node.wait()


async def forward(request: Request, client: httpx.AsyncClient):
    # The original Host and Origin keep the Node API's same-origin check intact.
    path = request.url.path.removeprefix("/travelator")
    headers = {key: request.headers[key] for key in
               ("host", "origin", "content-type", "if-none-match", "if-modified-since", "range")
               if key in request.headers}
    headers["accept-encoding"] = "identity"
    outgoing = client.build_request(
        request.method, path, params=request.query_params, headers=headers,
        content=request.stream() if request.method == "POST" else None,
    )
    try:
        result = await client.send(outgoing, stream=True)
    except httpx.HTTPError:
        return JSONResponse({"error": {"code": "SERVER_UNAVAILABLE", "message": "Сервис временно недоступен."}},
                            status_code=503)

    async def chunks():
        try:
            async for chunk in result.aiter_raw():
                yield chunk
        finally:
            await result.aclose()

    response_headers = {key: result.headers[key] for key in
                        ("content-type", "content-length", "cache-control", "etag", "last-modified",
                         "content-range", "accept-ranges", "allow", "x-content-type-options")
                        if key in result.headers}
    # Gzip buffering delays small NDJSON progress messages until the search finishes.
    if result.headers.get("content-type", "").startswith("application/x-ndjson"):
        response_headers["content-encoding"] = "identity"
    # Community Cloud replaces upstream 5xx bodies. Preserve dependency errors for the form.
    status = result.status_code
    if path in ("/api/trip/wishes", "/api/trip/stop-explanation") and status in (502, 503, 504):
        status = 424
    return StreamingResponse(chunks(), status_code=status, headers=response_headers)
