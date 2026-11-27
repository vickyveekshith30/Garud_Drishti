import asyncio
import logging
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.api.routes import auth, scans, shipments, verdicts, ws
from app.core.config import settings
from app.db.database import Base, SessionLocal, engine
from app.db.models import Shipment, ShipmentStatus
from app.services.attribution import check_shipment_delays
from seed import seed_database

logger = logging.getLogger("garud_drishti")


async def _background_delay_monitor() -> None:
    while True:
        await asyncio.sleep(90)
        db = SessionLocal()
        try:
            active_shipments = (
                db.query(Shipment)
                .filter(Shipment.status != ShipmentStatus.COMPLETED)
                .all()
            )
            for ship in active_shipments:
                await check_shipment_delays(db, ship)
        except Exception as exc:
            logger.exception("Background delay monitor iteration failed: %s", exc)
            db.rollback()
        finally:
            db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    task = asyncio.create_task(_background_delay_monitor())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Evidence-based delay tracking and fault-attribution platform for Indian port & coastal logistics.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(shipments.router, prefix=settings.API_V1_PREFIX)
app.include_router(scans.router, prefix=settings.API_V1_PREFIX)
app.include_router(verdicts.router, prefix=settings.API_V1_PREFIX)
app.include_router(ws.router)


@app.get("/health")
def health_check():
    return {"status": "ok", "service": settings.APP_NAME}
