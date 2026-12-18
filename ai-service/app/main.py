"""UC61 AI service (Python FastAPI). Internal only: called by the Java backend, never by browsers.

Endpoints
  GET  /health          service status, whether an approved LLM is configured, usage counters
  GET  /catalog         standard relief item list
  POST /classify        offer text (any of 3 languages)   -> standard items + quantities
  POST /classify-image  offer photo (base64)               -> items, or "not relevant" so the photo is sent back
  POST /match           offer lines + open needs           -> allocations (no over-fill)
  POST /redirect        unneeded items + open needs         -> polite message + suggested needs
  POST /evaluate        runs the labelled test set          -> accuracy (FR-002)
  POST /simulate        success-measure simulation          -> unusable donations today vs with matching
  POST /llm-test        checks the LLM connection
"""
import os
from typing import List, Optional

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

from . import evaluation, llm, matcher, redirect, rules, simulation
from .catalog import CATALOG

app = FastAPI(title="UC61 AI service", version="1.1.0")
SERVICE_TOKEN = os.getenv("AI_SERVICE_TOKEN", "")


def _check(token: Optional[str]):
    if SERVICE_TOKEN and token != SERVICE_TOKEN:
        raise HTTPException(status_code=401, detail="invalid service token")


class LlmConfig(BaseModel):
    baseUrl: str = ""
    apiKey: str = ""
    model: str = ""


def _cfg(value: Optional[LlmConfig]) -> dict:
    return llm.config(value.model_dump() if value else None)


class ClassifyIn(BaseModel):
    text: str
    llm: Optional[LlmConfig] = None


class ImageIn(BaseModel):
    imageBase64: str
    mimeType: str = "image/jpeg"
    note: str = ""
    llm: Optional[LlmConfig] = None


class Line(BaseModel):
    index: int
    itemCode: str
    quantity: int


class Need(BaseModel):
    needId: int
    campId: int
    campName: str = ""
    itemCode: str
    remaining: int
    priority: str = "MEDIUM"
    lat: float
    lon: float
    distanceKm: Optional[float] = None
    rankBonus: Optional[int] = None


class MatchIn(BaseModel):
    lines: List[Line]
    needs: List[Need]
    donorLat: float
    donorLon: float
    corporate: bool = False


class Rejected(BaseModel):
    itemCode: str
    reason: str = "NOT_ACCEPTED"


class OpenNeed(BaseModel):
    needId: int
    itemCode: str
    campName: str = ""
    remaining: int
    unit: str = ""
    priority: str = "MEDIUM"
    distanceKm: Optional[float] = None


class RedirectIn(BaseModel):
    language: str = "en"
    rejected: List[Rejected] = []
    openNeeds: List[OpenNeed] = []
    llm: Optional[LlmConfig] = None


class LlmOnly(BaseModel):
    llm: Optional[LlmConfig] = None


class SimulateIn(BaseModel):
    donors: int = 400
    seed: int = 61
    ignoreRatePercent: float = 15
    switchRatePercent: float = 25
    noShowRatePercent: float = 10


@app.get("/health")
def health():
    cfg = llm.config(None)
    return {"status": "UP", "llmConfigured": llm.enabled(cfg), "llm": llm.stats()}


@app.get("/catalog")
def catalog():
    return [{k: v for k, v in item.items() if k != "keywords"} for item in CATALOG]


@app.post("/classify")
def classify(body: ClassifyIn, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="empty offer text")
    by_rules = rules.classify_rules(text)
    result = llm.classify_text(text, _cfg(body.llm))
    if not result or not result["lines"]:
        result = by_rules
    result["language"] = by_rules["language"]
    # Money is outside the scope of this system: the backend tells the donor so when no goods were named.
    result["money"] = by_rules["money"]
    return result


@app.post("/classify-image")
def classify_image(body: ImageIn, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    result = llm.classify_image(body.imageBase64, body.mimeType, body.note, _cfg(body.llm))
    if result is None:
        # No model that can look at photos: use the donor's note about the photo, and say so.
        result = rules.classify_rules(body.note or "")
        result["method"] = "rules-from-note"
        result["photoChecked"] = False
    else:
        result["photoChecked"] = True
        if result.get("relevant") is not False:
            result["language"] = rules.detect_language(body.note) if body.note.strip() else result.get("language", "en")
    return result


@app.post("/match")
def match(body: MatchIn, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    return matcher.match(
        [l.model_dump() for l in body.lines],
        [n.model_dump() for n in body.needs],
        body.donorLat, body.donorLon, body.corporate,
    )


@app.post("/redirect")
def make_redirect(body: RedirectIn, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    return redirect.build(body.language, [r.model_dump() for r in body.rejected],
                          [n.model_dump() for n in body.openNeeds], _cfg(body.llm))


@app.post("/evaluate")
def evaluate(body: LlmOnly, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    return evaluation.run(_cfg(body.llm))


@app.post("/simulate")
def simulate(body: SimulateIn, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    return simulation.run(body.donors, body.seed, body.ignoreRatePercent / 100, body.switchRatePercent / 100,
                          body.noShowRatePercent / 100)


@app.post("/llm-test")
def llm_test(body: LlmOnly, x_service_token: Optional[str] = Header(default=None)):
    _check(x_service_token)
    cfg = _cfg(body.llm)
    out = llm.test(cfg)
    out["source"] = cfg["source"] if llm.enabled(cfg) else "none"
    return out
