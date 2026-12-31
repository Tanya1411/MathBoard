"""Reads what a page sends to the room server: plain JSON, or a compressed board or photo."""
import gzip
import json


def request_json(request):
    body = request.post_data_buffer or b"null"
    data = json.loads(gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body)
    # room-browser-api.mjs repeats the compressed form, so that the real Worker code unpacks it.
    if "/api/rooms/board/" in request.url:
        data["fixture-packed"] = True
    if "/api/rooms/photo/" in request.url:
        data["fixture-photo"] = request.url.rsplit("/", 1)[1]
    return data
