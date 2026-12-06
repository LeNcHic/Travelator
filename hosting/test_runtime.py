import unittest

import httpx
from starlette.requests import Request

from hosting.runtime import forward


class RouteSearchStreamTest(unittest.IsolatedAsyncioTestCase):
    async def test_wish_parser_dependency_error_keeps_json_on_community_cloud(self):
        body = b'{"error":{"code":"YAGPT_ACCESS_DENIED"}}'

        async def backend(request):
            self.assertEqual(request.url.path, "/api/trip/wishes")
            return httpx.Response(502, headers={"content-type": "application/json"},
                                  stream=httpx.ByteStream(body))

        async def receive():
            return {"type": "http.request", "body": b'{"text":"test"}', "more_body": False}

        request = Request({"type": "http", "scheme": "https", "method": "POST",
                           "path": "/travelator/api/trip/wishes", "query_string": b"", "headers": []}, receive)
        async with httpx.AsyncClient(base_url="http://travelator", transport=httpx.MockTransport(backend)) as client:
            response = await forward(request, client)
            self.assertEqual(response.status_code, 424)
            self.assertEqual(b"".join([part async for part in response.body_iterator]), body)

    async def test_progress_is_available_before_the_final_result(self):
        finished = False

        async def events():
            nonlocal finished
            yield b'{"type":"progress"}\n'
            finished = True
            yield b'{"type":"result"}\n'

        async def backend(request):
            self.assertEqual(request.url.path, "/api/routes/search")
            self.assertEqual(request.headers["host"], "trip.streamlit.app")
            self.assertEqual(request.headers["origin"], "https://trip.streamlit.app")
            self.assertEqual(await request.aread(), b"{}")
            return httpx.Response(200, content=events(), headers={"content-type": "application/x-ndjson"})

        async def receive():
            return {"type": "http.request", "body": b"{}", "more_body": False}

        request = Request({"type": "http", "scheme": "https", "method": "POST",
                           "path": "/travelator/api/routes/search", "query_string": b"",
                           "headers": [(b"host", b"trip.streamlit.app"), (b"origin", b"https://trip.streamlit.app")]}, receive)
        async with httpx.AsyncClient(base_url="http://travelator", transport=httpx.MockTransport(backend)) as client:
            response = await forward(request, client)
            self.assertEqual(response.headers["content-encoding"], "identity")
            self.assertEqual(await anext(response.body_iterator), b'{"type":"progress"}\n')
            self.assertFalse(finished)
            self.assertEqual([part async for part in response.body_iterator], [b'{"type":"result"}\n'])
