import uuid
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
import jwt
from app.core.security import decode_access_token
from app.core.websocket import ws_manager
from app.db.database import SessionLocal
from app.db.models import User

router = APIRouter(tags=["WebSockets"])


@router.websocket("/ws/{user_id}")
async def websocket_endpoint(websocket: WebSocket, user_id: str, token: str | None = None):
    auth_token = token or websocket.query_params.get("token")
    if not auth_token:
        await websocket.close(code=4001)
        return

    try:
        payload = decode_access_token(auth_token)
        token_sub = str(payload.get("sub", ""))
        token_role = str(payload.get("role", ""))
        user_uuid = uuid.UUID(user_id)
    except (jwt.PyJWTError, ValueError):
        await websocket.close(code=4002)
        return

    if token_sub != str(user_uuid):
        await websocket.close(code=4003)
        return

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_uuid).first()
        if not user or token_role != user.role.value:
            await websocket.close(code=4004)
            return
    finally:
        db.close()

    await ws_manager.connect(str(user_uuid), websocket)
    try:
        await websocket.send_json({"event": "CONNECTED", "user_id": str(user_uuid)})
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_json({"event": "pong"})
    except WebSocketDisconnect:
        ws_manager.disconnect(str(user_uuid), websocket)
    except Exception:
        ws_manager.disconnect(str(user_uuid), websocket)
