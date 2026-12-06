"""Entrypoint selected in Streamlit Community Cloud."""
import streamlit as st
from starlette.routing import Route

from hosting.runtime import forward, lifespan


async def travelator(request):
    return await forward(request, app.state["travelator"])


app = st.App(
    "hosting/page.py",
    lifespan=lifespan,
    routes=[
        Route("/travelator/", travelator),
        Route("/assets/{path:path}", travelator),
        Route("/images/{path:path}", travelator),
        Route("/api/{path:path}", travelator, methods=["GET", "POST", "HEAD"]),
    ],
)
